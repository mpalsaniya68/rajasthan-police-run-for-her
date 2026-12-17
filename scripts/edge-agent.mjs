#!/usr/bin/env node
/**
 * Rajasthan Police Marathon 2027 - On-Site RFID Mat Edge Agent
 *
 * Listens for raw RFID reader lines over TCP (JSON or CSV: tagId,rssi,scannedAtMs)
 * or runs in --mock mode, performs a 5-second peak-RSSI deduplication per tag,
 * persists unsynced scans to a local append-only NDJSON spool so no scans are
 * lost if internet drops, and uploads batches to POST /api/tracking/batch.
 *
 * Usage:
 *   TIMING_API_KEY=... node scripts/edge-agent.mjs --url http://localhost:3030 --checkpoint finish --km 21.1
 *   TIMING_API_KEY=... node scripts/edge-agent.mjs --mock --rate 50
 */

import net from "net";
import fs from "fs";
import path from "path";
import crypto from "crypto";

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(`--${name}`);
  if (idx !== -1 && args[idx + 1] && !args[idx + 1].startsWith("--")) {
    return args[idx + 1];
  }
  return fallback;
}
const hasFlag = (name) => args.includes(`--${name}`);

const PORT = Number(getArg("port", process.env.EDGE_TCP_PORT || 9100));
const SERVER_URL = String(getArg("url", process.env.PORTAL_URL || "http://localhost:3030")).replace(/\/+$/, "");
const TIMING_API_KEY = String(getArg("key", process.env.TIMING_API_KEY || "")).trim();
const CHECKPOINT_ID = String(getArg("checkpoint", process.env.EDGE_CHECKPOINT_ID || "finish"));
const CHECKPOINT_NAME = String(getArg("checkpoint-name", process.env.EDGE_CHECKPOINT_NAME || "Finish Line"));
const CHECKPOINT_KM = Number(getArg("km", process.env.EDGE_CHECKPOINT_KM || 21.1));
const SPOOL_FILE = path.resolve(getArg("spool", process.env.EDGE_SPOOL_FILE || "edge-pending-scans.jsonl"));
const FAILED_SPOOL_FILE = `${SPOOL_FILE}.failed.jsonl`;
const RACE_START_RAW = String(getArg("race-start", process.env.RACE_START_AT || "")).trim();
const RACE_START_MS = RACE_START_RAW
  ? (/^\d+$/.test(RACE_START_RAW) ? Number(RACE_START_RAW) : Date.parse(RACE_START_RAW))
  : 0;
const MOCK_MODE = hasFlag("mock");
const MOCK_RATE = Math.max(1, Number(getArg("rate", 20)));

const DEDUP_WINDOW_MS = 5000;
const UPLOAD_INTERVAL_MS = 500;
const UPLOAD_BATCH_SIZE = 100;
const MAX_TCP_FRAME_BYTES = 16384;

// tagId -> { tagId, rssi, scannedAtMs, bibNumber?, elapsedSeconds?, timer }
const peakDedupMap = new Map();
let pendingQueue = [];
const unpersistedScans = [];
let uploading = false;
let spoolLoaded = false;
let storagePaused = false;
let backoffMs = UPLOAD_INTERVAL_MS;
let nextUploadAt = 0;
let stats = { rawReads: 0, dedupedOut: 0, uploaded: 0, rejected: 0, failedBatches: 0 };

