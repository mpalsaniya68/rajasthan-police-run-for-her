/**
 * Race-Day RFID Timing Load & Accuracy Test Harness
 * Simulates thousands of runners crossing Start, Split, and Finish RFID mats
 * with duplicate antenna bounces, stray unmapped tags, and late overwrite attempts.
 *
 * Usage:
 *   node scripts/load-test-rfid.mjs --runners=5000 --concurrency=12
 */
import http from "node:http";
import crypto from "node:crypto";
import { db, initDatabase, getIstMysqlDatetime } from "../server/db.js";
import { handleApiRequest } from "../server/apiRouter.js";
import { flushTimingQueue, ensureRfidMapLoaded, getTimingQueueStats } from "../server/timingQueue.js";

const argMap = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? "true"];
  })
);

const RUNNER_COUNT = Math.max(100, Number(argMap.runners) || 5000);
const CONCURRENCY = Math.max(1, Number(argMap.concurrency) || 12);
const BATCH_SIZE = Math.min(2000, Math.max(50, Number(argMap.batch) || 500));
const PREFIX = `LT-RFID-${Date.now().toString(36).toUpperCase()}`;

if (!process.env.TIMING_API_KEY) {
  process.env.TIMING_API_KEY = crypto.randomBytes(24).toString("hex");
}
const TIMING_KEY = process.env.TIMING_API_KEY;

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

async function postJson(baseUrl, path, payload) {
  const start = performance.now();
  const res = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Timing-Key": TIMING_KEY
    },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  const ms = performance.now() - start;
  return { status: res.status, data, ms };
}

async function runPool(items, concurrency, worker) {
  let idx = 0;
  const results = new Array(items.length);
  const workers = Array.from({ length: concurrency }, async () => {
    while (idx < items.length) {
      const current = idx++;
      results[current] = await worker(items[current], current);
    }
  });
  await Promise.all(workers);
  return results;
}

