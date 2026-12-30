import { db, getDbStatus, getIstMysqlDatetime } from "./db.js";

const RETRY_DELAYS_MS = [30_000, 60_000, 180_000, 300_000, 600_000];
const MAX_ATTEMPTS = RETRY_DELAYS_MS.length;
const MAX_MEM_QUEUE = 5000;

const memOutbox = [];
let dbTableMissing = false;
let workerTimer = null;
let activeProcessPromise = null;
const CLAIM_LEASE_MS = 120_000;

function nextRetryTimestamp(attemptIndex) {
  const idx = Math.min(RETRY_DELAYS_MS.length - 1, Math.max(0, attemptIndex));
  return Date.now() + RETRY_DELAYS_MS[idx];
}

export async function enqueueFailedSms({ mobile, message, templateId = "", kind = "general", error = "" }) {
  const cleanMobile = String(mobile || "").replace(/\D/g, "").slice(-10);
  if (cleanMobile.length !== 10 || !message || kind === "otp") {
    return { queued: false };
  }

  const nextRetryAt = nextRetryTimestamp(0);
  const safeErr = String(error || "").slice(0, 480);

  if (!dbTableMissing && getDbStatus().isInitialized) {
    try {
      await db.execute({
        sql: `INSERT INTO t_sms_outbox (mobile, message, template_id, kind, status, attempts, max_attempts, last_error, next_retry_at, created_at)
              VALUES (?, ?, ?, ?, 'PENDING', 0, ?, ?, ?, ?)`,
        args: [cleanMobile, message, String(templateId || ""), String(kind || "general").slice(0, 40), MAX_ATTEMPTS, safeErr, nextRetryAt, getIstMysqlDatetime()]
      });
      return { queued: true, storage: "db" };
    } catch (err) {
      if (err && (err.errno === 1146 || err.code === "ER_NO_SUCH_TABLE" || err.errno === 1142)) {
        dbTableMissing = true;
      } else {
        console.warn("[SMS Outbox] DB enqueue failed, using memory queue:", err?.message);
      }
    }
  }

  if (memOutbox.length < MAX_MEM_QUEUE) {
    memOutbox.push({
      mobile: cleanMobile,
      message,
      templateId: String(templateId || ""),
      kind: String(kind || "general"),
      attempts: 0,
      maxAttempts: MAX_ATTEMPTS,
      lastError: safeErr,
      nextRetryAt
    });
    return { queued: true, storage: "memory" };
  }
  return { queued: false };
}

export async function enqueueFailedSmsBatch(items = []) {
  const valid = [];
  const nextRetryAt = nextRetryTimestamp(0);
  const createdAt = getIstMysqlDatetime();
  for (const item of items) {
    const cleanMobile = String(item?.mobile || "").replace(/\D/g, "").slice(-10);
    if (cleanMobile.length !== 10 || !item?.message || item?.kind === "otp") {
      valid.push(null);
      continue;
    }
    valid.push({
      mobile: cleanMobile,
      message: item.message,
      templateId: String(item.templateId || ""),
      kind: String(item.kind || "general").slice(0, 40),
      lastError: String(item.error || "").slice(0, 480)
    });
  }

  const results = valid.map((v) => Boolean(v));
  const dbEntries = [];
  for (let idx = 0; idx < valid.length; idx += 1) {
    if (valid[idx]) dbEntries.push({ idx, row: valid[idx] });
  }
  if (dbEntries.length === 0) return results;

  const storedInDb = new Array(valid.length).fill(false);
  if (!dbTableMissing && getDbStatus().isInitialized) {
    const BATCH_LIMIT = 200;
    try {
      for (let i = 0; i < dbEntries.length; i += BATCH_LIMIT) {
        const slice = dbEntries.slice(i, i + BATCH_LIMIT);
        const placeholders = slice.map(() => "(?, ?, ?, ?, 'PENDING', 0, ?, ?, ?, ?)").join(", ");
        const args = [];
        for (const { row: r } of slice) {
          args.push(r.mobile, r.message, r.templateId, r.kind, MAX_ATTEMPTS, r.lastError, nextRetryAt, createdAt);
        }
        await db.execute({
          sql: `INSERT INTO t_sms_outbox (mobile, message, template_id, kind, status, attempts, max_attempts, last_error, next_retry_at, created_at) VALUES ${placeholders}`,
          args
        });
        for (const { idx } of slice) {
          storedInDb[idx] = true;
        }
      }
      return results;
    } catch (err) {
      if (err && (err.errno === 1146 || err.code === "ER_NO_SUCH_TABLE" || err.errno === 1142)) {
        dbTableMissing = true;
      } else {
        console.warn("[SMS Outbox] DB batch enqueue failed, using memory queue for remaining items:", err?.message);
      }
    }
  }

  return valid.map((v, idx) => {
    if (storedInDb[idx]) return true;
    if (!v || memOutbox.length >= MAX_MEM_QUEUE) return false;
    memOutbox.push({
      mobile: v.mobile,
      message: v.message,
      templateId: v.templateId,
      kind: v.kind,
      attempts: 0,
      maxAttempts: MAX_ATTEMPTS,
      lastError: v.lastError,
      nextRetryAt
    });
    return true;
  });
}

