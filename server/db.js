/**
 * ==============================================================================
 * RAJASTHAN POLICE MARATHON 2027 - ENTERPRISE MYSQL DATABASE ADAPTER
 * ==============================================================================
 * Engine: MySQL / MariaDB (via mysql2/promise)
 * Connection: High-Throughput Connection Pool (InnoDB, utf8mb4)
 * Architecture: Master (m_) and Transaction (t_) tables with seamless view aliases
 * ==============================================================================
 */

import mysql from "mysql2/promise";
import fs from "fs";
import path from "path";
import { hashPassword } from "./security.js";

// Auto-load .env or .env.local file if present
try {
  if (process.env.NODE_ENV !== "test") {
    if (typeof process.loadEnvFile === "function") {
      if (fs.existsSync(".env")) {
        process.loadEnvFile(".env");
      } else if (fs.existsSync(".env.local")) {
        process.loadEnvFile(".env.local");
      }
    } else {
      const envPath = fs.existsSync(".env") ? ".env" : (fs.existsSync(".env.local") ? ".env.local" : null);
      if (envPath) {
        const lines = fs.readFileSync(envPath, "utf8").split("\n");
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith("#")) continue;
          const eqIdx = trimmed.indexOf("=");
          if (eqIdx > 0) {
            const key = trimmed.slice(0, eqIdx).trim();
            const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, "");
            if (!process.env[key]) process.env[key] = val;
          }
        }
      }
    }
  }
} catch {
  // Ignore env loading errors
}

// -------------------------------------------------------------
// MySQL Database Configuration Resolver
// -------------------------------------------------------------
function resolveMysqlConfig() {
  const rawDbUrl = (process.env.DATABASE_URL || process.env.MYSQL_URL || "").trim();

  let host = process.env.MYSQL_HOST || process.env.DB_HOST || "localhost";
  let port = Number(process.env.MYSQL_PORT || process.env.DB_PORT) || 3306;
  let user = process.env.MYSQL_USER || process.env.DB_USER || "root";
  let password = process.env.MYSQL_PASSWORD || process.env.DB_PASSWORD || "";
  let database = process.env.MYSQL_DATABASE || process.env.DB_NAME || "rajasthan_police_marathon";

  if (rawDbUrl && (rawDbUrl.startsWith("mysql://") || rawDbUrl.startsWith("mariadb://"))) {
    try {
      const parsed = new URL(rawDbUrl);
      host = parsed.hostname || host;
      port = Number(parsed.port) || port;
      user = decodeURIComponent(parsed.username || user);
      password = decodeURIComponent(parsed.password || password);
      if (parsed.pathname && parsed.pathname.length > 1) {
        database = decodeURIComponent(parsed.pathname.slice(1));
      }
    } catch (e) {
      console.warn("[DB] Could not parse DATABASE_URL as URL, falling back to individual env variables.");
    }
  }

  return { host, port, user, password, database };
}

const mysqlConfig = resolveMysqlConfig();

// Create connection pool for MySQL / MariaDB
export const pool = mysql.createPool({
  host: mysqlConfig.host,
  port: mysqlConfig.port,
  user: mysqlConfig.user,
  password: mysqlConfig.password,
  database: mysqlConfig.database,
  waitForConnections: true,
  connectionLimit: 25,
  maxIdle: 10,
  idleTimeout: 60000,
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0,
  dateStrings: true, // Returns DATETIME & DATE as ISO formatted strings
  charset: "utf8mb4"
});

export const isProductionMysql = true;
export const isProductionTurso = true; // Compatibility alias

const safeHost = `${mysqlConfig.user}@${mysqlConfig.host}:${mysqlConfig.port}/${mysqlConfig.database}`;
console.log(`[DB] Engine: MySQL / MariaDB (InnoDB utf8mb4) | Connected to: ${safeHost}`);

/**
 * Universal db wrapper: Provides compatible `execute` and `batch` methods
 * so existing application code works seamlessly without breaking changes.
 */