async function seedTestRunners() {
  const now = getIstMysqlDatetime();
  const chunkSize = 500;
  for (let start = 0; start < RUNNER_COUNT; start += chunkSize) {
    const end = Math.min(RUNNER_COUNT, start + chunkSize);
    const placeholders = [];
    const args = [];
    for (let i = start; i < end; i++) {
      const id = `${PREFIX}-${i}`;
      const bib = `${PREFIX}-${String(i).padStart(5, "0")}`;
      const tag = `TAG-${PREFIX}-${String(i).padStart(5, "0")}`;
      const mobile = `99${String(10000000 + i).slice(-8)}`;
      const certId = `CERT-${PREFIX}-${i}`;
      placeholders.push("(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
      args.push(
        id,
        bib,
        `LoadTest Runner ${i}`,
        i % 2 === 0 ? "Female" : "Male",
        "1998-05-15",
        mobile,
        "O+",
        "10k",
        "10 KM Speed Run",
        "jaipur",
        "Jaipur",
        "M",
        "REGISTERED",
        tag,
        now,
        certId
      );
    }
    await db.execute({
      sql: `INSERT INTO t_participants
              (id, bib_number, full_name, gender, dob, mobile, blood_group, category_id, category_name, district_id, district_name, tshirt_size, status, rfid_tag_id, created_at, certificate_id)
            VALUES ${placeholders.join(", ")}`,
      args
    });
  }
}

async function cleanupTestRunners() {
  await db.execute({
    sql: "DELETE FROM t_timing_scans WHERE bib_number LIKE ?",
    args: [`${PREFIX}-%`]
  });
  await db.execute({
    sql: "DELETE FROM t_participants WHERE id LIKE ?",
    args: [`${PREFIX}-%`]
  });
}

async function main() {
  console.log(`\n=== RFID Race-Day Load & Accuracy Test (${RUNNER_COUNT} runners, concurrency=${CONCURRENCY}) ===`);
  await initDatabase();

  const server = http.createServer((req, res) => {
    handleApiRequest(req, res);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    const tSeed0 = performance.now();
    await seedTestRunners();
    await ensureRfidMapLoaded(true);
    console.log(`[1/5] Seeded ${RUNNER_COUNT} runners + loaded RFID RAM map in ${Math.round(performance.now() - tSeed0)}ms`);

    const allBibs = Array.from({ length: RUNNER_COUNT }, (_, i) => ({
      bib: `${PREFIX}-${String(i).padStart(5, "0")}`,
      tag: `TAG-${PREFIX}-${String(i).padStart(5, "0")}`
    }));

    const latencies = [];
    let httpErrors = 0;
    let totalScansSent = 0;
    const tTest0 = performance.now();

    // Phase A: Start Mat Rush (via rfidTagId, plus 20% duplicate bounce scans)
    const startBatches = [];
    for (let i = 0; i < allBibs.length; i += BATCH_SIZE) {
      const slice = allBibs.slice(i, i + BATCH_SIZE).map((r) => ({
        rfidTagId: r.tag,
        checkpointId: "start",
        checkpointName: "Start Gate Mat",
        km: 0,
        scanTime: "06:30:05",
        elapsedSeconds: 5
      }));
      // Inject 20% duplicate bounces in same batch
      const bounces = slice.slice(0, Math.floor(slice.length * 0.2)).map((s) => ({
        ...s,
        scanTime: "06:30:07",
        elapsedSeconds: 7
      }));
      startBatches.push({ scans: [...slice, ...bounces] });
    }
    const startRes = await runPool(startBatches, CONCURRENCY, (b) => postJson(baseUrl, "/tracking/batch", b));
    for (const r of startRes) {
      latencies.push(r.ms);
      if (r.status !== 200 || !r.data?.success) httpErrors++;
      totalScansSent += (r.data?.totalReceived || 0);
    }

    // Phase B: 5KM Split Mat + 200 Stray Unknown Tags
    const splitBatches = [];
    for (let i = 0; i < allBibs.length; i += BATCH_SIZE) {
      const slice = allBibs.slice(i, i + BATCH_SIZE).map((r, idx) => ({
        rfidTagId: r.tag,
        checkpointId: "cp-5km",
        checkpointName: "5 KM Split Mat",
        km: 5,
        scanTime: "06:55:10",
        elapsedSeconds: 1510 + (idx % 60),
        pace: "5:02/km",
        speedKmh: 11.9
      }));
      if (i === 0) {
        for (let u = 0; u < 200; u++) {
          slice.push({
            rfidTagId: `UNKNOWN-STRAY-TAG-${u % 20}`,
            checkpointId: "cp-5km",
            checkpointName: "5 KM Split Mat",
            km: 5,
            scanTime: "06:55:12",
            elapsedSeconds: 1512
          });
        }
      }
      splitBatches.push({ scans: slice });
    }
    const splitRes = await runPool(splitBatches, CONCURRENCY, (b) => postJson(baseUrl, "/tracking/batch", b));
    for (const r of splitRes) {
      latencies.push(r.ms);
      if (r.status !== 200 || !r.data?.success) httpErrors++;
      totalScansSent += (r.data?.totalReceived || 0);
    }

    // Phase C: Finish Mat Rush (true time 01:12:34) + separate late overwrite batch (01:45:00)
    const finishBatches = [];
    for (let i = 0; i < allBibs.length; i += BATCH_SIZE) {
      finishBatches.push({
        scans: allBibs.slice(i, i + BATCH_SIZE).map((r, idx) => ({
          rfidTagId: r.tag,
          checkpointId: "finish",
          checkpointName: "Finish Line Mat",
          km: 10,
          scanTime: "01:12:34",
          elapsedSeconds: 4354 + (idx % 120),
          pace: "4:58/km",
          speedKmh: 12.1
        }))
      });
    }
    const finishRes = await runPool(finishBatches, CONCURRENCY, (b) => postJson(baseUrl, "/tracking/batch", b));
    for (const r of finishRes) {
      latencies.push(r.ms);
      if (r.status !== 200 || !r.data?.success) httpErrors++;
      totalScansSent += (r.data?.totalReceived || 0);
    }

    await flushTimingQueue();

    // Late duplicate finish scan with worse time (should NOT overwrite official finish_time or insert duplicate)
    const lateBatches = [];
    for (let i = 0; i < Math.min(RUNNER_COUNT, 1000); i += BATCH_SIZE) {
      lateBatches.push({
        scans: allBibs.slice(i, i + BATCH_SIZE).map((r) => ({
          rfidTagId: r.tag,
          checkpointId: "finish",
          checkpointName: "Finish Line Mat",
          km: 10,
          scanTime: "01:45:00",
          elapsedSeconds: 6300
        })),
        flushNow: true
      });
    }
    const lateRes = await runPool(lateBatches, CONCURRENCY, (b) => postJson(baseUrl, "/tracking/batch", b));
    for (const r of lateRes) {
      latencies.push(r.ms);
      if (r.status !== 200 || !r.data?.success) httpErrors++;
      totalScansSent += (r.data?.totalReceived || 0);
    }

    await flushTimingQueue();
    const totalMs = performance.now() - tTest0;
    latencies.sort((a, b) => a - b);

    // Verify DB Accuracy
    const scanCountRes = await db.execute({
      sql: "SELECT COUNT(*) AS total, COUNT(DISTINCT CONCAT(bib_number, '::', checkpoint_id)) AS unique_cp FROM t_timing_scans WHERE bib_number LIKE ?",
      args: [`${PREFIX}-%`]
    });
    const partStatusRes = await db.execute({
      sql: `SELECT
              SUM(CASE WHEN status = 'FINISHED' THEN 1 ELSE 0 END) AS finished_cnt,
              SUM(CASE WHEN finish_time = '01:12:34' THEN 1 ELSE 0 END) AS exact_time_cnt,
              SUM(CASE WHEN finish_time = '01:45:00' THEN 1 ELSE 0 END) AS overwritten_cnt
            FROM t_participants
            WHERE id LIKE ?`,
      args: [`${PREFIX}-%`]
    });

    const totalPersisted = Number(scanCountRes.rows[0]?.total) || 0;
    const uniqueCheckpoints = Number(scanCountRes.rows[0]?.unique_cp) || 0;
    const finishedCount = Number(partStatusRes.rows[0]?.finished_cnt) || 0;
    const exactTimeCount = Number(partStatusRes.rows[0]?.exact_time_cnt) || 0;
    const overwrittenCount = Number(partStatusRes.rows[0]?.overwritten_cnt) || 0;
    const expectedPersisted = RUNNER_COUNT * 3;
    const scansPerSec = Math.round((totalScansSent / totalMs) * 1000);

    console.log(`[2/5] Total scans sent (incl. duplicates & stray): ${totalScansSent} in ${Math.round(totalMs)}ms (${scansPerSec} scans/sec)`);
    console.log(`[3/5] HTTP Latency: p50=${percentile(latencies, 50).toFixed(1)}ms | p95=${percentile(latencies, 95).toFixed(1)}ms | p99=${percentile(latencies, 99).toFixed(1)}ms | HTTP errors=${httpErrors}`);
    console.log(`[4/5] DB Accuracy: persisted=${totalPersisted}/${expectedPersisted}, unique_checkpoints=${uniqueCheckpoints}/${expectedPersisted}, finished=${finishedCount}/${RUNNER_COUNT}, exact_finish_time=${exactTimeCount}/${RUNNER_COUNT}, overwritten=${overwrittenCount}`);
    console.log(`[5/5] Queue stats after flush:`, getTimingQueueStats());

    if (
      httpErrors > 0 ||
      totalPersisted !== expectedPersisted ||
      uniqueCheckpoints !== expectedPersisted ||
      finishedCount !== RUNNER_COUNT ||
      exactTimeCount !== RUNNER_COUNT ||
      overwrittenCount !== 0
    ) {
      throw new Error("ACCURACY_CHECK_FAILED");
    }
    console.log("RESULT: PASS (100% accuracy, 0 duplicates, 0 finish overwrites, 0 lost scans)\n");
  } finally {
    await cleanupTestRunners().catch((e) => console.error("Cleanup warning:", e.message));
    server.close();
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("LOAD TEST FAILED:", err);
    process.exit(1);
  });