function loadSpool() {
  if (!fs.existsSync(SPOOL_FILE)) {
    spoolLoaded = true;
    return true;
  }
  try {
    const raw = fs.readFileSync(SPOOL_FILE, "utf8");
    const hasTrailingNewline = raw.endsWith("\n") || raw.endsWith("\r");
    const lines = raw.split(/\r?\n/);
    const recovered = [];
    const trailingRaw = (!hasTrailingNewline && lines.length > 0 && lines[lines.length - 1].trim() !== "")
      ? lines.pop()
      : null;
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        recovered.push(JSON.parse(trimmed));
      } catch {
        console.warn("[EdgeAgent] Skipped corrupted spool record during recovery.");
      }
    }
    if (trailingRaw !== null) {
      try {
        recovered.push(JSON.parse(trailingRaw));
      } catch {
        console.warn("[EdgeAgent] Discarded incomplete trailing spool record during recovery.");
      }
    }
    const merged = pendingQueue.concat(recovered);
    writeSpoolList(merged);
    for (const item of recovered) {
      pendingQueue.push(item);
    }
    spoolLoaded = true;
    if (recovered.length > 0) {
      console.log(`[EdgeAgent] Loaded ${recovered.length} unsynced scans from ${SPOOL_FILE}`);
    }
    return true;
  } catch (err) {
    spoolLoaded = false;
    storagePaused = true;
    console.error("[EdgeAgent] CRITICAL: Spool load failed, intake paused:", err.message);
    return false;
  }
}

function writeSpoolList(list) {
  if (list.length === 0) {
    if (fs.existsSync(SPOOL_FILE)) fs.writeFileSync(SPOOL_FILE, "", "utf8");
    return;
  }
  const tmpFile = `${SPOOL_FILE}.tmp`;
  fs.writeFileSync(tmpFile, list.map((item) => JSON.stringify(item)).join("\n") + "\n", "utf8");
  fs.renameSync(tmpFile, SPOOL_FILE);
}

function rewriteSpool() {
  writeSpoolList(pendingQueue);
}

function appendToFailedSpool(scans, reason) {
  if (!Array.isArray(scans) || scans.length === 0) return true;
  try {
    const lines = scans.map((scan) => JSON.stringify({ ...scan, failedAt: new Date().toISOString(), reason })).join("\n") + "\n";
    fs.appendFileSync(FAILED_SPOOL_FILE, lines, "utf8");
    return true;
  } catch (err) {
    console.error("[EdgeAgent] Failed to write rejected scans to failure spool:", err.message);
    return false;
  }
}

function appendToSpool(scan) {
  try {
    fs.appendFileSync(SPOOL_FILE, JSON.stringify(scan) + "\n", "utf8");
  } catch (err) {
    storagePaused = true;
    console.error("[EdgeAgent] CRITICAL: Spool persistence failed; pausing intake until disk recovers:", err.message);
    return false;
  }
  pendingQueue.push(scan);
  if (pendingQueue.length >= UPLOAD_BATCH_SIZE) {
    void flushPending();
  }
  return true;
}

function recoverStorageIfPossible() {
  if (!spoolLoaded && !loadSpool()) {
    return false;
  }
  while (unpersistedScans.length > 0) {
    const nextScan = unpersistedScans[0];
    if (!appendToSpool(nextScan)) {
      return false;
    }
    unpersistedScans.shift();
  }
  storagePaused = false;
  return true;
}

function formatScanTime(ms) {
  return new Date(ms).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
}

function computeElapsedSeconds(scannedAtMs, explicitElapsed) {
  if (explicitElapsed !== undefined && explicitElapsed !== null && explicitElapsed !== "" && Number.isFinite(Number(explicitElapsed)) && Number(explicitElapsed) >= 0) {
    return Math.trunc(Number(explicitElapsed));
  }
  if (Number.isFinite(RACE_START_MS) && RACE_START_MS > 0) {
    return Math.max(0, Math.floor((scannedAtMs - RACE_START_MS) / 1000));
  }
  return undefined;
}

