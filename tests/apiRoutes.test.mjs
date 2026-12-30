import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { handleApiRequest, runnerCache, cacheParticipant } from "../server/apiRouter.js";
import { db, pool } from "../server/db.js";
import { otpManager, hashOtpCode, createAdminToken } from "../server/security.js";

function createMockReq(method, url, body = null, headers = {}) {
  const payload = body !== null ? JSON.stringify(body) : "";
  const stream = Readable.from(payload ? [Buffer.from(payload, "utf8")] : []);
  stream.method = method;
  stream.url = url;
  stream.headers = {
    host: "localhost:3000",
    "content-type": "application/json",
    ...headers
  };
  stream.socket = { remoteAddress: "127.0.0.1" };
  return stream;
}

function createMockRes() {
  let statusCode = 200;
  let headers = {};
  const chunks = [];
  return {
    headersSent: false,
    writableEnded: false,
    writeHead(code, hdrs = {}) {
      statusCode = code;
      headers = { ...hdrs };
      this.headersSent = true;
    },
    end(chunk) {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), "utf8"));
      }
      this.writableEnded = true;
    },
    getStatus() {
      return statusCode;
    },
    getHeaders() {
      return headers;
    },
    getJson() {
      const raw = Buffer.concat(chunks).toString("utf8");
      return raw ? JSON.parse(raw) : null;
    }
  };
}

test("GET /api/captcha issues SVG challenge and token", async () => {
  const req = createMockReq("GET", "/api/captcha");
  const res = createMockRes();
  await handleApiRequest(req, res);

  assert.equal(res.getStatus(), 200);
  const data = res.getJson();
  assert.equal(data.success, true);
  assert.ok(typeof data.captchaToken === "string" && data.captchaToken.length > 10);
  assert.ok(typeof data.svgDataUri === "string" && data.svgDataUri.startsWith("data:image/svg+xml;base64,"));
});

test("POST /api/otp/send rejects invalid CAPTCHA with 400", async () => {
  const realDateNow = Date.now;
  Date.now = () => Date.parse("2027-01-20T00:00:00+05:30");
  try {
    const req = createMockReq("POST", "/api/otp/send", {
      mobile: "9829012345",
      captchaToken: "invalid-token",
      captchaText: "WRONG"
    });
    const res = createMockRes();
    await handleApiRequest(req, res);

    assert.equal(res.getStatus(), 400);
    const data = res.getJson();
    assert.equal(data.success, false);
    assert.equal(data.captchaError, true);
  } finally {
    Date.now = realDateNow;
  }
});

test("POST /api/otp/verify rejects missing fields and verifies valid OTP once", async () => {
  const missingReq = createMockReq("POST", "/api/otp/verify", { mobile: "", otp: "" });
  const missingRes = createMockRes();
  await handleApiRequest(missingReq, missingRes);
  assert.equal(missingRes.getStatus(), 400);

  const testMobile = "9829099988";
  otpManager.store.delete(testMobile);
  const issued = otpManager.sendOtp(testMobile);
  assert.equal(issued.success, true);

  try {
    await db.execute({
      sql: `INSERT INTO otp_codes (mobile, code, expires_at, attempts, sent_at)
            VALUES (?, ?, ?, 0, ?)
            ON DUPLICATE KEY UPDATE code = VALUES(code), expires_at = VALUES(expires_at), attempts = 0, sent_at = VALUES(sent_at);`,
      args: [testMobile, hashOtpCode(testMobile, issued.code), issued.exp, issued.generationId]
    });

    const verifyReq = createMockReq("POST", "/api/otp/verify", {
      mobile: testMobile,
      otp: issued.code
    });
    const verifyRes = createMockRes();
    await handleApiRequest(verifyReq, verifyRes);

    assert.equal(verifyRes.getStatus(), 200);
    const verifiedData = verifyRes.getJson();
    assert.equal(verifiedData.success, true);
    assert.ok(typeof verifiedData.verificationToken === "string" && verifiedData.verificationToken.length > 10);

    // Clear local state and assert replay fails via the database fallback
    otpManager.store.delete(testMobile);
    const reuseReq = createMockReq("POST", "/api/otp/verify", {
      mobile: testMobile,
      otp: issued.code
    });
    const reuseRes = createMockRes();
    await handleApiRequest(reuseReq, reuseRes);
    assert.equal(reuseRes.getStatus(), 400);
  } finally {
    otpManager.store.delete(testMobile);
    await db.execute({ sql: "DELETE FROM otp_codes WHERE mobile = ?", args: [testMobile] }).catch(() => {});
  }
});

