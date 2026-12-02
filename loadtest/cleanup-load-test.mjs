/**
 * Cleanup Script for Load Test Dummy Registrations
 * Deletes ONLY rows whose `institution` starts with the load-test tag (default: `LOAD_TEST`).
 *
 * Usage:
 *   node loadtest/cleanup-load-test.mjs
 *   node loadtest/cleanup-load-test.mjs --tag LOAD_TEST
 */

import { db } from "../server/db.js";

const args = process.argv.slice(2);
const idx = args.indexOf("--tag");
const tag = (idx !== -1 && args[idx + 1] ? args[idx + 1] : "LOAD_TEST").replace(/[^a-zA-Z0-9_-]/g, "_");

async function main() {
  const likePattern = `${tag}%`;
  const countRes = await db.execute({
    sql: "SELECT COUNT(*) AS cnt FROM participants WHERE institution LIKE ?",
    args: [likePattern]
  });
  const total = Number(countRes.rows[0]?.cnt || 0);

  if (total === 0) {
    console.log(`✅ No load-test records found matching institution LIKE '${likePattern}'.`);
    process.exit(0);
  }

  // Delete child rows first if foreign keys / audit logs exist
  await db.execute({
    sql: "DELETE FROM participants WHERE institution LIKE ?",
    args: [likePattern]
  });

  console.log(`🧹 Cleaned up ${total} load-test participant record(s) (institution LIKE '${likePattern}').`);
  process.exit(0);
}

main().catch((err) => {
  console.error("❌ Cleanup error:", err);
  process.exit(1);
});
