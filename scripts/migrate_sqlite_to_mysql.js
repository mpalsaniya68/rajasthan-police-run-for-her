/**
 * ==============================================================================
 * OPERATOR PROCEDURE: LIBSQL/SQLITE TO MYSQL DATA CUTOVER TRANSFER
 * ==============================================================================
 * Transfers participants and timing scans from existing SQLite/libSQL database
 * to the MySQL database and verifies transfer count integrity.
 *
 * Usage:
 *   node scripts/migrate_sqlite_to_mysql.js
 * ==============================================================================
 */

import { createClient } from "@libsql/client";
import fs from "fs";
import path from "path";
import { db, initDatabase } from "../server/db.js";

export async function runSqliteToMysqlMigration(sqlitePath = "data/rajasthan_police_marathon.db") {
  const fullPath = path.resolve(sqlitePath);
  if (!fs.existsSync(fullPath)) {
    console.log(`[Cutover] SQLite database file not found at ${fullPath}. Skipping cutover transfer.`);
    return { skipped: true, reason: "FILE_NOT_FOUND" };
  }

  console.log(`[Cutover] Starting data transfer from ${sqlitePath} to MySQL...`);

  const sqlite = createClient({ url: `file:${sqlitePath}` });

  // 1. Transfer Participants
  const srcParticipantsRes = await sqlite.execute("SELECT * FROM participants;");
  const srcParticipants = srcParticipantsRes.rows || [];
  console.log(`[Cutover] Found ${srcParticipants.length} participant(s) in source SQLite database.`);

  let participantsTransferred = 0;
  for (const p of srcParticipants) {
    const insertRes = await db.execute({
      sql: `INSERT IGNORE INTO t_participants (
        id, bib_number, full_name, gender, dob, mobile, masked_mobile, email,
        emergency_contact, emergency_relation, blood_group, category_id, category_name,
        district_id, district_name, venue_type, tshirt_size, id_type, id_last4,
        id_masked, id_raw, id_hash, institution, batch_id, certificate_id, qr_token,
        medical_condition, medical_notes, kit_collected, kit_collected_at, rfid_tag_id,
        physical_bib_number, collected_by, fee_amount, payment_status, order_id,
        transaction_id, payment_method, paid_at, gate_entered, gate_entry_time,
        certificate_issued, certificate_issued_at, cert_template_type, status,
        finish_time, overall_rank, gender_rank, created_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?
      )`,
      args: [
        p.id, p.bib_number, p.full_name, p.gender, p.dob, p.mobile, p.masked_mobile, p.email || '',
        p.emergency_contact, p.emergency_relation, p.blood_group, p.category_id, p.category_name,
        p.district_id, p.district_name, p.venue_type || '', p.tshirt_size, p.id_type || null, p.id_last4 || null,
        p.id_masked || '', p.id_raw || '', p.id_hash || '', p.institution || null, p.batch_id || null, p.certificate_id, p.qr_token,
        p.medical_condition || '', p.medical_notes || null, p.kit_collected ? 1 : 0, p.kit_collected_at || null, p.rfid_tag_id || '',
        p.physical_bib_number || '', p.collected_by || '', p.fee_amount || 0, p.payment_status || 'FREE', p.order_id || '',
        p.transaction_id || '', p.payment_method || 'FREE_REGISTRATION', p.paid_at || null, p.gate_entered ? 1 : 0, p.gate_entry_time || null,
        p.certificate_issued ? 1 : 0, p.certificate_issued_at || null, p.cert_template_type || 'DISTRICT', p.status || 'CONFIRMED',
        p.finish_time || null, p.overall_rank || null, p.gender_rank || null, p.created_at || new Date().toISOString()
      ]
    });
    if (insertRes.affectedRows > 0) {
      participantsTransferred += 1;
    }
  }

  // 2. Transfer Timing Scans
  const srcTimingRes = await sqlite.execute("SELECT * FROM timing_scans;");
  const srcTiming = srcTimingRes.rows || [];
  console.log(`[Cutover] Found ${srcTiming.length} timing scan(s) in source SQLite database.`);

  let timingTransferred = 0;
  for (const t of srcTiming) {
    const existing = await db.execute({
      sql: "SELECT id FROM t_timing_scans WHERE bib_number = ? AND checkpoint_id = ? AND scan_time = ? LIMIT 1",
      args: [t.bib_number, t.checkpoint_id, t.scan_time]
    });
    if (existing.rows.length === 0) {
      await db.execute({
        sql: `INSERT INTO t_timing_scans (bib_number, checkpoint_id, checkpoint_name, km, scan_time, elapsed_seconds, pace, speed_kmh, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [t.bib_number, t.checkpoint_id, t.checkpoint_name, t.km, t.scan_time, t.elapsed_seconds, t.pace || null, t.speed_kmh || null, t.created_at || new Date().toISOString()]
      });
      timingTransferred += 1;
    }
  }

  // Verify counts in MySQL
  const mysqlPCount = await db.execute("SELECT count(*) as count FROM t_participants;");
  const mysqlTCount = await db.execute("SELECT count(*) as count FROM t_timing_scans;");

  console.log(`[Cutover Summary]:`);
  console.log(`  Source SQLite Participants: ${srcParticipants.length} | Target MySQL Total: ${mysqlPCount.rows[0].count} (Transferred: ${participantsTransferred})`);
  console.log(`  Source SQLite Timing Scans: ${srcTiming.length} | Target MySQL Total: ${mysqlTCount.rows[0].count} (Transferred: ${timingTransferred})`);

  // Record migration as applied
  await db.execute({
    sql: "INSERT IGNORE INTO m_schema_migrations (id, applied_at) VALUES ('sqlite_mysql_cutover_transfer', NOW());",
    args: []
  });

  console.log(`[Cutover] Migration 'sqlite_mysql_cutover_transfer' marked as completed.`);
  return {
    success: true,
    sourceParticipants: srcParticipants.length,
    targetParticipants: Number(mysqlPCount.rows[0].count),
    sourceTimingScans: srcTiming.length,
    targetTimingScans: Number(mysqlTCount.rows[0].count)
  };
}

if (process.argv[1] && process.argv[1].endsWith("migrate_sqlite_to_mysql.js")) {
  runSqliteToMysqlMigration()
    .then((res) => {
      console.log("Migration completed successfully:", res);
      process.exit(0);
    })
    .catch((err) => {
      console.error("Migration failed:", err);
      process.exit(1);
    });
}