test("POST /api/otp/verify succeeds using only the database record", async () => {
  const dbOnlyMobile = "9829099977";
  otpManager.store.delete(dbOnlyMobile);
  const issued = otpManager.sendOtp(dbOnlyMobile);
  assert.equal(issued.success, true);

  try {
    await db.execute({
      sql: `INSERT INTO otp_codes (mobile, code, expires_at, attempts, sent_at)
            VALUES (?, ?, ?, 0, ?)
            ON DUPLICATE KEY UPDATE code = VALUES(code), expires_at = VALUES(expires_at), attempts = 0, sent_at = VALUES(sent_at);`,
      args: [dbOnlyMobile, hashOtpCode(dbOnlyMobile, issued.code), issued.exp, issued.generationId]
    });

    // Remove local in-memory record so verification relies solely on otp_codes in DB
    otpManager.store.delete(dbOnlyMobile);

    const verifyReq = createMockReq("POST", "/api/otp/verify", {
      mobile: dbOnlyMobile,
      otp: issued.code
    });
    const verifyRes = createMockRes();
    await handleApiRequest(verifyReq, verifyRes);

    assert.equal(verifyRes.getStatus(), 200);
    const verifiedData = verifyRes.getJson();
    assert.equal(verifiedData.success, true);
    assert.ok(typeof verifiedData.verificationToken === "string" && verifiedData.verificationToken.length > 10);

    // Replaying after DB-only verification must fail
    const replayReq = createMockReq("POST", "/api/otp/verify", {
      mobile: dbOnlyMobile,
      otp: issued.code
    });
    const replayRes = createMockRes();
    await handleApiRequest(replayReq, replayRes);
    assert.equal(replayRes.getStatus(), 400);
  } finally {
    otpManager.store.delete(dbOnlyMobile);
    await db.execute({ sql: "DELETE FROM otp_codes WHERE mobile = ?", args: [dbOnlyMobile] }).catch(() => {});
  }
});

test("POST /api/pass/search validates query and returns masked cached runner", async () => {
  const emptyReq = createMockReq("POST", "/api/pass/search", { query: "" });
  const emptyRes = createMockRes();
  await handleApiRequest(emptyReq, emptyRes);
  assert.equal(emptyRes.getStatus(), 400);

  const testRunner = {
    id: "P-TEST-API-1",
    bib_number: "RJ-21K-9991",
    full_name: "Asha Sharma",
    mobile: "9829077711",
    masked_mobile: "XXXXXX7711",
    category_id: "21k",
    category_name: "21 KM Half Marathon",
    district_id: "jaipur_comm",
    district_name: "Jaipur",
    certificate_id: "RJ-POL-2027-9991",
    status: "CONFIRMED"
  };
  cacheParticipant(testRunner);

  try {
    const hitReq = createMockReq("POST", "/api/pass/search", { query: "RJ-21K-9991" });
    const hitRes = createMockRes();
    await handleApiRequest(hitReq, hitRes);

    assert.equal(hitRes.getStatus(), 200);
    const data = hitRes.getJson();
    assert.equal(data.success, true);
    assert.equal(data.found, true);
    assert.equal(data.runners[0].passId, "P-TEST-API-1");
    assert.equal(data.runners[0].maskedMobile, "XXXXXX7711");
  } finally {
    runnerCache.byId.delete("P-TEST-API-1");
    runnerCache.byBib.delete("RJ-21K-9991");
    runnerCache.byCert.delete("RJ-POL-2027-9991");
    runnerCache.byMobile.delete("9829077711");
  }
});

test("Protected volunteer and broadcast routes reject unauthenticated requests with 401", async () => {
  const volReq = createMockReq("GET", "/api/admin/volunteers");
  const volRes = createMockRes();
  await handleApiRequest(volReq, volRes);
  assert.equal(volRes.getStatus(), 401);

  const bcReq = createMockReq("POST", "/api/admin/broadcast", { title: "Test", message: "Hello" });
  const bcRes = createMockRes();
  await handleApiRequest(bcReq, bcRes);
  assert.equal(bcRes.getStatus(), 401);
});

