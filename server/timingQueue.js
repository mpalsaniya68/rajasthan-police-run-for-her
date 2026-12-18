import { db, getIstMysqlDatetime } from "./db.js";

const FLUSH_INTERVAL_MS = 250;
const MAX_BATCH_SIZE = 500;
const DEDUP_WINDOW_MS = 15000;
const UNKNOWN_RFID_TTL_MS = 30000;
const RFID_MAP_REFRESH_MS = 60000;
const MAX_BUFFER_SIZE = 50000;
const MAX_SSE_CLIENTS = 200;
const SSE_MAX_PENDING_FRAMES = 16;
const SSE_DRAIN_TIMEOUT_MS = 5000;
const SHARED_POLL_INTERVAL_MS = 1000;
const SHARED_POLL_TIMEOUT_MS = 5000;
const SHARED_POLL_LIMIT = 1000;
const GAP_GRACE_TICKS = 5;

const scanBuffer = [];
const recentScanMap = new Map(); // `${bibNumber}::${checkpointId}` -> timestampMs
const rfidToBibMap = new Map();  // uppercase(rfidTagId) -> bibNumber
const bibToCategoryMap = new Map(); // uppercase(bibNumber) -> categoryId ('21k' | '10k' | '5k' | '2k')
const unknownRfidMap = new Map(); // uppercase(rfidTagId) -> timestampMs
const liveSseClients = new Map(); // res -> clientState
const recentLocalPollKeys = new Set(); // `${bibNumber}::${checkpointId}` awaiting poller consumption
const emittedScanIds = new Set(); // recently emitted t_timing_scans.id values
const recentClientScanIds = new Map(); // scanId -> timestampMs for idempotent batch retries
const raceFlagOffMap = new Map(); // categoryId ('all' | '21k' | '10k' | '5k' | '2k') -> { gunStartAtMs, gunStartIso, startedBy }
const FLAG_OFF_REFRESH_MS = 5000;
let flagOffLastLoadedAt = 0;
let sharedPollTimer = null;
let sharedLastSeenScanId = null;
let sharedBaselinePromise = null;
let sharedPollInFlight = false;
let pendingGapStartTick = 0;
let sharedPollTickCount = 0;

let rfidMapLastLoadedAt = 0;
let rfidMapLoadPromise = null;
let flushTimer = null;
let activeFlushPromise = null;
let lastDedupCleanupAt = Date.now();
let consecutiveFlushFailures = 0;

function isServerlessEnv() {
  return Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
}

/**
 * Load/refresh RFID tag -> bib_number mapping into RAM for O(1) mat lookup
 */
export async function ensureRfidMapLoaded(force = false) {
  const now = Date.now();
  if (!force && rfidMapLastLoadedAt > 0 && now - rfidMapLastLoadedAt < RFID_MAP_REFRESH_MS) {
    return;
  }
  if (rfidMapLoadPromise) return rfidMapLoadPromise;

  rfidMapLoadPromise = (async () => {
    try {
      const res = await db.execute({
        sql: "SELECT bib_number, rfid_tag_id, category_id FROM t_participants WHERE (rfid_tag_id IS NOT NULL AND rfid_tag_id != '') OR (category_id IS NOT NULL AND category_id != '')",
        args: []
      });
      for (const row of res.rows) {
        const tag = String(row.rfid_tag_id || "").trim().toUpperCase();
        const bib = String(row.bib_number || "").trim();
        const cat = String(row.category_id || "").trim().toLowerCase();
        if (tag && bib) {
          rfidToBibMap.set(tag, bib);
        }
        if (bib) {
          if (cat) {
            bibToCategoryMap.set(bib.toUpperCase(), cat);
          } else {
            bibToCategoryMap.delete(bib.toUpperCase());
          }
        }
      }
      rfidMapLastLoadedAt = Date.now();
    } catch (err) {
      console.warn("[TimingQueue] RFID map warm note:", err.message);
    } finally {
      rfidMapLoadPromise = null;
    }
  })();

  return rfidMapLoadPromise;
}

/**
 * Register a newly assigned RFID tag in the in-memory lookup map immediately
 */
export function registerRfidMapping(rfidTag, bibNumber) {
  const tag = String(rfidTag || "").trim().toUpperCase();
  const bib = String(bibNumber || "").trim();
  if (tag && bib) {
    rfidToBibMap.set(tag, bib);
    unknownRfidMap.delete(tag);
  }
}