export const db = {
  pool,

  async execute(queryOrObj, maybeArgs = []) {
    let sql = typeof queryOrObj === "string" ? queryOrObj : queryOrObj.sql;
    let args = (typeof queryOrObj === "object" && Array.isArray(queryOrObj.args))
      ? queryOrObj.args
      : (Array.isArray(maybeArgs) ? maybeArgs : []);

    // Translate SQLite dialect quirks to standard MySQL syntax
    sql = sql
      .replace(/INSERT\s+OR\s+REPLACE\s+INTO/gi, "REPLACE INTO")
      .replace(/INSERT\s+OR\s+IGNORE\s+INTO/gi, "INSERT IGNORE INTO");

    try {
      const [result] = await pool.query(sql, args);

      if (Array.isArray(result)) {
        return {
          rows: result,
          affectedRows: result.length,
          insertId: null
        };
      }

      return {
        rows: [],
        affectedRows: result?.affectedRows ?? 0,
        insertId: result?.insertId ?? null
      };
    } catch (err) {
      // If error is database not found, attempt auto-creation
      if (err.code === "ER_BAD_DB_ERROR") {
        await ensureDatabaseCreated();
        const [retryResult] = await pool.query(sql, args);
        if (Array.isArray(retryResult)) {
          return { rows: retryResult, affectedRows: retryResult.length, insertId: null };
        }
        return { rows: [], affectedRows: retryResult?.affectedRows ?? 0, insertId: retryResult?.insertId ?? null };
      }
      throw err;
    }
  },

  async query(sql, args = []) {
    return this.execute(sql, args);
  },

  async batch(statements) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      for (const stmt of statements) {
        let sql = typeof stmt === "string" ? stmt : stmt.sql;
        let args = typeof stmt === "object" && Array.isArray(stmt.args) ? stmt.args : [];

        sql = sql
          .replace(/INSERT\s+OR\s+REPLACE\s+INTO/gi, "REPLACE INTO")
          .replace(/INSERT\s+OR\s+IGNORE\s+INTO/gi, "INSERT IGNORE INTO");

        await conn.query(sql, args);
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }
};

/**
 * Auto-create MySQL database if it does not already exist
 */
async function ensureDatabaseCreated() {
  try {
    const rootConn = await mysql.createConnection({
      host: mysqlConfig.host,
      port: mysqlConfig.port,
      user: mysqlConfig.user,
      password: mysqlConfig.password
    });
    await rootConn.query(
      `CREATE DATABASE IF NOT EXISTS \`${mysqlConfig.database}\` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`
    );
    await rootConn.end();
    console.log(`[DB] Database '${mysqlConfig.database}' ensured in MySQL.`);
  } catch (err) {
    console.warn(`[DB] Note on database creation check: ${err.message}`);
  }
}

let isDbInitialized = false;

/**
 * Migration: Auto-normalize legacy district-scoped bib numbers
 * (e.g., RJ-CHT-05K-1002 -> RJ-05K-1002) atomically with collision preflight,
 * set venue_type to 'jaipur', and update associated timing scans.
 */