test("Unknown routes return 404 and unsupported methods return 405", async () => {
  const notFoundReq = createMockReq("GET", "/api/nonexistent-endpoint");
  const notFoundRes = createMockRes();
  await handleApiRequest(notFoundReq, notFoundRes);
  assert.equal(notFoundRes.getStatus(), 404);

  const badMethodReq = createMockReq("TRACE", "/api/captcha");
  const badMethodRes = createMockRes();
  await handleApiRequest(badMethodReq, badMethodRes);
  assert.equal(badMethodRes.getStatus(), 405);
});

test("POST /api/admin/resend-otp rejects unsigned or tampered 2fa tokens", async () => {
  const forgedPayload = Buffer.from(JSON.stringify({
    user: { username: "phq_admin", role: "PHQ" },
    mobile: "9829000001",
    expiresAt: Date.now() + 60000
  }), "utf8").toString("base64url");
  const forgedToken = `2fa.${forgedPayload}.tampered_signature`;

  const req = createMockReq("POST", "/api/admin/resend-otp", { tempToken: forgedToken });
  const res = createMockRes();
  await handleApiRequest(req, res);
  assert.equal(res.getStatus(), 401);
});

test("Role-based access control enforces 403 on restricted admin/certificate/broadcast endpoints", async () => {
  const distToken = createAdminToken({ username: "sp_udaipur", role: "DISTRICT", districtId: "udaipur" });
  const volToken = createAdminToken({ username: "vol_1", role: "EXPO_VOLUNTEER", districtId: "jaipur_comm" });
  const phqToken = createAdminToken({ username: "phq_admin", role: "PHQ", districtId: "ALL" });

  // GET /admin/volunteers: 403 for DISTRICT and EXPO_VOLUNTEER, 200 for PHQ
  for (const tok of [distToken, volToken]) {
    const r = createMockReq("GET", "/api/admin/volunteers", null, { authorization: `Bearer ${tok}` });
    const res = createMockRes();
    await handleApiRequest(r, res);
    assert.equal(res.getStatus(), 403);
  }
  const phqVolReq = createMockReq("GET", "/api/admin/volunteers", null, { authorization: `Bearer ${phqToken}` });
  const phqVolRes = createMockRes();
  await handleApiRequest(phqVolReq, phqVolRes);
  assert.equal(phqVolRes.getStatus(), 200);

  // /admin/certificates/stats, /admin/certificates/batch-generate, /admin/broadcast-history: 403 for EXPO_VOLUNTEER
  for (const [method, url, body] of [
    ["GET", "/api/admin/certificates/stats", null],
    ["POST", "/api/admin/certificates/batch-generate", { districtId: "jaipur_comm" }],
    ["GET", "/api/admin/broadcast-history", null]
  ]) {
    const req = createMockReq(method, url, body, { authorization: `Bearer ${volToken}` });
    const res = createMockRes();
    await handleApiRequest(req, res);
    assert.equal(res.getStatus(), 403);
  }
});

test("POST /api/admin/broadcast rejects single audience with empty searchQuery", async () => {
  const phqToken = createAdminToken({ username: "phq_admin", role: "PHQ", districtId: "ALL" });
  const req = createMockReq("POST", "/api/admin/broadcast", {
    title: "Notice",
    message: "Test message",
    targetAudience: "single",
    searchQuery: "   "
  }, { authorization: `Bearer ${phqToken}` });
  const res = createMockRes();
  await handleApiRequest(req, res);
  assert.equal(res.getStatus(), 400);

  const badChannelReq = createMockReq("POST", "/api/admin/broadcast", {
    title: "Notice",
    message: "Test message",
    channel: "EMAIL"
  }, { authorization: `Bearer ${phqToken}` });
  const badChannelRes = createMockRes();
  await handleApiRequest(badChannelReq, badChannelRes);
  assert.equal(badChannelRes.getStatus(), 400);

  const badAudienceReq = createMockReq("POST", "/api/admin/broadcast", {
    title: "Notice",
    message: "Test message",
    channel: "SMS",
    targetAudience: "vip_only"
  }, { authorization: `Bearer ${phqToken}` });
  const badAudienceRes = createMockRes();
  await handleApiRequest(badAudienceReq, badAudienceRes);
  assert.equal(badAudienceRes.getStatus(), 400);
});