/**
 * Resolve bibNumber from either explicit bibNumber or rfidTag using O(1) RAM cache with DB fallback
 */
export async function resolveBibFromScan(bibNumberInput, rfidTagInput) {
  let bibNumber = String(bibNumberInput || "").trim();
  if (bibNumber) {
    if (rfidMapLastLoadedAt === 0) {
      await ensureRfidMapLoaded(false);
    }
    return bibNumber;
  }

  const rawTag = String(rfidTagInput || "").trim();
  if (!rawTag) return "";

  const upperTag = rawTag.toUpperCase();
  if (rfidToBibMap.has(upperTag)) {
    return rfidToBibMap.get(upperTag);
  }

  const nowMs = Date.now();
  const lastUnknownMs = unknownRfidMap.get(upperTag);
  if (lastUnknownMs && nowMs - lastUnknownMs < UNKNOWN_RFID_TTL_MS) {
    return "";
  }

  await ensureRfidMapLoaded(false);
  if (rfidToBibMap.has(upperTag)) {
    return rfidToBibMap.get(upperTag);
  }

  // Fallback direct DB query on cache miss (e.g. newly handed-over kit)
  const findRunner = await db.execute({
    sql: "SELECT bib_number FROM participants WHERE rfid_tag_id = ? LIMIT 1",
    args: [rawTag]
  });
  if (findRunner.rows.length > 0) {
    bibNumber = String(findRunner.rows[0].bib_number || "").trim();
    if (bibNumber) {
      rfidToBibMap.set(upperTag, bibNumber);
      unknownRfidMap.delete(upperTag);
      return bibNumber;
    }
  }

  unknownRfidMap.set(upperTag, nowMs);
  if (unknownRfidMap.size > 10000) {
    for (const [k, ts] of unknownRfidMap.entries()) {
      if (nowMs - ts >= UNKNOWN_RFID_TTL_MS) unknownRfidMap.delete(k);
    }
  }
  return "";
}

function cleanupDedupCacheIfNeeded(nowMs) {
  if (nowMs - lastDedupCleanupAt < 30000) return;
  lastDedupCleanupAt = nowMs;
  for (const [key, entry] of recentScanMap.entries()) {
    if (nowMs - entry.ts > DEDUP_WINDOW_MS * 2) {
      recentScanMap.delete(key);
    }
  }
}

function scheduleFlush(delayMs = FLUSH_INTERVAL_MS) {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushTimingQueue().catch((err) => {
      console.error("[TimingQueue] Background flush error:", err.message);
      if (scanBuffer.length > 0) {
        consecutiveFlushFailures += 1;
        const backoffMs = Math.min(FLUSH_INTERVAL_MS * Math.pow(2, consecutiveFlushFailures), 30000);
        scheduleFlush(backoffMs);
      }
    });
  }, delayMs);
  if (typeof flushTimer.unref === "function") {
    flushTimer.unref();
  }
}

/**
 * Flush buffered timing scans to MySQL in bulk batches within a single transaction
 */