function handleRawRead({ tagId, bibNumber, rssi = -60, scannedAtMs = Date.now(), elapsedSeconds }) {
  if (storagePaused && !recoverStorageIfPossible()) {
    return;
  }
  const cleanTag = String(tagId || "").trim().toUpperCase();
  const cleanBib = String(bibNumber || "").trim();
  if (!cleanTag && !cleanBib) return;
  const key = cleanTag ? `tag:${cleanTag}` : `bib:${cleanBib}`;

  stats.rawReads += 1;
  const numericRssi = Number.isFinite(Number(rssi)) ? Number(rssi) : -60;
  const ts = Number.isFinite(Number(scannedAtMs)) ? Number(scannedAtMs) : Date.now();

  const existing = peakDedupMap.get(key);
  if (existing) {
    if (numericRssi > existing.rssi) {
      existing.rssi = numericRssi;
      existing.scannedAtMs = ts;
      existing.elapsedSeconds = elapsedSeconds;
    }
    return;
  }

  const entry = {
    tagId: cleanTag,
    bibNumber: cleanBib,
    rssi: numericRssi,
    scannedAtMs: ts,
    elapsedSeconds,
    timer: setTimeout(() => {
      const scan = {
        scanId: crypto.randomUUID(),
        ...(entry.bibNumber ? { bibNumber: entry.bibNumber } : {}),
        ...(entry.tagId ? { rfidTagId: entry.tagId } : {}),
        checkpointId: CHECKPOINT_ID,
        checkpointName: CHECKPOINT_NAME,
        km: CHECKPOINT_KM,
        scanTime: formatScanTime(entry.scannedAtMs),
        elapsedSeconds: computeElapsedSeconds(entry.scannedAtMs, entry.elapsedSeconds)
      };
      if (!appendToSpool(scan)) {
        unpersistedScans.push(scan);
      }
      peakDedupMap.delete(key);
      stats.dedupedOut += 1;
    }, DEDUP_WINDOW_MS)
  };
  if (typeof entry.timer.unref === "function") entry.timer.unref();
  peakDedupMap.set(key, entry);
}

async function flushPending() {
  if (!spoolLoaded || storagePaused || uploading || pendingQueue.length === 0 || Date.now() < nextUploadAt) return;
  uploading = true;
  const batch = pendingQueue.slice(0, UPLOAD_BATCH_SIZE);
  let batchRemovedFromQueue = false;
  try {
    const res = await fetch(`${SERVER_URL}/api/tracking/batch`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(TIMING_API_KEY ? { "X-Timing-Key": TIMING_API_KEY } : {})
      },
      body: JSON.stringify({ scans: batch, flushNow: true }),
      signal: AbortSignal.timeout(10000)
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    if (!data || !data.success) {
      throw new Error(data?.error || "Batch rejected by server");
    }
    if (Number(data.queued || 0) > 0 && data.persisted !== true) {
      throw new Error("Server did not confirm synchronous persistence");
    }

    const failedSet = new Set(Array.isArray(data.failedIndices) ? data.failedIndices : []);
    const retryableSet = new Set(Array.isArray(data.retryableIndices) ? data.retryableIndices : []);
    if (failedSet.size > 0) {
      const rejectedScans = batch.filter((_, idx) => failedSet.has(idx));
      if (!appendToFailedSpool(rejectedScans, "Rejected by /api/tracking/batch")) {
        throw new Error("Failed to persist rejected scans to failure spool");
      }
      stats.rejected += rejectedScans.length;
    }

    const retainedRetryable = retryableSet.size > 0 ? batch.filter((_, idx) => retryableSet.has(idx)) : [];
    const ackedCount = batch.length - failedSet.size - retainedRetryable.length;
    const nextQueue = pendingQueue.slice(batch.length);
    if (retainedRetryable.length > 0) {
      nextQueue.push(...retainedRetryable);
    }
    writeSpoolList(nextQueue);
    pendingQueue.splice(0, batch.length);
    if (retainedRetryable.length > 0) {
      pendingQueue.push(...retainedRetryable);
    }
    batchRemovedFromQueue = true;
    stats.uploaded += ackedCount;
    if (retainedRetryable.length > 0 && pendingQueue.length === retainedRetryable.length) {
      backoffMs = Math.min(30000, backoffMs * 2);
      nextUploadAt = Date.now() + backoffMs;
    } else {
      backoffMs = UPLOAD_INTERVAL_MS;
      nextUploadAt = 0;
    }
  } catch (err) {
    stats.failedBatches += 1;
    if (!batchRemovedFromQueue && pendingQueue.length > batch.length) {
      const rotatedQueue = pendingQueue.slice(batch.length);
      rotatedQueue.push(...batch);
      try {
        writeSpoolList(rotatedQueue);
        pendingQueue.splice(0, batch.length);
        pendingQueue.push(...batch);
        batchRemovedFromQueue = true;
      } catch (spoolErr) {
        console.warn(`[EdgeAgent] Spool rotation failed (${spoolErr.message}), keeping batch order`);
      }
    }
    backoffMs = Math.min(30000, backoffMs * 2);
    nextUploadAt = Date.now() + backoffMs;
    console.warn(`[EdgeAgent] Upload failed (${err.message}), retained ${pendingQueue.length} scans locally. Retry in ${backoffMs}ms`);
  } finally {
    uploading = false;
  }
}

