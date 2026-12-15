#!/usr/bin/env node
/**
 * Rajasthan Police Marathon 2027 - RFID Race-Day Load Simulator
 *
 * Simulates high-throughput runner crossings with duplicate antenna bursts by generating
 * reads and submitting batches as fast as the configured workers and endpoint permit
 * against POST /api/tracking/batch to benchmark ingestion latency, deduplication, and
 * queue flush throughput.
 *
 * Usage:
 *   TIMING_API_KEY=... node scripts/rfid-load-simulator.mjs --url http://localhost:3030 --runners 2000 --batch-size 500 --concurrency 4
 */

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(`--${name}`);
  if (idx === -1) return fallback;
  const next = args[idx + 1];
  if (!next || next.startsWith("--")) {
    return "";
  }
  return next;
}

function parseIntArg(name, fallback, min, max = Infinity) {
  const raw = getArg(name, String(fallback));
  if (!/^\d+$/.test(String(raw).trim())) {
    console.error(`❌ Invalid --${name} value "${raw}": expected a positive integer.`);
    process.exit(1);
  }
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num < 1) {
    console.error(`❌ Invalid --${name} value "${raw}": expected a positive integer.`);
    process.exit(1);
  }
  return Math.min(max, Math.max(min, num));
}

const SERVER_URL = String(getArg("url", process.env.PORTAL_URL || "http://localhost:3030")).replace(/\/+$/, "");
const TIMING_API_KEY = String(getArg("key", process.env.TIMING_API_KEY || "")).trim();
const TOTAL_RUNNERS = parseIntArg("runners", 2000, 10);
const BURSTS_PER_RUNNER = parseIntArg("bursts", 3, 1);
const BATCH_SIZE = parseIntArg("batch-size", 500, 1, 2000);
const CONCURRENCY = parseIntArg("concurrency", 4, 1);
const CHECKPOINT_ID = String(getArg("checkpoint", "5km"));
const CHECKPOINT_NAME = String(getArg("checkpoint-name", "5 KM Checkpoint"));

if (!TIMING_API_KEY) {
  console.error("❌ TIMING_API_KEY env var or --key <key> is required.");
  process.exit(1);
}

const rawScans = [];
const nowStr = new Date().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour12: false });

for (let i = 1; i <= TOTAL_RUNNERS; i++) {
  const bibNumber = `RJ-21K-${String(1000 + i)}`;
  for (let b = 0; b < BURSTS_PER_RUNNER; b++) {
    rawScans.push({
      bibNumber,
      checkpointId: CHECKPOINT_ID,
      checkpointName: CHECKPOINT_NAME,
      km: 5.0,
      scanTime: nowStr,
      elapsedSeconds: 1200 + (i % 600),
      pace: "05:10",
      speedKmh: 11.6
    });
  }
}

const batches = [];
for (let i = 0; i < rawScans.length; i += BATCH_SIZE) {
  batches.push(rawScans.slice(i, i + BATCH_SIZE));
}

console.log(`🏃 Starting RFID Load Test: ${TOTAL_RUNNERS} runners × ${BURSTS_PER_RUNNER} reads = ${rawScans.length} raw scans in ${batches.length} batches (concurrency=${CONCURRENCY})`);

let nextBatchIdx = 0;
let totalQueued = 0;
let totalDeduped = 0;
let totalRejected = 0;
let totalErrors = 0;
const latenciesMs = [];

async function worker() {
  while (true) {
    const idx = nextBatchIdx++;
    if (idx >= batches.length) break;
    const scans = batches[idx];
    const t0 = performance.now();
    try {
      const res = await fetch(`${SERVER_URL}/api/tracking/batch`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Timing-Key": TIMING_API_KEY
        },
        body: JSON.stringify({ scans })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        totalErrors += 1;
      } else {
        totalQueued += Number(data.queued || 0);
        totalDeduped += Number(data.deduplicated || 0);
        totalRejected += Number(data.rejected || 0);
      }
    } catch (err) {
      totalErrors += 1;
      console.error(`Batch ${idx} error:`, err.message);
    } finally {
      latenciesMs.push(performance.now() - t0);
    }
  }
}

const startAll = performance.now();
await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
const elapsedSec = (performance.now() - startAll) / 1000;

latenciesMs.sort((a, b) => a - b);
const p50 = latenciesMs[Math.floor(latenciesMs.length * 0.5)] || 0;
const p95 = latenciesMs[Math.floor(latenciesMs.length * 0.95)] || 0;
const p99 = latenciesMs[Math.floor(latenciesMs.length * 0.99)] || 0;

console.log("\n📊 Load Test Summary:");
console.log(`   Total Raw Scans:   ${rawScans.length}`);
console.log(`   Elapsed Time:      ${elapsedSec.toFixed(2)}s`);
console.log(`   Throughput:        ${Math.round(rawScans.length / Math.max(0.001, elapsedSec))} scans/sec`);
console.log(`   Queued:            ${totalQueued}`);
console.log(`   Deduplicated:      ${totalDeduped}`);
console.log(`   Rejected:          ${totalRejected}`);
console.log(`   HTTP Errors:       ${totalErrors}`);
console.log(`   Batch Latency:     p50=${p50.toFixed(1)}ms | p95=${p95.toFixed(1)}ms | p99=${p99.toFixed(1)}ms`);

if (totalErrors > 0) {
  process.exitCode = 1;
}
