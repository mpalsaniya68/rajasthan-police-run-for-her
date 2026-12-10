import { db, getIstMysqlDatetime } from "./db.js";

const FLUSH_INTERVAL_MS = 250;
const MAX_BATCH_SIZE = 250;
const DEDUP_WINDOW_MS = 15000;
const UNKNOWN_RFID_TTL_MS = 30000;
const RFID_MAP_REFRESH_MS = 60000;
const MAX_BUFFER_SIZE = 50000;

const scanBuffer = [];
const recentScanMap = new Map(); // `${bibNumber}::${checkpointId}` -> timestampMs
const rfidToBibMap = new Map();  // uppercase(rfidTagId) -> bibNumber
const unknownRfidMap = new Map(); // uppercase(rfidTagId) -> timestampMs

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
        sql: "SELECT bib_number, rfid_tag_id FROM t_participants WHERE rfid_tag_id IS NOT NULL AND rfid_tag_id != ''",
        args: []
      });
      for (const row of res.rows) {
        const tag = String(row.rfid_tag_id || "").trim().toUpperCase();
        const bib = String(row.bib_number || "").trim();
        if (tag && bib) {
          rfidToBibMap.set(tag, bib);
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
  if (bibNumber) return bibNumber;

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
  for (const [key, ts] of recentScanMap.entries()) {
    if (nowMs - ts > DEDUP_WINDOW_MS * 2) {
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
  if (activeFlushPromise) {
    return activeFlushPromise;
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
      } catch (err) {
        console.error("[TimingQueue] Batch flush failed, re-queueing batch:", err.message);
        if (scanBuffer.length + batch.length <= MAX_BUFFER_SIZE) {
          scanBuffer.unshift(...batch);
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
export async function enqueueTimingScan({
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

  if (scanBuffer.length >= MAX_BUFFER_SIZE) {
    await flushTimingQueue();
  }

  const nowMs = Date.now();
  cleanupDedupCacheIfNeeded(nowMs);

  const dedupKey = `${resolvedBib}::${cleanCheckpoint}`;
  const lastSeenMs = recentScanMap.get(dedupKey);
  if (lastSeenMs && nowMs - lastSeenMs < DEDUP_WINDOW_MS) {
    return { status: "deduplicated", bibNumber: resolvedBib };
  }

  const parsedElapsed =
    elapsedSeconds !== undefined &&
    elapsedSeconds !== null &&
    elapsedSeconds !== "" &&
    Number.isFinite(Number(elapsedSeconds)) &&
    Number(elapsedSeconds) >= 0
      ? Math.trunc(Number(elapsedSeconds))
      : 0;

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

  const record = {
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

  recentScanMap.set(dedupKey, nowMs);
  scanBuffer.push(record);

  if (scanBuffer.length >= MAX_BATCH_SIZE || (!deferFlush && isServerlessEnv())) {
    await flushTimingQueue();
  } else {
    scheduleFlush();
  }

  return { status: "queued", bibNumber: resolvedBib };
}

export function getTimingQueueStats() {
  return {
    buffered: scanBuffer.length,
    rfidMappingsLoaded: rfidToBibMap.size,
    dedupKeysTracked: recentScanMap.size
  };
}