function parseLine(rawLine) {
  const line = rawLine.trim();
  if (!line) return;
  if (line.startsWith("{")) {
    try {
      const obj = JSON.parse(line);
      handleRawRead({
        tagId: obj.tagId || obj.rfidTagId || obj.tag_id,
        bibNumber: obj.bibNumber || obj.bib_number,
        rssi: obj.rssi,
        scannedAtMs: obj.scannedAtMs || obj.scanned_at,
        elapsedSeconds: obj.elapsedSeconds ?? obj.elapsed_seconds
      });
      return;
    } catch {}
  }
  const [tagId, rssi, scannedAtMs, elapsedSeconds] = line.split(",").map((s) => s.trim());
  handleRawRead({
    tagId,
    rssi: Number(rssi),
    scannedAtMs: scannedAtMs ? Number(scannedAtMs) : Date.now(),
    elapsedSeconds
  });
}

loadSpool();

const tcpServer = net.createServer((socket) => {
  let buf = "";
  socket.on("error", (err) => {
    console.error("[EdgeAgent] Reader socket error:", err.message);
    socket.destroy();
  });
  socket.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    let nlIdx;
    while ((nlIdx = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, nlIdx);
      buf = buf.slice(nlIdx + 1);
      if (Buffer.byteLength(line, "utf8") > MAX_TCP_FRAME_BYTES) {
        console.error("[EdgeAgent] Complete TCP frame exceeded maximum size; closing reader socket.");
        socket.destroy();
        return;
      }
      parseLine(line);
    }
    if (Buffer.byteLength(buf, "utf8") > MAX_TCP_FRAME_BYTES) {
      console.error("[EdgeAgent] TCP frame exceeded maximum size; closing reader socket.");
      socket.destroy();
    }
  });
});

tcpServer.listen(PORT, "0.0.0.0", () => {
  console.log(`[EdgeAgent] TCP Mat Listener on 0.0.0.0:${PORT} -> ${SERVER_URL}/api/tracking/batch (spool: ${SPOOL_FILE})`);
});

if (MOCK_MODE) {
  console.log(`[EdgeAgent] Mock RFID stream active at ${MOCK_RATE} raw reads/sec`);
  let mockReadAccumulator = 0;
  setInterval(() => {
    mockReadAccumulator += MOCK_RATE / 10;
    const emitCount = Math.floor(mockReadAccumulator);
    mockReadAccumulator -= emitCount;
    for (let i = 0; i < emitCount; i++) {
      const num = 1001 + Math.floor(Math.random() * 200);
      handleRawRead({
        tagId: `RFID-RJ21K-${num}`,
        rssi: -80 + Math.floor(Math.random() * 40),
        scannedAtMs: Date.now()
      });
    }
  }, 100);
}

setInterval(() => {
  if ((storagePaused || !spoolLoaded || unpersistedScans.length > 0) && !recoverStorageIfPossible()) {
    return;
  }
  void flushPending();
}, UPLOAD_INTERVAL_MS);

setInterval(() => {
  console.log(`[EdgeAgent] raw=${stats.rawReads} deduped=${stats.dedupedOut} pending=${pendingQueue.length} uploaded=${stats.uploaded} failedBatches=${stats.failedBatches}`);
}, 5000).unref();
