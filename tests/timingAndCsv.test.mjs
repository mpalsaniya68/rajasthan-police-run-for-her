import test from "node:test";
import assert from "node:assert/strict";
import { createAdminToken, verifyAdminToken } from "../server/security.js";
import { sanitizeDistrictParam, buildParticipantFilterWhere } from "../server/lib/participantFilters.js";
import {
  setRaceFlagOff,
  clearRaceFlagOff,
  getRaceFlagOffState,
  enqueueTimingScan
} from "../server/timingQueue.js";
import { pool } from "../server/db.js";

test("createAdminToken preserves empty districtId for DISTRICT accounts", () => {
  const token = createAdminToken({ username: "sp_null", role: "DISTRICT", districtId: "" });
  const decoded = verifyAdminToken(token);
  assert.ok(decoded);
  assert.equal(decoded.role, "DISTRICT");
  assert.equal(decoded.districtId, "");
});

test("sanitizeDistrictParam normalizes empty and all-like values", () => {
  assert.equal(sanitizeDistrictParam("all"), "");
  assert.equal(sanitizeDistrictParam("समस्त"), "");
  assert.equal(sanitizeDistrictParam("null"), "");
  assert.equal(sanitizeDistrictParam("  jaipur_comm  "), "jaipur_comm");
});

test("buildParticipantFilterWhere handles category and kit filters", () => {
  const { whereClause, args } = buildParticipantFilterWhere({ category: "21k", kit: "pending" });
  assert.match(whereClause, /category_id = \?/);
  assert.match(whereClause, /kit_collected = 0 OR kit_collected IS NULL/);
  assert.deepEqual(args, ["21k"]);
});

test("setRaceFlagOff preserves per-category clocks independently", () => {
  const t21 = Date.UTC(2027, 0, 24, 0, 30, 0); // 06:00:00 IST
  const t10 = Date.UTC(2027, 0, 24, 1, 0, 0);  // 06:30:00 IST
  setRaceFlagOff("21k", t21, "test_admin");
  setRaceFlagOff("10k", t10, "test_admin");
  const clocks = getRaceFlagOffState();
  assert.equal(clocks["21k"]?.gunStartAtMs, t21);
  assert.equal(clocks["10k"]?.gunStartAtMs, t10);
});

test("clearRaceFlagOff preserves explicit cleared state without inheriting all", () => {
  const tAll = Date.UTC(2027, 0, 24, 0, 30, 0);
  setRaceFlagOff("all", tAll, "test_admin");
  clearRaceFlagOff("21k");
  const clocks = getRaceFlagOffState();
  assert.equal(clocks.all?.gunStartAtMs, tAll);
  assert.equal(Object.prototype.hasOwnProperty.call(clocks, "21k"), true);
  assert.equal(clocks["21k"], null);
  assert.equal(Object.prototype.hasOwnProperty.call(clocks, "5k"), false);
});

test("enqueueTimingScan rejects invalid payloads cleanly", async () => {
  const invalidRes = await enqueueTimingScan({ bibNumber: "", checkpointId: "finish", scanTime: "06:45:00" });
  assert.equal(invalidRes.status, "invalid");
});

test.after(async () => {
  await pool.end();
});