export async function flushTimingQueue() {
  while (activeFlushPromise) {
    await activeFlushPromise;
  }
  if (scanBuffer.length === 0) {
    return { flushed: 0 };
  }

  activeFlushPromise = (async () => {
    let totalFlushed = 0;

    while (scanBuffer.length > 0) {
      const batch = scanBuffer.splice(0, MAX_BATCH_SIZE);
      if (batch.length === 0) break;

      // Deduplicate within this batch by (bibNumber, checkpointId), keeping the earliest scan
      const dedupedBatchMap = new Map();
      for (const item of batch) {
        const key = `${item.bibNumber}::${item.checkpointId}`;
        const existing = dedupedBatchMap.get(key);
        if (!existing || (item.elapsedSeconds > 0 && (existing.elapsedSeconds === 0 || item.elapsedSeconds < existing.elapsedSeconds))) {
          dedupedBatchMap.set(key, item);
        }
      }
      const uniqueBatch = Array.from(dedupedBatchMap.values());

      // Check already-persisted (bib_number, checkpoint_id) pairs using idx_t_timing_bib
      const batchBibs = Array.from(new Set(uniqueBatch.map((i) => i.bibNumber))).sort();
      const existingCheckpointKeys = new Set();
      if (batchBibs.length > 0) {
        const bibPlaceholders = batchBibs.map(() => "?").join(", ");
        const existingRes = await db.execute({
          sql: `SELECT bib_number, checkpoint_id FROM t_timing_scans WHERE bib_number IN (${bibPlaceholders})`,
          args: batchBibs
        });
        for (const r of existingRes.rows || []) {
          existingCheckpointKeys.add(`${String(r.bib_number)}::${String(r.checkpoint_id)}`);
        }
      }

      const freshScans = uniqueBatch.filter(
        (item) => !existingCheckpointKeys.has(`${item.bibNumber}::${item.checkpointId}`)
      );

      if (freshScans.length === 0) {
        consecutiveFlushFailures = 0;
        continue;
      }

      const placeholders = freshScans.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ");
      const insertArgs = [];
      const finishMap = new Map();
      const onTrackBibs = new Set();

      for (const item of freshScans) {
        insertArgs.push(
          item.bibNumber,
          item.checkpointId,
          item.checkpointName,
          item.km,
          item.scanTime,
          item.elapsedSeconds,
          item.pace,
          item.speedKmh,
          item.createdAt
        );
        if (item.checkpointId === "finish") {
          if (!finishMap.has(item.bibNumber)) {
            finishMap.set(item.bibNumber, item.scanTime);
          }
        } else {
          onTrackBibs.add(item.bibNumber);
        }
      }

      const statements = [
        {
          sql: `INSERT INTO t_timing_scans (bib_number, checkpoint_id, checkpoint_name, km, scan_time, elapsed_seconds, pace, speed_kmh, created_at) VALUES ${placeholders}`,
          args: insertArgs
        }
      ];

      if (finishMap.size > 0) {
        const finishBibs = Array.from(finishMap.keys()).sort();
        const caseClauses = finishBibs.map(() => "WHEN ? THEN ?").join(" ");
        const inPlaceholders = finishBibs.map(() => "?").join(", ");
        const finishArgs = [];
        for (const bib of finishBibs) {
          finishArgs.push(bib, finishMap.get(bib));
        }
        finishArgs.push(...finishBibs);

        statements.push({
          sql: `UPDATE t_participants SET status = 'FINISHED', finish_time = CASE bib_number ${caseClauses} END WHERE bib_number IN (${inPlaceholders}) AND (status != 'FINISHED' OR finish_time IS NULL OR finish_time = '')`,
          args: finishArgs
        });
      }

      const nonFinishBibs = Array.from(onTrackBibs).filter((b) => !finishMap.has(b)).sort();
      if (nonFinishBibs.length > 0) {
        const inPlaceholders = nonFinishBibs.map(() => "?").join(", ");
        statements.push({
          sql: `UPDATE t_participants SET status = 'ON_TRACK' WHERE bib_number IN (${inPlaceholders}) AND status NOT IN ('FINISHED', 'ON_TRACK')`,
          args: nonFinishBibs
        });
      }

      try {
        let attempt = 0;
        while (true) {
          try {
            await db.batch(statements);
            break;
          } catch (batchErr) {
            const isDeadlock = batchErr && (batchErr.errno === 1213 || batchErr.code === "ER_LOCK_DEADLOCK");
            if (isDeadlock && attempt < 3) {
              attempt += 1;
              await new Promise((r) => setTimeout(r, 25 * attempt + Math.floor(Math.random() * 25)));
              continue;
            }
            throw batchErr;
          }
        }
        consecutiveFlushFailures = 0;
        totalFlushed += freshScans.length;
        broadcastLiveScans(freshScans);
      } catch (err) {
        console.error("[TimingQueue] Batch flush failed, re-queueing batch:", err.message);
        if (scanBuffer.length + batch.length <= MAX_BUFFER_SIZE) {
          scanBuffer.unshift(...batch);
        } else {
          for (const item of batch) {
            if (item.dedupScanIds) {
              for (const [sid, ts] of item.dedupScanIds.entries()) {
                if (recentClientScanIds.get(sid) === ts) {
                  recentClientScanIds.delete(sid);
                }
              }
            }
            const itemDedupKey = `${item.bibNumber}::${item.checkpointId}`;
            const activeEntry = recentScanMap.get(itemDedupKey);
            if (activeEntry && activeEntry.record === item) {
              recentScanMap.delete(itemDedupKey);
            }
          }
        }
        throw err;
      }
    }

    return { flushed: totalFlushed };
  })();

  try {
    return await activeFlushPromise;
  } finally {
    activeFlushPromise = null;
  }
}