export async function processSmsOutbox(dispatchFn, batchSize = 10, options = {}) {
  if (activeProcessPromise || typeof dispatchFn !== "function") {
    return { processed: 0, sent: 0, failed: 0 };
  }

  const maxDurationMs = Number(options?.maxDurationMs) > 0 ? Number(options.maxDurationMs) : 0;
  const deadline = maxDurationMs > 0 ? Date.now() + maxDurationMs : Infinity;

  const runPromise = (async () => {
    let processed = 0;
    let sent = 0;
    let failed = 0;
    const now = Date.now();

    // 1. Process DB outbox if available (atomic claim per row for multi-worker safety)
    if (!dbTableMissing && getDbStatus().isInitialized) {
      try {
        const dueRes = await db.execute({
          sql: `SELECT id, mobile, message, template_id, kind, attempts, max_attempts
                FROM t_sms_outbox
                WHERE status IN ('PENDING', 'PROCESSING') AND next_retry_at <= ?
                ORDER BY next_retry_at ASC, id ASC
                LIMIT ?`,
          args: [now, batchSize]
        });
        for (const row of dueRes.rows || []) {
          if (Date.now() >= deadline) break;
          const leaseUntil = Date.now() + CLAIM_LEASE_MS;
          const claimRes = await db.execute({
            sql: `UPDATE t_sms_outbox
                  SET status = 'PROCESSING', next_retry_at = ?
                  WHERE id = ? AND status IN ('PENDING', 'PROCESSING') AND next_retry_at <= ?`,
            args: [leaseUntil, row.id, now]
          });
          if (Number(claimRes.affectedRows || 0) !== 1) {
            continue;
          }

          processed += 1;
          const remainingMs = maxDurationMs > 0 ? Math.max(0, deadline - Date.now()) : 0;
          const res = await dispatchFn({
            mobile: row.mobile,
            message: row.message,
            templateId: row.template_id,
            kind: row.kind,
            skipOutbox: true,
            ...(maxDurationMs > 0 ? {
              timeoutMs: Math.min(12000, Math.max(2000, Math.floor(remainingMs * 0.7))),
              maxAttempts: remainingMs < 15000 ? 1 : 3
            } : {})
          });

          if (res && res.success && !res.simulated) {
            sent += 1;
            await db.execute({
              sql: "UPDATE t_sms_outbox SET status = 'SENT', attempts = attempts + 1, sent_at = ? WHERE id = ?",
              args: [getIstMysqlDatetime(), row.id]
            });
          } else if (res && res.success && res.simulated) {
            // Pause retry without completing or exhausting attempts when gateway is in simulated mode
            await db.execute({
              sql: "UPDATE t_sms_outbox SET status = 'PENDING', next_retry_at = ? WHERE id = ?",
              args: [nextRetryTimestamp(0), row.id]
            });
          } else {
            failed += 1;
            const nextAttempts = Number(row.attempts || 0) + 1;
            const maxAtt = Number(row.max_attempts || MAX_ATTEMPTS);
            const exhausted = nextAttempts >= maxAtt;
            await db.execute({
              sql: "UPDATE t_sms_outbox SET attempts = ?, status = ?, last_error = ?, next_retry_at = ? WHERE id = ?",
              args: [
                nextAttempts,
                exhausted ? "FAILED" : "PENDING",
                String(res?.gatewayResponse || "Gateway failure").slice(0, 480),
                exhausted ? 0 : nextRetryTimestamp(nextAttempts),
                row.id
              ]
            });
          }
        }
      } catch (err) {
        if (err && (err.errno === 1146 || err.code === "ER_NO_SUCH_TABLE")) {
          dbTableMissing = true;
        } else {
          console.warn("[SMS Outbox] DB process error:", err?.message);
        }
      }
    }

    // 2. Process in-memory fallback queue
    for (let i = memOutbox.length - 1; i >= 0 && processed < batchSize * 2; i--) {
      if (Date.now() >= deadline) break;
      const item = memOutbox[i];
      if (item.nextRetryAt > now) continue;
      processed += 1;
      const remainingMs = maxDurationMs > 0 ? Math.max(0, deadline - Date.now()) : 0;
      const res = await dispatchFn({
        mobile: item.mobile,
        message: item.message,
        templateId: item.templateId,
        kind: item.kind,
        skipOutbox: true,
        ...(maxDurationMs > 0 ? {
          timeoutMs: Math.min(12000, Math.max(2000, Math.floor(remainingMs * 0.7))),
          maxAttempts: remainingMs < 15000 ? 1 : 3
        } : {})
      });
      if (res && res.success && !res.simulated) {
        sent += 1;
        memOutbox.splice(i, 1);
      } else if (res && res.success && res.simulated) {
        item.nextRetryAt = nextRetryTimestamp(0);
      } else {
        failed += 1;
        item.attempts += 1;
        if (item.attempts >= item.maxAttempts) {
          memOutbox.splice(i, 1);
        } else {
          item.lastError = String(res?.gatewayResponse || "Gateway failure").slice(0, 480);
          item.nextRetryAt = nextRetryTimestamp(item.attempts);
        }
      }
    }

    return { processed, sent, failed };
  })();

  activeProcessPromise = runPromise;
  try {
    return await runPromise;
  } finally {
    if (activeProcessPromise === runPromise) {
      activeProcessPromise = null;
    }
  }
}

export function startSmsOutboxWorker(dispatchFn, intervalMs = 30_000) {
  if (workerTimer || typeof dispatchFn !== "function") return;
  workerTimer = setInterval(() => {
    processSmsOutbox(dispatchFn, 10).catch((err) => {
      console.warn("[SMS Outbox Worker]:", err?.message);
    });
  }, intervalMs);
  if (typeof workerTimer.unref === "function") {
    workerTimer.unref();
  }
}

export function stopSmsOutboxWorker() {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
  return activeProcessPromise || Promise.resolve();
}

export function getSmsOutboxMemoryCount() {
  return memOutbox.length;
}
