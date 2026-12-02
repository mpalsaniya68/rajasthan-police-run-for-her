/**
 * Isolated High-Concurrency Registration Load Tester (IP Simulation)
 * Zero production code dependencies — delete the `loadtest/` folder anytime before production.
 *
 * Usage:
 *   node loadtest/run-load-test.mjs --count 100 --concurrency 20 --url http://127.0.0.1:3030
 *   node loadtest/run-load-test.mjs --count 1000 --concurrency 50 --url http://127.0.0.1:3030
 *   node loadtest/run-load-test.mjs --count 10000 --concurrency 100 --url https://172.22.33.165 --insecure
 */

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(`--${name}`);
  if (idx !== -1 && args[idx + 1] && !args[idx + 1].startsWith("--")) {
    return args[idx + 1];
  }
  return fallback;
}
const hasFlag = (name) => args.includes(`--${name}`);

if (hasFlag("help") || hasFlag("h")) {
  console.log(`
Rajasthan Police Marathon - Load Tester (IP Simulation)
Options:
  --count <n>         Total registrations to send (default: 100)
  --concurrency <n>   Parallel workers (default: 20)
  --url <baseUrl>     Target base URL (default: http://127.0.0.1:3030)
  --tag <label>       Tag stored in 'institution' for safe cleanup (default: LOAD_TEST)
  --insecure          Allow self-signed HTTPS certs (e.g. https://172.22.33.165)
  --dry-run           Print sample payload & simulated IP without sending requests
`);
  process.exit(0);
}

if (hasFlag("insecure")) {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
}

const TOTAL_COUNT = Math.max(1, parseInt(getArg("count", "100"), 10) || 100);
const CONCURRENCY = Math.max(1, Math.min(TOTAL_COUNT, parseInt(getArg("concurrency", "20"), 10) || 20));
const BASE_URL = getArg("url", "http://127.0.0.1:3030").replace(/\/+$/, "");
const TAG = getArg("tag", "LOAD_TEST").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40) || "LOAD_TEST";
const ENDPOINT = `${BASE_URL}/api/register`;

const CATEGORIES = ["21k", "10k", "5k", "3k", "2k"];
const DISTRICTS = ["jaipur_comm", "jodhpur_comm", "udaipur", "kota", "ajmer", "bikaner"];
const GENDERS = ["female", "male"];
const BLOOD_GROUPS = ["A+", "B+", "O+", "AB+"];
const TSHIRTS = ["S", "M", "L", "XL"];

const runPrefix = Date.now().toString().slice(-4);

function buildSimulatedIp(index) {
  // Unique simulated public IPv4 per virtual user (103.x.y.z)
  const a = 103;
  const b = 20 + (Math.floor(index / 65025) % 200);
  const c = Math.floor(index / 255) % 255;
  const d = (index % 254) + 1;
  return `${a}.${b}.${c}.${d}`;
}

function buildPayload(index) {
  // Unique 10-digit Indian mobile starting with 6/7/8/9
  const firstDigit = ["6", "7", "8", "9"][index % 4];
  const suffix = String((Number(runPrefix) * 100000 + index) % 1000000000).padStart(9, "0");
  const mobile = `${firstDigit}${suffix}`;
  const emergencyMobile = `${firstDigit === "9" ? "8" : "9"}${suffix}`;

  return {
    fullName: `LoadTest Runner ${index + 1}`,
    gender: GENDERS[index % GENDERS.length],
    dob: `199${index % 10}-0${(index % 9) + 1}-1${index % 9}`,
    mobile,
    email: "",
    emergencyContact: emergencyMobile,
    emergencyRelation: "Guardian",
    bloodGroup: BLOOD_GROUPS[index % BLOOD_GROUPS.length],
    hasMedicalIssue: false,
    medicalCondition: "",
    medicalNotes: "",
    hasPreviousParticipation: false,
    previousParticipationDetails: "",
    categoryId: CATEGORIES[index % CATEGORIES.length],
    districtId: DISTRICTS[index % DISTRICTS.length],
    tshirtSize: TSHIRTS[index % TSHIRTS.length],
    institution: `${TAG}_${runPrefix}`,
    runnerType: "Citizen Runner",
    idType: "Aadhaar",
    idNumber: "NOT_REQUIRED",
    paymentMethod: "FREE_ENTRY",
    feeAmount: 0,
    botTrap: ""
  };
}

