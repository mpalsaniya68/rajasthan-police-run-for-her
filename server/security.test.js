import test from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPasswordAsync } from "./security.js";

test("verifyPasswordAsync validates passwords using the stored PBKDF2 hash", async () => {
  const password = "StrongPassword!42";
  const storedHash = hashPassword(password);

  assert.equal(await verifyPasswordAsync(password, storedHash), true);
  assert.equal(await verifyPasswordAsync("WrongPassword!42", storedHash), false);
});