export async function runBibNormalizationMigration() {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS m_schema_migrations (
      id VARCHAR(100) NOT NULL,
      applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  const check = await db.execute({
    sql: "SELECT count(*) as count FROM m_schema_migrations WHERE id = 'bib_normalization_jaipur';",
    args: []
  });

  if (Number(check.rows[0]?.count) > 0) {
    return; // Migration already recorded and completed
  }

  // Preflight legacy bib rows
  const legacyBibsRes = await db.execute("SELECT id, bib_number, category_id FROM t_participants WHERE bib_number LIKE 'RJ-%-%-%';");
  if (legacyBibsRes.rows.length === 0) {
    await db.execute({
      sql: "INSERT IGNORE INTO m_schema_migrations (id, applied_at) VALUES ('bib_normalization_jaipur', NOW());",
      args: []
    });
    return;
  }

  // Fetch all existing bib numbers to avoid collisions
  const allBibsRes = await db.execute("SELECT id, bib_number FROM t_participants;");
  const takenBibs = new Set(allBibsRes.rows.map(r => String(r.bib_number).toUpperCase()));

  const batchStatements = [];

  for (const row of legacyBibsRes.rows) {
    const rawBib = String(row.bib_number);
    const cleanBib = rawBib.replace(/^RJ-[A-Z]{3,4}-/i, 'RJ-');

    takenBibs.delete(rawBib.toUpperCase());

    let resolvedBib = cleanBib;
    if (takenBibs.has(resolvedBib.toUpperCase())) {
      const match = cleanBib.match(/^RJ-([0-9]{2}K)-([0-9]{4})$/i);
      const catCode = match ? match[1].toUpperCase() : (row.category_id ? String(row.category_id).toUpperCase() : "GEN");
      let num = match ? parseInt(match[2], 10) : 1000;
      do {
        num += 1;
        resolvedBib = `RJ-${catCode}-${String(num).padStart(4, "0")}`;
      } while (takenBibs.has(resolvedBib.toUpperCase()));
    }

    takenBibs.add(resolvedBib.toUpperCase());

    batchStatements.push({
      sql: "UPDATE t_participants SET bib_number = ?, district_id = 'jaipur_comm', district_name = 'Jaipur', venue_type = 'jaipur' WHERE id = ?;",
      args: [resolvedBib, row.id]
    });

    batchStatements.push({
      sql: "UPDATE t_timing_scans SET bib_number = ? WHERE bib_number = ?;",
      args: [resolvedBib, rawBib]
    });
  }

  batchStatements.push({
    sql: "INSERT IGNORE INTO m_schema_migrations (id, applied_at) VALUES ('bib_normalization_jaipur', NOW());",
    args: []
  });

  try {
    await db.batch(batchStatements);
    console.log(`[DB Migration] Atomically normalized ${legacyBibsRes.rows.length} legacy participant bib(s) and timing scans.`);
  } catch (err) {
    console.error("[DB Migration Error] Atomic bib normalization batch failed:", err);
    throw err;
  }
}

/**
 * Initialize Database Schema with Indexes for high concurrency in MySQL
 */
export async function initDatabase(force = false) {
  if (isDbInitialized && !force) return;

  try {
    await ensureDatabaseCreated();

    // 1. Migrations Master Table
    await db.execute(`
      CREATE TABLE IF NOT EXISTS m_schema_migrations (
        id VARCHAR(100) NOT NULL,
        applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 2. Admin Users Master Table
    await db.execute(`
      CREATE TABLE IF NOT EXISTS m_admin_users (
        id VARCHAR(64) NOT NULL,
        username VARCHAR(50) NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        role VARCHAR(50) NOT NULL,
        full_name VARCHAR(120) NOT NULL,
        mobile VARCHAR(15) DEFAULT '',
        designation VARCHAR(100) DEFAULT '',
        counter_id VARCHAR(50) DEFAULT '',
        counter_name VARCHAR(100) DEFAULT '',
        district_id VARCHAR(50) DEFAULT 'jaipur_comm',
        district_name VARCHAR(100) DEFAULT 'जयपुर पुलिस आयुक्तालय',
        plain_passcode VARCHAR(50) DEFAULT '',
        status VARCHAR(20) DEFAULT 'ACTIVE',
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uk_m_admin_username (username),
        KEY idx_m_admin_role (role),
        KEY idx_m_admin_mobile (mobile)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. Category Sequences Master Table
    await db.execute(`
      CREATE TABLE IF NOT EXISTS m_category_sequences (
        category_id VARCHAR(20) NOT NULL,
        last_seq INT UNSIGNED NOT NULL DEFAULT 1000,
        PRIMARY KEY (category_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 4. Race Categories Reference
    await db.execute(`
      CREATE TABLE IF NOT EXISTS m_race_categories (
        category_id VARCHAR(20) NOT NULL,
        category_name_en VARCHAR(100) NOT NULL,
        category_name_hi VARCHAR(100) NOT NULL,
        distance_km DECIMAL(5,2) NOT NULL,
        fee_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
        status VARCHAR(20) DEFAULT 'ACTIVE',
        PRIMARY KEY (category_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 5. Districts Reference
    await db.execute(`
      CREATE TABLE IF NOT EXISTS m_districts (
        district_id VARCHAR(50) NOT NULL,
        district_name_en VARCHAR(100) NOT NULL,
        district_name_hi VARCHAR(100) NOT NULL,
        venue_type VARCHAR(30) DEFAULT 'district',
        status VARCHAR(20) DEFAULT 'ACTIVE',
        PRIMARY KEY (district_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 6. Participants Transaction Table
    await db.execute(`
      CREATE TABLE IF NOT EXISTS t_participants (
        id VARCHAR(64) NOT NULL,
        bib_number VARCHAR(30) NOT NULL,
        full_name VARCHAR(120) NOT NULL,
        gender VARCHAR(20) NOT NULL,
        dob DATE NOT NULL,
        mobile VARCHAR(15) NOT NULL,
        masked_mobile VARCHAR(20) NOT NULL,
        email VARCHAR(150) DEFAULT '',
        emergency_contact VARCHAR(15) NOT NULL,
        emergency_relation VARCHAR(50) NOT NULL,
        blood_group VARCHAR(10) NOT NULL,
        category_id VARCHAR(20) NOT NULL,
        category_name VARCHAR(100) NOT NULL,
        district_id VARCHAR(50) NOT NULL,
        district_name VARCHAR(100) NOT NULL,
        venue_type VARCHAR(30) DEFAULT '',
        tshirt_size VARCHAR(10) NOT NULL,
        id_type VARCHAR(30) DEFAULT NULL,
        id_last4 VARCHAR(10) DEFAULT NULL,
        id_masked VARCHAR(50) DEFAULT '',
        id_raw VARCHAR(100) DEFAULT '',
        id_hash VARCHAR(128) DEFAULT '',
        institution VARCHAR(150) DEFAULT NULL,
        batch_id VARCHAR(50) DEFAULT NULL,
        certificate_id VARCHAR(50) NOT NULL,
        qr_token VARCHAR(120) NOT NULL,
        medical_condition VARCHAR(50) DEFAULT '',
        medical_notes TEXT DEFAULT NULL,
        kit_collected TINYINT(1) DEFAULT 0,
        kit_collected_at DATETIME DEFAULT NULL,
        rfid_tag_id VARCHAR(50) DEFAULT '',
        physical_bib_number VARCHAR(30) DEFAULT '',
        collected_by VARCHAR(100) DEFAULT '',
        fee_amount DECIMAL(10, 2) DEFAULT 0.00,
        payment_status VARCHAR(30) DEFAULT 'FREE',
        order_id VARCHAR(64) DEFAULT '',
        transaction_id VARCHAR(100) DEFAULT '',
        payment_method VARCHAR(50) DEFAULT 'FREE_REGISTRATION',
        paid_at DATETIME DEFAULT NULL,
        gate_entered TINYINT(1) DEFAULT 0,
        gate_entry_time DATETIME DEFAULT NULL,
        certificate_issued TINYINT(1) DEFAULT 0,
        certificate_issued_at DATETIME DEFAULT NULL,
        cert_template_type VARCHAR(30) DEFAULT 'DISTRICT',
        status VARCHAR(30) DEFAULT 'CONFIRMED',
        finish_time VARCHAR(30) DEFAULT NULL,
        overall_rank INT UNSIGNED DEFAULT NULL,
        gender_rank INT UNSIGNED DEFAULT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uk_t_participants_bib (bib_number),
        UNIQUE KEY uk_t_participants_cert (certificate_id),
        KEY idx_t_participants_mobile (mobile),
        KEY idx_t_participants_physical_bib (physical_bib_number),
        KEY idx_t_participants_qr (qr_token),
        KEY idx_t_participants_category (category_id),
        KEY idx_t_participants_district (district_id),
        KEY idx_t_participants_kit (kit_collected),
        KEY idx_t_participants_status (status)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 7. Timing Scans Transaction Table
    await db.execute(`
      CREATE TABLE IF NOT EXISTS t_timing_scans (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        bib_number VARCHAR(30) NOT NULL,
        checkpoint_id VARCHAR(50) NOT NULL,
        checkpoint_name VARCHAR(100) NOT NULL,
        km DECIMAL(5, 2) NOT NULL,
        scan_time VARCHAR(35) NOT NULL,
        elapsed_seconds INT UNSIGNED NOT NULL,
        pace VARCHAR(20) DEFAULT NULL,
        speed_kmh DECIMAL(5, 2) DEFAULT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_t_timing_bib (bib_number),
        KEY idx_t_timing_checkpoint (checkpoint_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 8. OTP Codes Table
    await db.execute(`
      CREATE TABLE IF NOT EXISTS t_otp_codes (
        mobile VARCHAR(64) NOT NULL,
        code VARCHAR(10) NOT NULL,
        expires_at VARCHAR(64) NOT NULL,
        attempts INT UNSIGNED DEFAULT 0,
        sent_at VARCHAR(64) NOT NULL,
        PRIMARY KEY (mobile)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 9. Audit Logs Table
    await db.execute(`
      CREATE TABLE IF NOT EXISTS t_audit_logs (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        actor VARCHAR(100) NOT NULL,
        action VARCHAR(100) NOT NULL,
        details TEXT DEFAULT NULL,
        ip VARCHAR(45) DEFAULT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_t_audit_action (action),
        KEY idx_t_audit_actor (actor),
        KEY idx_t_audit_created (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 10. Create Standard View Aliases (Direct backwards compatibility for all queries)
    await db.execute(`CREATE OR REPLACE VIEW participants AS SELECT * FROM t_participants;`);
    await db.execute(`CREATE OR REPLACE VIEW admin_users AS SELECT * FROM m_admin_users;`);
    await db.execute(`CREATE OR REPLACE VIEW timing_scans AS SELECT * FROM t_timing_scans;`);
    await db.execute(`CREATE OR REPLACE VIEW category_sequences AS SELECT * FROM m_category_sequences;`);
    await db.execute(`CREATE OR REPLACE VIEW otp_codes AS SELECT * FROM t_otp_codes;`);
    await db.execute(`CREATE OR REPLACE VIEW audit_logs AS SELECT * FROM t_audit_logs;`);
    await db.execute(`CREATE OR REPLACE VIEW schema_migrations AS SELECT * FROM m_schema_migrations;`);
    await db.execute(`CREATE OR REPLACE VIEW race_categories AS SELECT * FROM m_race_categories;`);
    await db.execute(`CREATE OR REPLACE VIEW districts AS SELECT * FROM m_districts;`);

    // Seed category sequences if missing
    const categories = ['21k', '10k', '5k', '2k'];
    for (const catId of categories) {
      const seqCheck = await db.execute({
        sql: "SELECT last_seq FROM m_category_sequences WHERE category_id = ?",
        args: [catId]
      });
      if (seqCheck.rows.length === 0) {
        const pCountRes = await db.execute({
          sql: "SELECT count(*) as count FROM t_participants WHERE category_id = ?",
          args: [catId]
        });
        const startSeq = (Number(pCountRes.rows[0]?.count) || 0) + 1000;
        await db.execute({
          sql: "INSERT IGNORE INTO m_category_sequences (category_id, last_seq) VALUES (?, ?)",
          args: [catId, startSeq]
        });
      }
    }

    // Seed master race categories if missing
    await db.execute(`
      INSERT IGNORE INTO m_race_categories (category_id, category_name_en, category_name_hi, distance_km, fee_amount, status) VALUES
      ('21k', 'Half Marathon (21.097 KM)', 'हाफ मैराथन (21 किमी)', 21.10, 0.00, 'ACTIVE'),
      ('10k', 'Police Run (10 KM)', 'पुलिस रन (10 किमी)', 10.00, 0.00, 'ACTIVE'),
      ('5k',  'Citizens Run / Open (5 KM)', 'सिटीजंस रन / ओपन (5 किमी)', 5.00, 0.00, 'ACTIVE'),
      ('2k',  'Children & Senior Citizens Run (2 KM)', 'बाल एवं वरिष्ठ नागरिक रन (2 किमी)', 2.00, 0.00, 'ACTIVE');
    `);

    // Bootstrap Super Admin Account from .env credentials if none exists
    const bootstrapUsername = process.env.ADMIN_BOOTSTRAP_USERNAME?.trim() || (process.env.NODE_ENV !== 'test' ? 'phq_admin' : '');
    const bootstrapPassword = process.env.ADMIN_BOOTSTRAP_PASSWORD || (process.env.NODE_ENV !== 'test' ? 'RajPol@PHQ#2027' : '');
    const defaultAdminMobile = process.env.ADMIN_BOOTSTRAP_MOBILE?.trim() || '7023233248';

    const adminCheck = await db.execute("SELECT count(*) as count FROM m_admin_users;");
    if (Number(adminCheck.rows[0]?.count) === 0 && bootstrapUsername && bootstrapPassword) {
      await db.execute({
        sql: `INSERT INTO m_admin_users (id, username, password_hash, role, full_name, mobile, district_id, district_name, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
        args: [
          `admin-${Date.now().toString(36)}`,
          bootstrapUsername,
          hashPassword(bootstrapPassword),
          'SUPER_ADMIN',
          'Police State Nodal Officer',
          defaultAdminMobile,
          'ALL',
          'समस्त राजस्थान (PHQ)'
        ]
      });
      console.log("[DB] Provisioned initial admin account from configured bootstrap credentials in MySQL.");
    }

    // Ensure core expo volunteer account (ROHAN) exists
    const rohanCheck = await db.execute({
      sql: "SELECT count(*) as count FROM m_admin_users WHERE username = 'vol_rohan_3248' OR mobile = '7023233248';",
      args: []
    });
    if (Number(rohanCheck.rows[0]?.count) === 0) {
      await db.execute({
        sql: `INSERT INTO m_admin_users (id, username, password_hash, role, full_name, mobile, district_id, district_name, counter_id, counter_name, designation, status, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
        args: [
          'vol-mwesytzg-1025',
          'vol_rohan_3248',
          'aa0fd805f03c38fd02fdc24363db6d273fcf1ecf41d468174fa42991912876b4',
          'EXPO_VOLUNTEER',
          'ROHAN',
          '7023233248',
          'jaipur_comm',
          'जयपुर पुलिस आयुक्तालय',
          'counter_01',
          'काउंटर-01 (21KM हाफ मैराथन - पुरुष)',
          'कांस्टेबल (Constable)',
          'ACTIVE'
        ]
      });
    }

    // Seed initial demo participants if empty
    const countRes = await db.execute("SELECT count(*) as count FROM t_participants;");
    if (Number(countRes.rows[0]?.count) === 0) {
      await seedInitialParticipants();
    }
    await syncCoreParticipants();

    // Run pending bib normalization migration
    await runBibNormalizationMigration();

    isDbInitialized = true;
    console.log(`[DB] MySQL Schema & Views initialized successfully.`);
  } catch (err) {
    console.error("[DB Init Error]:", err);
    throw err;
  }
}

async function seedInitialParticipants() {
  const samples = [
    {
      id: "P-2fdfdd3a",
      bib: "RJ-21K-1009",
      name: "Madan Palsaniya",
      gender: "male",
      dob: "2000-01-01",
      mobile: "7023233248",
      masked: "XXXXXX3248",
      emergency: "7627002063",
      relation: "Guardian",
      blood: "B+",
      catId: "21k",
      catName: "21 KM Half Marathon",
      distId: "jaipur_comm",
      distName: "Jaipur",
      tshirt: "L",
      certId: "RJ-POL-2027-03ABE3",
      status: "CERT_ISSUED",
      overallRank: 5,
      genderRank: 4,
      finishTime: "01:34:20"
    },
    {
      id: "P-3419",
      bib: "RJ-10K-3419",
      name: "Vikram Singh Shekhawat",
      gender: "male",
      dob: "1994-08-20",
      mobile: "9414012345",
      masked: "XXXXXX2345",
      emergency: "9414099887",
      relation: "Brother",
      blood: "O+",
      catId: "10k",
      catName: "10 KM Speed Challenge",
      distId: "jaipur_comm",
      distName: "Jaipur",
      tshirt: "L",
      certId: "RPM-2027-RAJ-3419",
      status: "FINISHED",
      overallRank: 8,
      genderRank: 6,
      finishTime: "00:44:10"
    },
    {
      id: "P-3042",
      bib: "RJ-05K-3042",
      name: "Kavita Meena",
      gender: "female",
      dob: "1998-07-14",
      mobile: "9414000002",
      masked: "XXXXXX0002",
      emergency: "9414099887",
      relation: "Guardian",
      blood: "O+",
      catId: "5k",
      catName: "5 KM Community Run",
      distId: "udaipur",
      distName: "Udaipur",
      tshirt: "N/A",
      certId: "RJ-POL-2027-3042",
      status: "FINISHED",
      overallRank: 12,
      genderRank: 5,
      finishTime: null
    }
  ];

  for (const s of samples) {
    await db.execute({
      sql: `INSERT IGNORE INTO t_participants (
        id, bib_number, full_name, gender, dob, mobile, masked_mobile, emergency_contact, emergency_relation, blood_group,
        category_id, category_name, district_id, district_name, tshirt_size, certificate_id, qr_token, status,
        overall_rank, gender_rank, finish_time, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      args: [
        s.id, s.bib, s.name, s.gender, s.dob, s.mobile, s.masked, s.emergency, s.relation, s.blood,
        s.catId, s.catName, s.distId, s.distName, s.tshirt, s.certId, `SEC-TOKEN-${s.bib}`, s.status,
        s.overallRank, s.genderRank, s.finishTime
      ]
    });
  }

  // Seed sample timing scans for live tracker
  const scans = [
    { bib: "RJ-21K-1009", cp: "start", name: "Albert Hall Start Gantry", km: 0.0, time: "06:00:00 AM", el: 0, pace: "0:00", speed: 0 },
    { bib: "RJ-21K-1009", cp: "birla_mandir", name: "Birla Mandir", km: 2.5, time: "06:11:20 AM", el: 680, pace: "4:26 min/km", speed: 13.5 },
    { bib: "RJ-21K-1009", cp: "ru_gate", name: "Rajasthan University Gate", km: 5.0, time: "06:22:35 AM", el: 1355, pace: "4:30 min/km", speed: 13.3 },
    { bib: "RJ-21K-1009", cp: "finish", name: "Albert Hall Grand Finish Line", km: 21.097, time: "07:34:20 AM", el: 5660, pace: "4:28 min/km", speed: 13.4 },
    { bib: "RJ-10K-3419", cp: "start", name: "Albert Hall Start Gantry", km: 0.0, time: "06:15:00 AM", el: 0, pace: "0:00", speed: 0 },
    { bib: "RJ-10K-3419", cp: "ru_gate", name: "Rajasthan University Gate", km: 5.0, time: "06:37:30 AM", el: 1350, pace: "4:30 min/km", speed: 13.3 },
    { bib: "RJ-10K-3419", cp: "finish", name: "Albert Hall Grand Finish Line", km: 10.0, time: "06:59:10 AM", el: 2650, pace: "4:24 min/km", speed: 13.6 },
    { bib: "RJ-05K-3042", cp: "start", name: "Albert Hall Start Gantry", km: 0.0, time: "06:45:00 AM", el: 0, pace: "0:00", speed: 0 },
    { bib: "RJ-05K-3042", cp: "finish", name: "Albert Hall Grand Finish Line", km: 5.0, time: "07:12:45 AM", el: 1662, pace: "5:32 min/km", speed: 10.8 }
  ];

  for (const sc of scans) {
    await db.execute({
      sql: `INSERT INTO t_timing_scans (bib_number, checkpoint_id, checkpoint_name, km, scan_time, elapsed_seconds, pace, speed_kmh, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      args: [sc.bib, sc.cp, sc.name, sc.km, sc.time, sc.el, sc.pace, sc.speed]
    });
  }

  try {
    await db.execute(`
      UPDATE t_participants 
      SET certificate_issued = 1, gate_entered = 1, certificate_issued_at = COALESCE(certificate_issued_at, created_at)
      WHERE bib_number IN ('RJ-21K-1009', 'RJ-10K-3419', 'RJ-05K-3042');
    `);
  } catch (e) {}

  console.log(`[DB] Seeded initial participant & timing records in MySQL.`);
}

async function syncCoreParticipants() {
  const coreList = [
    {
      id: "P-2fdfdd3a",
      bib: "RJ-21K-1009",
      name: "Madan Palsaniya",
      gender: "male",
      dob: "2000-01-01",
      mobile: "7023233248",
      masked: "XXXXXX3248",
      emergency: "7627002063",
      relation: "Guardian",
      blood: "B+",
      catId: "21k",
      catName: "21 KM Half Marathon",
      distId: "jaipur_comm",
      distName: "Jaipur",
      tshirt: "L",
      certId: "RJ-POL-2027-03ABE3",
      status: "CERT_ISSUED",
      certificateIssued: 1,
      overallRank: 5,
      genderRank: 4,
      finishTime: "01:34:20"
    },
    {
      id: "P-3419",
      bib: "RJ-10K-3419",
      name: "Vikram Singh Shekhawat",
      gender: "male",
      dob: "1994-08-20",
      mobile: "9414012345",
      masked: "XXXXXX2345",
      emergency: "9414099887",
      relation: "Brother",
      blood: "O+",
      catId: "10k",
      catName: "10 KM Speed Challenge",
      distId: "jaipur_comm",
      distName: "Jaipur",
      tshirt: "L",
      certId: "RPM-2027-RAJ-3419",
      status: "FINISHED",
      certificateIssued: 1,
      overallRank: 8,
      genderRank: 6,
      finishTime: "00:44:10"
    },
    {
      id: "P-3042",
      bib: "RJ-05K-3042",
      name: "Kavita Meena",
      gender: "female",
      dob: "1998-07-14",
      mobile: "9414000002",
      masked: "XXXXXX0002",
      emergency: "9414099887",
      relation: "Guardian",
      blood: "O+",
      catId: "5k",
      catName: "5 KM Community Run",
      distId: "udaipur",
      distName: "Udaipur",
      tshirt: "N/A",
      certId: "RJ-POL-2027-3042",
      status: "FINISHED",
      certificateIssued: 1,
      overallRank: 12,
      genderRank: 5,
      finishTime: null
    }
  ];

  try {
    for (const s of coreList) {
      const checkRes = await db.execute({
        sql: "SELECT id, certificate_id, status FROM t_participants WHERE bib_number = ? OR id = ? LIMIT 1",
        args: [s.bib, s.id]
      });

      if (checkRes.rows.length === 0) {
        await db.execute({
          sql: `INSERT IGNORE INTO t_participants (
            id, bib_number, full_name, gender, dob, mobile, masked_mobile, emergency_contact, emergency_relation, blood_group,
            category_id, category_name, district_id, district_name, tshirt_size, certificate_id, qr_token, status,
            certificate_issued, overall_rank, gender_rank, finish_time, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
          args: [
            s.id, s.bib, s.name, s.gender, s.dob, s.mobile, s.masked, s.emergency, s.relation, s.blood,
            s.catId, s.catName, s.distId, s.distName, s.tshirt, s.certId, `SEC-TOKEN-${s.bib}`, s.status,
            s.certificateIssued, s.overallRank, s.genderRank, s.finishTime
          ]
        });
      } else {
        await db.execute({
          sql: `UPDATE t_participants 
                SET full_name = ?,
                    district_name = ?,
                    emergency_relation = ?,
                    certificate_id = COALESCE(NULLIF(certificate_id, ''), ?), 
                    certificate_issued = 1,
                    status = CASE WHEN status = 'FINISHED' THEN 'FINISHED' ELSE 'CERT_ISSUED' END
                WHERE bib_number = ? OR id = ?`,
          args: [s.name, s.distName, s.relation, s.certId, s.bib, s.id]
        });
      }
    }
    console.log("[DB] Core demo participants synchronized successfully in MySQL.");
  } catch (err) {
    console.error("[DB Core Sync Error]:", err);
  }
}