if (hasFlag("dry-run")) {
  console.log("Target Endpoint:", ENDPOINT);
  console.log("Sample Simulated IP:", buildSimulatedIp(0));
  console.log("Sample Payload:", JSON.stringify(buildPayload(0), null, 2));
  process.exit(0);
}

console.log(`\n🚀 Starting Load Test -> ${ENDPOINT}`);
console.log(`   Requests: ${TOTAL_COUNT} | Concurrency: ${CONCURRENCY} | Cleanup Tag: ${TAG}_${runPrefix}\n`);

let nextIdx = 0;
let completed = 0;
const statusCounts = new Map();
const latencies = [];
const sampleErrors = [];
const startAll = performance.now();

async function worker() {
  while (true) {
    const idx = nextIdx++;
    if (idx >= TOTAL_COUNT) return;

    const fakeIp = buildSimulatedIp(idx);
    const payload = buildPayload(idx);
    const t0 = performance.now();

    try {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": fakeIp,
          "X-Real-IP": fakeIp
        },
        body: JSON.stringify(payload)
      });
      const dt = performance.now() - t0;
      latencies.push(dt);
      statusCounts.set(res.status, (statusCounts.get(res.status) || 0) + 1);

      if (!res.ok && sampleErrors.length < 5) {
        const txt = await res.text().catch(() => "");
        sampleErrors.push({ index: idx, status: res.status, body: txt.slice(0, 180) });
      }
    } catch (err) {
      const dt = performance.now() - t0;
      latencies.push(dt);
      statusCounts.set("NETWORK_ERR", (statusCounts.get("NETWORK_ERR") || 0) + 1);
      if (sampleErrors.length < 5) {
        sampleErrors.push({ index: idx, status: "NETWORK_ERR", body: err.message });
      }
    }

    completed++;
    if (TOTAL_COUNT >= 100 && completed % Math.max(25, Math.floor(TOTAL_COUNT / 10)) === 0) {
      const pct = Math.round((completed / TOTAL_COUNT) * 100);
      process.stdout.write(`   Progress: ${completed}/${TOTAL_COUNT} (${pct}%)\r`);
    }
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

const totalMs = performance.now() - startAll;
latencies.sort((a, b) => a - b);
const avgMs = latencies.reduce((s, v) => s + v, 0) / (latencies.length || 1);
const p50 = latencies[Math.floor(latencies.length * 0.5)] || 0;
const p95 = latencies[Math.floor(latencies.length * 0.95)] || 0;
const maxMs = latencies[latencies.length - 1] || 0;
const rps = (TOTAL_COUNT / (totalMs / 1000)).toFixed(2);

console.log("\n\n================ LOAD TEST REPORT ================");
console.log(`Target URL       : ${ENDPOINT}`);
console.log(`Total Requests   : ${TOTAL_COUNT}`);
console.log(`Concurrency      : ${CONCURRENCY}`);
console.log(`Total Time       : ${(totalMs / 1000).toFixed(2)} sec`);
console.log(`Throughput       : ${rps} req/sec`);
console.log(`Latency (Avg/P50): ${avgMs.toFixed(1)} ms / ${p50.toFixed(1)} ms`);
console.log(`Latency (P95/Max): ${p95.toFixed(1)} ms / ${maxMs.toFixed(1)} ms`);
console.log("HTTP Statuses    :", Object.fromEntries(statusCounts.entries()));
if (sampleErrors.length > 0) {
  console.log("Sample Errors    :", JSON.stringify(sampleErrors, null, 2));
}
console.log(`Cleanup Command  : node loadtest/cleanup-load-test.mjs --tag ${TAG}`);
console.log("==================================================\n");