/**
 * Enqueue a single validated RFID/checkpoint scan with 15s antenna deduplication.
 * Scans without a real scanTime or exceeding DB column limits (bib: 30, checkpoint: 50) are rejected.
 */
let flagOffMutationGen = 0;
let flagOffLoadPromise = null;

export async function ensureFlagOffLoaded(force = false) {
  const now = Date.now();
  if (!force && flagOffLastLoadedAt > 0 && now - flagOffLastLoadedAt < FLAG_OFF_REFRESH_MS) return true;
  if (flagOffLoadPromise) return flagOffLoadPromise;

  const startGen = flagOffMutationGen;
  flagOffLoadPromise = (async () => {
    try {
      const res = await db.execute({
        sql: "SELECT details FROM audit_logs WHERE action = 'RACE_FLAG_OFF' ORDER BY id DESC",
        args: []
      });
      if (startGen !== flagOffMutationGen) return true;
      const nextMap = new Map();
      for (const row of res.rows || []) {
        try {
          const parsed = JSON.parse(row.details || "{}");
          const cat = String(parsed.categoryId || "all").toLowerCase();
          if (nextMap.has(cat)) continue;
          if (parsed.cleared) {
            nextMap.set(cat, null);
          } else if (parsed.gunStartAtMs) {
            nextMap.set(cat, {
              gunStartAtMs: Number(parsed.gunStartAtMs),
              gunStartIso: parsed.gunStartIso || new Date(Number(parsed.gunStartAtMs)).toISOString(),
              startedBy: parsed.startedBy || "admin"
            });
          }
        } catch {}
      }
      if (startGen !== flagOffMutationGen) return true;
      raceFlagOffMap.clear();
      for (const [k, v] of nextMap.entries()) {
        raceFlagOffMap.set(k, v);
      }
      flagOffLastLoadedAt = Date.now();
      return true;
    } catch (err) {
      console.warn("[TimingQueue] Flag-off load note:", err?.message);
      return false;
    } finally {
      flagOffLoadPromise = null;
    }
  })();

  return flagOffLoadPromise;
}

export function setRaceFlagOff(categoryId = "all", gunStartAtMs = Date.now(), startedBy = "admin") {
  flagOffMutationGen += 1;
  const cat = String(categoryId || "all").toLowerCase();
  const ts = Number(gunStartAtMs) || Date.now();
  const entry = {
    gunStartAtMs: ts,
    gunStartIso: new Date(ts).toISOString(),
    startedBy: String(startedBy || "admin")
  };
  raceFlagOffMap.set(cat, entry);
  flagOffLastLoadedAt = Date.now();
  return entry;
}

export function clearRaceFlagOff(categoryId = "all") {
  flagOffMutationGen += 1;
  const cat = String(categoryId || "all").toLowerCase();
  raceFlagOffMap.set(cat, null);
  flagOffLastLoadedAt = Date.now();
}

