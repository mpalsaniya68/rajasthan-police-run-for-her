import { db, getIstMysqlDatetime } from "./db.js";

const FLUSH_INTERVAL_MS = 250;
const MAX_BATCH_SIZE = 250;
const DEDUP_WINDOW_MS = 15000;
const RFID_MAP_REFRESH_MS = 60000;
const MAX_BUFFER_SIZE = 50000;

const scanBuffer = [];
const recentScanMap = new Map(); // `${bibNumber}::${checkpointId}` -> timestampMs
const rfidToBibMap = new Map();  // uppercase(rfidTagId) -> bibNumber

let rfidMapLastLoadedAt = 0;
let rfidMapLoadPromise = null;
let flushTimer = null;
let activeFlushPromise = null;
let lastDedupCleanupAt = Date.now();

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
    }
  }
  return bibNumber;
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

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushTimingQueue().catch((err) => {
      console.error("[TimingQueue] Background flush error:", err.message);
    });
  }, FLUSH_INTERVAL_MS);
  if (typeof flushTimer.unref === "function") {
    flushTimer.unref();
  }
}

/**
 * Flush buffered timing scans to MySQL in bulk batches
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

      const placeholders = batch.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ");
      const insertArgs = [];
      for (const item of batch) {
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
      }

      try {
        await db.execute({
          sql: `INSERT INTO t_timing_scans (bib_number, checkpoint_id, checkpoint_name, km, scan_time, elapsed_seconds, pace, speed_kmh, created_at) VALUES ${placeholders}`,
          args: insertArgs
        });

        // Bulk participant status updates
        const finishMap = new Map();
        const onTrackBibs = new Set();

        for (const item of batch) {
          if (item.checkpointId === "finish") {
            finishMap.set(item.bibNumber, item.scanTime || "00:50:00");
          } else {
            onTrackBibs.add(item.bibNumber);
          }
        }

        if (finishMap.size > 0) {
          const finishBibs = Array.from(finishMap.keys());
          const caseClauses = finishBibs.map(() => "WHEN ? THEN ?").join(" ");
          const inPlaceholders = finishBibs.map(() => "?").join(", ");
          const finishArgs = [];
          for (const bib of finishBibs) {
            finishArgs.push(bib, finishMap.get(bib));
          }
          finishArgs.push(...finishBibs);

          await db.execute({
            sql: `UPDATE t_participants SET status = 'FINISHED', finish_time = CASE bib_number ${caseClauses} END WHERE bib_number IN (${inPlaceholders})`,
            args: finishArgs
          });
        }

        const nonFinishBibs = Array.from(onTrackBibs).filter((b) => !finishMap.has(b));
        if (nonFinishBibs.length > 0) {
          const inPlaceholders = nonFinishBibs.map(() => "?").join(", ");
          await db.execute({
            sql: `UPDATE t_participants SET status = 'ON_TRACK' WHERE bib_number IN (${inPlaceholders}) AND status NOT IN ('FINISHED', 'ON_TRACK')`,
            args: nonFinishBibs
          });
        }

        totalFlushed += batch.length;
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
 * Enqueue a single validated RFID/checkpoint scan with 15s antenna deduplication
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
  speedKmh
}) {
  const resolvedBib = await resolveBibFromScan(bibNumber, rfidTag);
  const cleanCheckpoint = String(checkpointId || "").trim();

  if (!resolvedBib || !cleanCheckpoint) {
    return { status: "invalid" };
  }

  const nowMs = Date.now();
  cleanupDedupCacheIfNeeded(nowMs);

  const dedupKey = `${resolvedBib}::${cleanCheckpoint}`;
  const lastSeenMs = recentScanMap.get(dedupKey);
  if (lastSeenMs && nowMs - lastSeenMs < DEDUP_WINDOW_MS) {
    return { status: "deduplicated", bibNumber: resolvedBib };
  }
  recentScanMap.set(dedupKey, nowMs);

  const record = {
    bibNumber: resolvedBib,
    checkpointId: cleanCheckpoint,
    checkpointName: String(checkpointName || cleanCheckpoint).slice(0, 100),
    km: Number(km) || 0,
    scanTime: String(scanTime || "06:30:00 AM").slice(0, 35),
    elapsedSeconds: Math.max(0, parseInt(elapsedSeconds, 10) || 1800),
    pace: String(pace || "5:00 min/km").slice(0, 20),
    speedKmh: Number(speedKmh) || 12.0,
    createdAt: getIstMysqlDatetime(new Date(nowMs))
  };

  if (scanBuffer.length >= MAX_BUFFER_SIZE) {
    await flushTimingQueue();
  }

  scanBuffer.push(record);

  if (isServerlessEnv() || scanBuffer.length >= MAX_BATCH_SIZE) {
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
