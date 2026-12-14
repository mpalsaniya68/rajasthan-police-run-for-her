import test from "node:test";
import assert from "node:assert/strict";
import {
  selectResponseEncoding,
  sanitizeCsvCell,
  createOtpVerificationToken,
  verifyOtpVerificationToken,
  createAdminToken,
  verifyAdminToken
} from "../server/security.js";
import { resolveMessagePlaceholders } from "../server/notifications.js";
import { buildParticipantFilterWhere, sanitizeDistrictParam } from "../server/lib/participantFilters.js";
import { splitDltBody, buildDltBroadcastSms } from "../server/lib/dltBroadcast.js";
import { enqueueFailedSms, processSmsOutbox, getSmsOutboxMemoryCount, stopSmsOutboxWorker } from "../server/smsOutbox.js";
import { pool } from "../server/db.js";

test("selectResponseEncoding handles q-values, 406, and ReDoS safely", () => {
  assert.equal(selectResponseEncoding("br, gzip;q=0.8"), "br");
  assert.equal(selectResponseEncoding("gzip;q=0.5, gzip;q="), "gzip");
  assert.equal(selectResponseEncoding("gzip;q=0."), null);
  assert.equal(selectResponseEncoding("gzip;q=1."), "gzip");
  assert.equal(selectResponseEncoding("identity;q=0"), false);
  assert.equal(selectResponseEncoding("gzip, identity;q=0", []), false);
  assert.equal(selectResponseEncoding("gzip, identity;q=0", ["br", "gzip"]), "gzip");
  assert.equal(selectResponseEncoding("gzip;q=" + " ".repeat(50000) + "0.5"), "gzip");
});

test("sanitizeCsvCell neutralizes spreadsheet formula injection", () => {
  assert.equal(sanitizeCsvCell("=CMD()"), `"'=CMD()"`);
  assert.equal(sanitizeCsvCell("+1234"), `"'+1234"`);
  assert.equal(sanitizeCsvCell("-1234"), `"'-1234"`);
  assert.equal(sanitizeCsvCell("@SUM(A1)"), `"'@SUM(A1)"`);
  assert.equal(sanitizeCsvCell("Normal Name"), `"Normal Name"`);
});

test("OTP verification token binds strictly to mobile number", () => {
  const token = createOtpVerificationToken("7023233248");
  assert.equal(verifyOtpVerificationToken(token, "7023233248"), true);
  assert.equal(verifyOtpVerificationToken(token, "9999999999"), false);
  assert.equal(verifyOtpVerificationToken("invalid.token", "7023233248"), false);
});

test("Admin token creates and verifies PHQ session", () => {
  const token = createAdminToken({ username: "phq_admin", role: "PHQ" });
  const decoded = verifyAdminToken(token);
  assert.ok(decoded);
  assert.equal(decoded.username, "phq_admin");
  assert.equal(decoded.role, "PHQ");
});

test("resolveMessagePlaceholders injects per-runner fields", () => {
  const out = resolveMessagePlaceholders("Hello {name}, {bib} - {category}", {
    full_name: "Madan",
    bib_number: "RP-RFH-123456",
    category_name: "21 KM Half Marathon"
  });
  assert.equal(out, "Hello Madan, RP-RFH-123456 - 21 KM Half Marathon");
});

test("buildParticipantFilterWhere builds normalized filters consistently", () => {
  assert.equal(sanitizeDistrictParam("all"), "");
  const res = buildParticipantFilterWhere({
    category: "21k",
    institution: "__SERVING_POLICE__",
    prevMarathon: "1",
    prevMarathonDetail: "Jaipur   Marathon",
    ageGroup: "51+"
  });
  assert.ok(res.whereClause.includes("category_id = ?"));
  assert.ok(res.whereClause.includes("LOWER(TRIM(COALESCE(institution, ''))) = 'rajasthan police'"));
  assert.ok(res.whereClause.includes("TIMESTAMPDIFF(YEAR, dob, '2027-01-24') >= 51"));
  assert.deepEqual(res.args, ["21k", "Jaipur Marathon"]);
});

test("DLT broadcast formatter retains 60 chars and keeps 2027 intact", () => {
  const shortSplit = splitDltBody("Join on 24 Jan 2027");
  assert.equal(shortSplit.part1, "Join on 24 Jan 2027");
  assert.equal(shortSplit.part2, "check portal for details");

  const full58 = "Thanks for joining Rajasthan Police Marathon. Inspire more";
  const balSplit = splitDltBody(full58);
  assert.ok(balSplit.part1.length <= 30 && balSplit.part2.length <= 30);
  assert.equal(`${balSplit.part1} ${balSplit.part2}`, full58);

  const sms = buildDltBroadcastSms("Madan Palsaniya", full58);
  assert.ok(sms.startsWith("Rajasthan Police Marathon 2027 Update: Dear Madan Palsaniya, "));
  assert.ok(sms.endsWith(". For assistance call 112/1090. - RAJ POLICE"));
});

test("SMS outbox skips OTPs and retries non-OTP messages on recovery", async () => {
  const otpRes = await enqueueFailedSms({ mobile: "7023233248", message: "OTP 123456", kind: "otp", error: "503" });
  assert.equal(otpRes.queued, false);

  const regRes = await enqueueFailedSms({ mobile: "7023233248", message: "Confirmed", kind: "registration", error: "503" });
  assert.equal(regRes.queued, true);
  assert.ok(getSmsOutboxMemoryCount() >= 1);

  const out = await processSmsOutbox(async () => ({ success: true }));
  assert.equal(out.sent, 0); // not due yet (30s backoff)

  // Bounded maxDurationMs prevents starting new dispatches when expired
  const boundedOut = await processSmsOutbox(async () => ({ success: true }), 10, { maxDurationMs: 0 });
  assert.equal(boundedOut.processed, 0);

  // stopSmsOutboxWorker resolves immediately when no retry is active
  await stopSmsOutboxWorker();
});

test.after(async () => {
  await pool.end();
});