function parseScanInstantMs(scanTimeStr, referenceMs) {
  const raw = String(scanTimeStr || "").trim();
  if (!raw) return null;
  if (/^\d{13}$/.test(raw)) return Number(raw);
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/.test(raw)) {
    const normalized = raw.replace(" ", "T");
    const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized);
    const isoCandidate = hasTz ? normalized : `${normalized}+05:30`;
    const parsed = Date.parse(isoCandidate);
    if (Number.isFinite(parsed)) return parsed;
  }
  const timeMatch = raw.match(/^(\d{1,2}):(\d{2}):(\d{2})(?:\s*(AM|PM))?$/i);
  if (timeMatch && Number.isFinite(referenceMs) && referenceMs > 0) {
    let hh = Number(timeMatch[1]);
    const mm = Number(timeMatch[2]);
    const ss = Number(timeMatch[3]);
    const ampm = timeMatch[4] ? timeMatch[4].toUpperCase() : "";
    if (ampm === "PM" && hh < 12) hh += 12;
    if (ampm === "AM" && hh === 12) hh = 0;
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59 && ss >= 0 && ss <= 59) {
      const istDate = new Date(referenceMs + 19800_000).toISOString().slice(0, 10);
      const parsed = Date.parse(`${istDate}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}+05:30`);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

async function resolveCategoryForBib(bibNumber) {
  const upperBib = String(bibNumber || "").trim().toUpperCase();
  if (!upperBib) return { ok: true, category: "" };
  if (bibToCategoryMap.has(upperBib)) return { ok: true, category: bibToCategoryMap.get(upperBib) };
  const m = upperBib.match(/-(21K|10K|0?5K|0?2K)-/i);
  if (m) return { ok: true, category: m[1].toLowerCase().replace(/^0/, "") };
  try {
    const res = await db.execute({
      sql: "SELECT category_id FROM t_participants WHERE UPPER(bib_number) = ? LIMIT 1",
      args: [upperBib]
    });
    const cat = String(res.rows?.[0]?.category_id || "").trim().toLowerCase();
    if (cat) {
      bibToCategoryMap.set(upperBib, cat);
    }
    return { ok: true, category: cat };
  } catch (err) {
    console.warn("[TimingQueue] Category lookup error:", err?.message);
    return { ok: false, category: "" };
  }
}

export function getRaceFlagOffState() {
  const result = {};
  for (const [k, v] of raceFlagOffMap.entries()) {
    result[k] = v;
  }
  return result;
}

export async function enqueueTimingScan({
  scanId,
  bibNumber,
  rfidTag,
  checkpointId,
  checkpointName,
  km,
  scanTime,
  elapsedSeconds,
  pace,
  speedKmh,
  deferFlush = false
}) {
  const cleanScanId = scanId ? String(scanId).trim().slice(0, 80) : "";
  const resolvedBib = await resolveBibFromScan(bibNumber, rfidTag);
  const cleanCheckpoint = String(checkpointId || "").trim();
  const cleanScanTime = scanTime !== undefined && scanTime !== null ? String(scanTime).trim() : "";

  if (
    !resolvedBib ||
    resolvedBib.length > 30 ||
    !cleanCheckpoint ||
    cleanCheckpoint.length > 50 ||
    !cleanScanTime ||
    cleanScanTime.length > 35
  ) {
    return { status: "invalid" };
  }

  const nowMs = Date.now();
  if (cleanScanId) {
    const prevTs = recentClientScanIds.get(cleanScanId);
    if (prevTs && nowMs - prevTs < 3600_000) {
      return { status: "deduplicated", bibNumber: resolvedBib };
    }
  }

  if (scanBuffer.length >= MAX_BUFFER_SIZE) {
    await flushTimingQueue();
  }

  cleanupDedupCacheIfNeeded(nowMs);

  const dedupKey = `${resolvedBib}::${cleanCheckpoint}`;
  const recentEntry = recentScanMap.get(dedupKey);
  if (recentEntry && nowMs - recentEntry.ts < DEDUP_WINDOW_MS) {
    if (cleanScanId) {
      recentClientScanIds.set(cleanScanId, nowMs);
      if (recentEntry.record && recentEntry.record.dedupScanIds) {
        recentEntry.record.dedupScanIds.set(cleanScanId, nowMs);
      }
    }
    return { status: "deduplicated", bibNumber: resolvedBib };
  }
  const hasValidElapsed =
    elapsedSeconds !== undefined &&
    elapsedSeconds !== null &&
    elapsedSeconds !== "" &&
    Number.isFinite(Number(elapsedSeconds)) &&
    Number(elapsedSeconds) >= 0;

  let parsedElapsed = hasValidElapsed ? Math.trunc(Number(elapsedSeconds)) : 0;

  if (!hasValidElapsed) {
    const clockLoaded = await ensureFlagOffLoaded();
    const catRes = await resolveCategoryForBib(resolvedBib);
    if (!catRes.ok) {
      return { status: "retryable_error", bibNumber: resolvedBib };
    }
    const flagEntry = (catRes.category && raceFlagOffMap.has(catRes.category))
      ? raceFlagOffMap.get(catRes.category)
      : raceFlagOffMap.get("all");
    if (!clockLoaded && !flagEntry) {
      return { status: "retryable_error", bibNumber: resolvedBib };
    }
    if (flagEntry && flagEntry.gunStartAtMs > 0) {
      const scanInstantMs = parseScanInstantMs(cleanScanTime, flagEntry.gunStartAtMs);
      if (scanInstantMs !== null && scanInstantMs >= flagEntry.gunStartAtMs) {
        parsedElapsed = Math.floor((scanInstantMs - flagEntry.gunStartAtMs) / 1000);
      }
    }
  }

  const commitNowMs = Date.now();
  if (cleanScanId) {
    const prevTsAfterPrep = recentClientScanIds.get(cleanScanId);
    if (prevTsAfterPrep && commitNowMs - prevTsAfterPrep < 3600_000) {
      return { status: "deduplicated", bibNumber: resolvedBib };
    }
  }
  const recentEntryAfterPrep = recentScanMap.get(dedupKey);
  if (recentEntryAfterPrep && commitNowMs - recentEntryAfterPrep.ts < DEDUP_WINDOW_MS) {
    if (cleanScanId) {
      recentClientScanIds.set(cleanScanId, commitNowMs);
      if (recentEntryAfterPrep.record && recentEntryAfterPrep.record.dedupScanIds) {
        recentEntryAfterPrep.record.dedupScanIds.set(cleanScanId, commitNowMs);
      }
    }
    return { status: "deduplicated", bibNumber: resolvedBib };
  }
  if (cleanScanId) {
    recentClientScanIds.set(cleanScanId, commitNowMs);
    if (recentClientScanIds.size > 50000) {
      const oldestKey = recentClientScanIds.keys().next().value;
      if (oldestKey !== undefined) recentClientScanIds.delete(oldestKey);
    }
  }

  const cleanPace =
    pace !== undefined && pace !== null && String(pace).trim()
      ? String(pace).trim().slice(0, 20)
      : null;

  const parsedSpeed =
    speedKmh !== undefined &&
    speedKmh !== null &&
    speedKmh !== "" &&
    Number.isFinite(Number(speedKmh))
      ? Number(speedKmh)
      : null;

  const dedupScanIds = new Map();
  if (cleanScanId) {
    dedupScanIds.set(cleanScanId, commitNowMs);
  }

  const record = {
    scanId: cleanScanId,
    dedupScanIds,
    bibNumber: resolvedBib,
    checkpointId: cleanCheckpoint,
    checkpointName: String(checkpointName || cleanCheckpoint).slice(0, 100),
    km: Number.isFinite(Number(km)) ? Number(km) : 0,
    scanTime: cleanScanTime,
    elapsedSeconds: parsedElapsed,
    pace: cleanPace,
    speedKmh: parsedSpeed,
    createdAt: getIstMysqlDatetime(new Date(nowMs))
  };

  recentScanMap.set(dedupKey, { ts: nowMs, record });
  scanBuffer.push(record);

  if (scanBuffer.length >= MAX_BATCH_SIZE || (!deferFlush && isServerlessEnv())) {
    await flushTimingQueue();
  } else {
    scheduleFlush();
  }

  return { status: "queued", bibNumber: resolvedBib };
}

function disconnectSseClient(client) {
  if (!client) return;
  if (client.heartbeat) {
    clearInterval(client.heartbeat);
    client.heartbeat = null;
  }
  if (client.drainTimer) {
    clearTimeout(client.drainTimer);
    client.drainTimer = null;
  }
  client.pendingFrames.length = 0;
  liveSseClients.delete(client.res);
  if (liveSseClients.size === 0) {
    if (sharedPollTimer) {
      clearInterval(sharedPollTimer);
      sharedPollTimer = null;
    }
    sharedLastSeenScanId = null;
    pendingGapStartTick = 0;
    emittedScanIds.clear();
    recentLocalPollKeys.clear();
  }
  if (!client.res.writableEnded && !client.res.destroyed) {
    try {
      client.res.destroy();
    } catch {}
  }
}

function flushClientPendingFrames(client) {
  if (client.drainTimer) {
    clearTimeout(client.drainTimer);
    client.drainTimer = null;
  }
  while (client.pendingFrames.length > 0) {
    if (client.res.writableEnded || client.res.destroyed) {
      disconnectSseClient(client);
      return;
    }
    const nextFrame = client.pendingFrames.shift();
    let ok = false;
    try {
      ok = client.res.write(nextFrame);
    } catch {
      disconnectSseClient(client);
      return;
    }
    if (!ok) {
      client.draining = true;
      client.drainTimer = setTimeout(() => {
        disconnectSseClient(client);
      }, SSE_DRAIN_TIMEOUT_MS);
      if (typeof client.drainTimer.unref === "function") client.drainTimer.unref();
      return;
    }
  }
  client.draining = false;
}

function writeSseFrame(client, frame) {
  if (!client || client.res.writableEnded || client.res.destroyed) {
    disconnectSseClient(client);
    return;
  }
  if (client.draining) {
    if (client.pendingFrames.length >= SSE_MAX_PENDING_FRAMES) {
      disconnectSseClient(client);
      return;
    }
    client.pendingFrames.push(frame);
    return;
  }
  let ok = false;
  try {
    ok = client.res.write(frame);
  } catch {
    disconnectSseClient(client);
    return;
  }
  if (!ok) {
    client.draining = true;
    if (!client.drainTimer) {
      client.drainTimer = setTimeout(() => {
        disconnectSseClient(client);
      }, SSE_DRAIN_TIMEOUT_MS);
      if (typeof client.drainTimer.unref === "function") client.drainTimer.unref();
    }
  }
}

function recordRecentBroadcasts(scans) {
  if (liveSseClients.size === 0 && !sharedPollTimer) return;
  for (const s of scans) {
    recentLocalPollKeys.add(`${s.bibNumber}::${s.checkpointId}`);
  }
  if (recentLocalPollKeys.size > 50000) {
    const excess = recentLocalPollKeys.size - 50000;
    let removed = 0;
    for (const k of recentLocalPollKeys) {
      recentLocalPollKeys.delete(k);
      if (++removed >= excess) break;
    }
  }
}

function broadcastLiveScans(scans, { fromSharedPoller = false } = {}) {
  if (!Array.isArray(scans) || scans.length === 0) return;
  if (!fromSharedPoller) {
    recordRecentBroadcasts(scans);
  }
  if (liveSseClients.size === 0) return;
  const payload = JSON.stringify({
    type: "splits",
    count: scans.length,
    scans: scans.map((s) => ({
      bibNumber: s.bibNumber,
      checkpointId: s.checkpointId,
      checkpointName: s.checkpointName,
      km: s.km,
      scanTime: s.scanTime,
      elapsedSeconds: s.elapsedSeconds,
      pace: s.pace,
      speedKmh: s.speedKmh
    }))
  });
  const frame = `event: splits\ndata: ${payload}\n\n`;
  for (const client of Array.from(liveSseClients.values())) {
    writeSseFrame(client, frame);
  }
}

async function executeBoundedPollQuery(sql, args = []) {
  let timer;
  try {
    return await Promise.race([
      db.execute({ sql, args }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("Shared poll DB timeout")), SHARED_POLL_TIMEOUT_MS);
        if (typeof timer.unref === "function") timer.unref();
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function ensureSharedPollBaseline() {
  if (sharedLastSeenScanId !== null) return sharedLastSeenScanId;
  if (sharedBaselinePromise) return sharedBaselinePromise;
  sharedBaselinePromise = (async () => {
    const maxRes = await executeBoundedPollQuery("SELECT COALESCE(MAX(id), 0) AS max_id FROM t_timing_scans", []);
    const baseline = Number(maxRes.rows?.[0]?.max_id || 0);
    sharedLastSeenScanId = baseline;
    return baseline;
  })();
  try {
    return await sharedBaselinePromise;
  } finally {
    sharedBaselinePromise = null;
  }
}

function trimEmittedScanIds() {
  if (emittedScanIds.size <= 5000) return;
  const excess = emittedScanIds.size - 5000;
  let removed = 0;
  for (const id of emittedScanIds) {
    emittedScanIds.delete(id);
    if (++removed >= excess) break;
  }
}

async function pollSharedTimingScans() {
  if (sharedPollInFlight || liveSseClients.size === 0) return;
  sharedPollInFlight = true;
  sharedPollTickCount += 1;
  try {
    if (sharedLastSeenScanId === null) {
      await ensureSharedPollBaseline();
      return;
    }

    let pages = 0;
    while (pages < 5 && liveSseClients.size > 0) {
      pages += 1;
      const res = await executeBoundedPollQuery(
        `SELECT id, bib_number, checkpoint_id, checkpoint_name, km, scan_time, elapsed_seconds, pace, speed_kmh
         FROM t_timing_scans
         WHERE id > ?
         ORDER BY id ASC
         LIMIT ?`,
        [sharedLastSeenScanId, SHARED_POLL_LIMIT]
      );
      if (liveSseClients.size === 0 || sharedLastSeenScanId === null) break;
      const rows = res.rows || [];
      if (rows.length === 0) break;

      // Advance cursor conservatively across contiguous IDs to tolerate out-of-order commits
      let expectedNextId = sharedLastSeenScanId + 1;
      let contiguousCursor = sharedLastSeenScanId;
      let sawGap = false;
      const crossWorkerScans = [];

      for (const r of rows) {
        const rowId = Number(r.id);
        if (!sawGap && rowId === expectedNextId) {
          contiguousCursor = rowId;
          expectedNextId = rowId + 1;
        } else if (rowId > expectedNextId) {
          sawGap = true;
        }

        if (emittedScanIds.has(rowId)) {
          continue;
        }
        emittedScanIds.add(rowId);

        const key = `${r.bib_number}::${r.checkpoint_id}`;
        if (recentLocalPollKeys.delete(key)) {
          continue;
        }

        crossWorkerScans.push({
          bibNumber: r.bib_number,
          checkpointId: r.checkpoint_id,
          checkpointName: r.checkpoint_name,
          km: r.km,
          scanTime: r.scan_time,
          elapsedSeconds: r.elapsed_seconds,
          pace: r.pace,
          speedKmh: r.speed_kmh
        });
      }

      if (!sawGap) {
        sharedLastSeenScanId = contiguousCursor;
        pendingGapStartTick = 0;
      } else {
        if (contiguousCursor > sharedLastSeenScanId) {
          sharedLastSeenScanId = contiguousCursor;
          pendingGapStartTick = sharedPollTickCount;
        } else if (pendingGapStartTick === 0) {
          pendingGapStartTick = sharedPollTickCount;
        }
        if (sharedPollTickCount - pendingGapStartTick >= GAP_GRACE_TICKS) {
          sharedLastSeenScanId = Number(rows[rows.length - 1].id || sharedLastSeenScanId);
          pendingGapStartTick = 0;
        }
      }

      trimEmittedScanIds();
      if (crossWorkerScans.length > 0) {
        broadcastLiveScans(crossWorkerScans, { fromSharedPoller: true });
      }
      if (rows.length < SHARED_POLL_LIMIT || sawGap) break;
    }
  } catch (err) {
    console.warn("[TimingQueue] Shared live poll note:", err?.message);
  } finally {
    sharedPollInFlight = false;
  }
}

function ensureSharedPollRunning() {
  if (sharedPollTimer) return;
  sharedPollTimer = setInterval(() => {
    void pollSharedTimingScans();
  }, SHARED_POLL_INTERVAL_MS);
  if (typeof sharedPollTimer.unref === "function") sharedPollTimer.unref();
}

export async function subscribeTimingLive(req, res) {
  if (liveSseClients.size >= MAX_SSE_CLIENTS) {
    res.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ success: false, error: "Too many live stream clients" }));
    return;
  }

  try {
    await ensureSharedPollBaseline();
  } catch (err) {
    console.warn("[TimingQueue] Live stream baseline error:", err?.message);
    if (!res.headersSent && !res.writableEnded && !res.destroyed) {
      res.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ success: false, error: "Live stream baseline unavailable" }));
    }
    return;
  }

  if (req.destroyed || res.writableEnded || res.destroyed) {
    return;
  }

  if (liveSseClients.size >= MAX_SSE_CLIENTS) {
    res.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ success: false, error: "Too many live stream clients" }));
    return;
  }

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no"
  });

  const client = {
    res,
    draining: false,
    drainTimer: null,
    pendingFrames: [],
    heartbeat: null
  };
  liveSseClients.set(res, client);
  writeSseFrame(client, `event: connected\ndata: ${JSON.stringify({ ok: true, stats: getTimingQueueStats() })}\n\n`);

  res.on("drain", () => {
    flushClientPendingFrames(client);
  });

  client.heartbeat = setInterval(() => {
    writeSseFrame(client, ": keepalive\n\n");
  }, 15000);
  if (typeof client.heartbeat.unref === "function") client.heartbeat.unref();

  res.on("close", () => {
    disconnectSseClient(client);
  });

  ensureSharedPollRunning();
}

export function getTimingQueueStats() {
  return {
    buffered: scanBuffer.length,
    rfidMappingsLoaded: rfidToBibMap.size,
    dedupKeysTracked: recentScanMap.size,
    liveClients: liveSseClients.size
  };
}