test("POST /api/admin/race-clock validates categoryId and gunStartAtMs", async () => {
  const phqToken = createAdminToken({ username: "phq_admin", role: "PHQ", districtId: "ALL" });

  const badCatReq = createMockReq("POST", "/api/admin/race-clock", {
    categoryId: "99k"
  }, { authorization: `Bearer ${phqToken}` });
  const badCatRes = createMockRes();
  await handleApiRequest(badCatReq, badCatRes);
  assert.equal(badCatRes.getStatus(), 400);

  const badTimeReq = createMockReq("POST", "/api/admin/race-clock", {
    categoryId: "21k",
    gunStartAtMs: -100
  }, { authorization: `Bearer ${phqToken}` });
  const badTimeRes = createMockRes();
  await handleApiRequest(badTimeReq, badTimeRes);
  assert.equal(badTimeRes.getStatus(), 400);
});

test("POST /api/pass/search skips partial cache entries and incomplete mobile collections", async () => {
  const partialRunner = {
    id: "P-PARTIAL-99",
    bib_number: "RJ-21K-9900",
    certificate_id: "RJ-POL-2027-9900",
    full_name: "Partial Runner",
    mobile: "9829088800",
    masked_mobile: "XXXXXX8800"
  };
  cacheParticipant(partialRunner, { isComplete: false });
  runnerCache.completeMobiles.delete("9829088800");

  try {
    // Partial byBib should not be returned as a cache hit
    const bibReq = createMockReq("POST", "/api/pass/search", { query: "RJ-21K-9900" });
    const bibRes = createMockRes();
    await handleApiRequest(bibReq, bibRes);
    assert.equal(bibRes.getStatus(), 404);

    // Complete record without completeMobiles should not short-circuit mobile search
    cacheParticipant({ ...partialRunner, category_name: "21 KM Half Marathon", district_name: "Jaipur" }, { isComplete: true });
    const mobReq = createMockReq("POST", "/api/pass/search", { query: "9829088800" });
    const mobRes = createMockRes();
    await handleApiRequest(mobReq, mobRes);
    assert.equal(mobRes.getStatus(), 404);
  } finally {
    runnerCache.byId.delete("P-PARTIAL-99");
    runnerCache.byBib.delete("RJ-21K-9900");
    runnerCache.byCert.delete("RJ-POL-2027-9900");
    runnerCache.byMobile.delete("9829088800");
    runnerCache.completeMobiles.delete("9829088800");
  }
});

test("POST /api/pass/verify-otp does not consume OTP when hydration returns empty", async () => {
  const testMobile = "9829088811";
  const projRunner = {
    id: "P-MISSING-IN-DB-99",
    bib_number: "RJ-21K-9911",
    full_name: "Projection Runner",
    mobile: testMobile,
    masked_mobile: "XXXXXX8811",
    category_name: "21 KM Half Marathon",
    district_name: "Jaipur"
  };
  cacheParticipant(projRunner, { isComplete: true }); // Missing physical_bib_number, medical_condition, medical_notes
  otpManager.store.delete(testMobile);
  const issued = otpManager.sendOtp(testMobile);
  assert.equal(issued.success, true);

  try {
    await db.execute({
      sql: `INSERT INTO otp_codes (mobile, code, expires_at, attempts, sent_at)
            VALUES (?, ?, ?, 0, ?)
            ON DUPLICATE KEY UPDATE code = VALUES(code), expires_at = VALUES(expires_at), attempts = 0, sent_at = VALUES(sent_at);`,
      args: [testMobile, hashOtpCode(testMobile, issued.code), issued.exp, issued.generationId]
    });

    const req = createMockReq("POST", "/api/pass/verify-otp", {
      passId: "P-MISSING-IN-DB-99",
      otp: issued.code
    });
    const res = createMockRes();
    await handleApiRequest(req, res);
    assert.equal(res.getStatus(), 404);

    // Verify OTP was NOT consumed in DB
    const checkOtp = await db.execute({
      sql: "SELECT sent_at FROM otp_codes WHERE mobile = ? LIMIT 1",
      args: [testMobile]
    });
    assert.equal(checkOtp.rows.length, 1);
  } finally {
    runnerCache.byId.delete("P-MISSING-IN-DB-99");
    runnerCache.byBib.delete("RJ-21K-9911");
    runnerCache.byMobile.delete(testMobile);
    otpManager.store.delete(testMobile);
    await db.execute({ sql: "DELETE FROM otp_codes WHERE mobile = ?", args: [testMobile] }).catch(() => {});
  }
});

test("GET /api/tracker rejects wildcard name enumeration", async () => {
  const req = createMockReq("GET", "/api/tracker?q=a");
  const res = createMockRes();
  await handleApiRequest(req, res);
  assert.equal(res.getStatus(), 404);
});

test.after(async () => {
  await pool.end();
});
