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
  let user = process.env.MYSQL_USER || process.env.DB_USER || "rajpol_marathon27";
  let password = process.env.MYSQL_PASSWORD !== undefined ? process.env.MYSQL_PASSWORD : (process.env.DB_PASSWORD !== undefined ? process.env.DB_PASSWORD : "Marathon2025@$#");
  let database = process.env.MYSQL_DATABASE || process.env.DB_NAME || "rajasthan_police_marathon";

  if (rawDbUrl && (rawDbUrl.startsWith("mysql://") || rawDbUrl.startsWith("mariadb://"))) {
    try {
      const parsed = new URL(rawDbUrl);

      // Validate all URL overrides before applying any of them
      let candidateHost = parsed.hostname ? parsed.hostname.replace(/^\[|\]$/g, "").trim() : "";
      let candidatePort = parsed.port ? Number(parsed.port) : null;
      let candidateUser = parsed.username ? decodeURIComponent(parsed.username) : null;
      let candidatePassword = parsed.password ? decodeURIComponent(parsed.password) : null;
      let candidateDatabase = (parsed.pathname && parsed.pathname.length > 1)
        ? decodeURIComponent(parsed.pathname.slice(1))
        : null;

      if (candidateHost) host = candidateHost;
      if (candidatePort && !isNaN(candidatePort)) port = candidatePort;
      // Only override user/password from URL if not already explicitly configured in env
      if (candidateUser && !process.env.MYSQL_USER) user = candidateUser;
      if (candidatePassword !== null && process.env.MYSQL_PASSWORD === undefined) password = candidatePassword;
      if (candidateDatabase && !process.env.MYSQL_DATABASE) database = candidateDatabase;
    } catch (e) {
      console.warn("[DB] Could not parse DATABASE_URL as URL; preserving original environment settings.");
    }
  }

  // Explicit env variables always take final precedence
  if (process.env.MYSQL_USER) user = process.env.MYSQL_USER;
  if (process.env.MYSQL_PASSWORD !== undefined) password = process.env.MYSQL_PASSWORD;
  if (process.env.MYSQL_HOST) host = process.env.MYSQL_HOST;
  if (process.env.MYSQL_PORT) port = Number(process.env.MYSQL_PORT);
  if (process.env.MYSQL_DATABASE) database = process.env.MYSQL_DATABASE;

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
  dateStrings: true, // Returns DATETIME & DATE as formatted strings
  timezone: "+05:30",
  charset: "utf8mb4"
});

pool.on("connection", (conn) => {
  conn.query("SET SESSION time_zone = '+05:30'", () => {});
});

export const isProductionMysql = true;
export const isProductionTurso = true; // Compatibility alias

const safeHost = `${mysqlConfig.user}@${mysqlConfig.host}:${mysqlConfig.port}/${mysqlConfig.database}`;
console.log(`[DB] Engine: MySQL / MariaDB (InnoDB utf8mb4) | Connected to: ${safeHost}`);

const TABLE_MAPPINGS = {
  participants: "t_participants",
  timing_scans: "t_timing_scans",
  admin_users: "m_admin_users",
  category_sequences: "m_category_sequences",
  otp_codes: "t_otp_codes",
  audit_logs: "t_audit_logs",
  schema_migrations: "m_schema_migrations",
  race_categories: "m_race_categories",
  districts: "m_districts",
  site_announcements: "m_site_announcements"
};

const LITERAL_OR_COMMENT_REGEX = /('(?:[^'\\]|\\.|'')*'|"(?:[^"\\]|\\.|"")*"|\/\*[\s\S]*?\*\/|--[^\r\n]*|#[^\r\n]*)/g;

function rewriteTableReferencesInCode(code) {
  let transformed = code
    .replace(/INSERT\s+OR\s+REPLACE\s+INTO/gi, "REPLACE INTO")
    .replace(/INSERT\s+OR\s+IGNORE\s+INTO/gi, "INSERT IGNORE INTO");

  for (const [table, replacement] of Object.entries(TABLE_MAPPINGS)) {
    // 1. Table references following FROM, JOIN, INTO, UPDATE, TABLE
    const tableRefRegex = new RegExp(
      "(\\b(?:FROM|JOIN|INTO|UPDATE|TABLE)\\s+(?:(?:`?[a-zA-Z0-9_]+`?\\.)?\\s*)?)(`?)" + table + "(`?)(?!\\w)",
      "gi"
    );
    transformed = transformed.replace(tableRefRegex, (match, prefix, q1, q2) => {
      return `${prefix}${q1}${replacement}${q2}`;
    });

    // 2. Comma-separated table lists in FROM/JOIN
    const commaTableRegex = new RegExp(
      "(,\\s*(?:(?:`?[a-zA-Z0-9_]+`?\\.)?\\s*)?)(`?)" + table + "(`?)(?!\\w)(?=[^;()]*\\b(?:WHERE|GROUP|HAVING|ORDER|LIMIT|ON|\\)|;|$))",
      "gi"
    );
    transformed = transformed.replace(commaTableRegex, (match, prefix, q1, q2) => {
      return `${prefix}${q1}${replacement}${q2}`;
    });

    // 3. Table-qualified column references (e.g. participants.id, `participants`.id)
    const colQualRegex = new RegExp(
      "(?<![a-zA-Z0-9_`])(?<!\\bAS\\s+)(`?)" + table + "(`?)\\.(?=[a-zA-Z0-9_*`])",
      "gi"
    );
    transformed = transformed.replace(colQualRegex, (match, q1, q2) => {
      return `${q1}${replacement}${q2}.`;
    });
  }

  return transformed;
}

export const DATETIME_COLUMNS = new Set([
  "paid_at",
  "created_at",
  "applied_at",
  "kit_collected_at",
  "gate_entry_time",
  "certificate_issued_at"
]);

export const ISO_DATETIME_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$/i;

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Format a Date or timestamp in Indian Standard Time (IST, +05:30): 'YYYY-MM-DD HH:MM:SS'
 */
export function getIstMysqlDatetime(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return null;
  return new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 19).replace("T", " ");
}

/**
 * Format a Date or ISO timestamp string into standard MySQL DATETIME (IST +05:30): 'YYYY-MM-DD HH:MM:SS'
 */
export function toMysqlDatetime(val) {
  if (val instanceof Date) {
    return getIstMysqlDatetime(val);
  }
  if (typeof val === "string" && ISO_DATETIME_REGEX.test(val.trim())) {
    const trimmed = val.trim();
    const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
    if (hasTimezone) {
      return getIstMysqlDatetime(trimmed);
    }
    return trimmed.slice(0, 19).replace("T", " ");
  }
  return val;
}

/**
 * Extracts datetime column associations for parameter placeholders (?) and literals.
 */
export function getDatetimeAssociations(sql) {
  const datetimeParamIndices = new Set();
  if (typeof sql !== "string") return { datetimeParamIndices, normalizeLiterals: (s) => s };

  // 1. INSERT / REPLACE queries: INSERT INTO table (col1, col2, ...) VALUES (val1, val2, ...)
  const insertMatch = sql.match(/(?:INSERT|REPLACE)\s+(?:IGNORE\s+|OR\s+REPLACE\s+INTO\s+|OR\s+IGNORE\s+INTO\s+)?(?:INTO\s+)?(?:`?[a-zA-Z0-9_]+`?\.)?`?([a-zA-Z0-9_]+)`?\s*\(([\s\S]*?)\)\s*VALUES\s*\(([\s\S]*?)\)/i);
  if (insertMatch) {
    const cols = insertMatch[2].split(',').map(c => c.trim().replace(/[`"'\s]/g, '').replace(/^.*?\./, '').toLowerCase());
    const valString = insertMatch[3];

    const valTokens = [];
    let current = "";
    let inQuote = null;
    for (let i = 0; i < valString.length; i++) {
      const ch = valString[i];
      if (inQuote) {
        current += ch;
        if (ch === inQuote && valString[i - 1] !== '\\') {
          inQuote = null;
        }
      } else if (ch === "'" || ch === '"') {
        inQuote = ch;
        current += ch;
      } else if (ch === ',') {
        valTokens.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }
    if (current.trim()) valTokens.push(current.trim());

    let paramIdx = 0;
    const literalReplacements = [];

    for (let i = 0; i < valTokens.length && i < cols.length; i++) {
      const token = valTokens[i];
      const isDatetimeCol = DATETIME_COLUMNS.has(cols[i]);
      if (token === '?') {
        if (isDatetimeCol) {
          datetimeParamIndices.add(paramIdx);
        }
        paramIdx++;
      } else if (isDatetimeCol && ((token.startsWith("'") && token.endsWith("'")) || (token.startsWith('"') && token.endsWith('"')))) {
        const quote = token[0];
        const inner = token.slice(1, -1);
        if (ISO_DATETIME_REGEX.test(inner.trim())) {
          literalReplacements.push({
            original: token,
            replacement: quote + toMysqlDatetime(inner.trim()) + quote
          });
        }
      }
    }

    return {
      datetimeParamIndices,
      normalizeLiterals: (s) => {
        let res = s;
        for (const rep of literalReplacements) {
          res = res.replace(rep.original, rep.replacement);
        }
        return res;
      }
    };
  }

  // 2. UPDATE queries: UPDATE table SET col1 = ?, col2 = '...', col3 = COALESCE(col3, ?) ...
  const updateMatch = sql.match(/UPDATE\s+[\s\S]*?\bSET\b([\s\S]*?)(?:\bWHERE\b|$)/i);
  if (updateMatch) {
    const setClause = updateMatch[1];
    const assignmentRegex = /([a-zA-Z0-9_`]+)\s*=\s*(?:COALESCE\s*\([^,]+,\s*)?(\?|'[^']*'|"[^"]*")/gi;
    let match;
    const beforeSet = sql.slice(0, sql.indexOf(setClause));
    let paramCounter = (beforeSet.match(/\?/g) || []).length;
    let lastIdx = 0;
    const literalReplacements = [];

    while ((match = assignmentRegex.exec(setClause)) !== null) {
      const col = match[1].replace(/[`"'\s]/g, '').replace(/^.*?\./, '').toLowerCase();
      const rhs = match[2];
      const segmentBefore = setClause.slice(lastIdx, match.index);
      paramCounter += (segmentBefore.match(/\?/g) || []).length;
      lastIdx = match.index + match[0].length;

      const isDatetimeCol = DATETIME_COLUMNS.has(col);
      if (rhs === '?') {
        if (isDatetimeCol) {
          datetimeParamIndices.add(paramCounter);
        }
        paramCounter++;
      } else if (isDatetimeCol && ((rhs.startsWith("'") && rhs.endsWith("'")) || (rhs.startsWith('"') && rhs.endsWith('"')))) {
        const quote = rhs[0];
        const inner = rhs.slice(1, -1);
        if (ISO_DATETIME_REGEX.test(inner.trim())) {
          literalReplacements.push({
            original: rhs,
            replacement: quote + toMysqlDatetime(inner.trim()) + quote
          });
        }
      }
    }

    return {
      datetimeParamIndices,
      normalizeLiterals: (s) => {
        let res = s;
        for (const rep of literalReplacements) {
          res = res.replace(rep.original, rep.replacement);
        }
        return res;
      }
    };
  }

  return {
    datetimeParamIndices,
    normalizeLiterals: (s) => s
  };
}

export function normalizeQueryArg(val, isExplicitDatetime = false) {
  if (val === undefined) return null;
  if (val instanceof Date) {
    return toMysqlDatetime(val);
  }
  if (isExplicitDatetime) {
    return toMysqlDatetime(val);
  }
  return val;
}

export function normalizeQueryArgs(args, sql = "") {
  if (!Array.isArray(args)) return args;
  const { datetimeParamIndices } = getDatetimeAssociations(sql);
  return args.map((val, idx) => {
    const isExplicitDatetime = datetimeParamIndices.has(idx);
    return normalizeQueryArg(val, isExplicitDatetime);
  });
}

/**
 * Normalize and translate SQL dialect quirks and table aliases seamlessly
 * using SQL-aware tokenization to preserve string literals and result aliases,
 * converting only explicitly identified datetime literals.
 */
export function normalizeQuerySql(sql) {
  if (typeof sql !== "string") return sql;
  const parts = sql.split(LITERAL_OR_COMMENT_REGEX);
  for (let i = 0; i < parts.length; i += 2) {
    parts[i] = rewriteTableReferencesInCode(parts[i]);
  }
  const transformedSql = parts.join("");
  const { normalizeLiterals } = getDatetimeAssociations(transformedSql);
  return normalizeLiterals(transformedSql);
}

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

    sql = normalizeQuerySql(sql);
    args = normalizeQueryArgs(args, sql);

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

        sql = normalizeQuerySql(sql);
        args = normalizeQueryArgs(args, sql);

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
  let rootConn;
  try {
    rootConn = await mysql.createConnection({
      host: mysqlConfig.host,
      port: mysqlConfig.port,
      user: mysqlConfig.user,
      password: mysqlConfig.password
    });
    const escapedDbName = mysqlConfig.database.replace(/`/g, "``");
    await rootConn.query(
      `CREATE DATABASE IF NOT EXISTS \`${escapedDbName}\` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`
    );
    console.log(`[DB] Database '${mysqlConfig.database}' ensured in MySQL.`);
  } catch (err) {
    if (err.errno === 1044 || err.errno === 1142 || err.code === "ER_DBACCESS_DENIED_ERROR" || err.code === "ER_TABLEACCESS_DENIED_ERROR") {
      console.log(`[DB] Using pre-provisioned database '${mysqlConfig.database}'.`);
    } else {
      console.warn(`[DB] Note on database creation check: ${err.message}`);
    }
  } finally {
    if (rootConn) {
      try {
        await rootConn.end();
      } catch {}
    }
  }
}

let isDbInitialized = false;
let dbInitError = null;

export function getDbStatus() {
  return {
    isInitialized: isDbInitialized,
    error: dbInitError ? (dbInitError.message || String(dbInitError)) : null
  };
}

/**
 * Migration: Auto-normalize legacy district-scoped bib numbers
 * (e.g., RJ-CHT-05K-1002 -> RJ-05K-1002) atomically with collision preflight,
 * set venue_type to 'jaipur', and update associated timing scans.
 */
export async function runBibNormalizationMigration() {
  try {
    await db.execute(`
      CREATE TABLE IF NOT EXISTS m_schema_migrations (
        id VARCHAR(100) NOT NULL,
        applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
  } catch (e) {
    // Ignore DDL privilege errors if table is already provisioned by DBA
  }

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
    // ⚡ Fast Complete Schema Verification Probe:
    // If all required tables and view aliases are already present (created via rajasthan_police_marathon.sql),
    // skip all CREATE/ALTER DDL statements completely. This allows standard restricted application users
    // (who only have SELECT, INSERT, UPDATE, DELETE) to run without DDL permission failures.
    let hasCompleteSchema = false;
    if (!force) {
      try {
        const requiredObjects = [
          "t_participants",
          "t_timing_scans",
          "m_admin_users",
          "m_category_sequences",
          "t_otp_codes",
          "t_audit_logs",
          "m_schema_migrations",
          "m_race_categories",
          "m_districts",
          "participants",
          "timing_scans",
          "admin_users",
          "category_sequences",
          "otp_codes",
          "audit_logs",
          "schema_migrations",
          "race_categories",
          "districts"
        ];

        for (const obj of requiredObjects) {
          await db.execute(`SELECT 1 FROM \`${obj}\` LIMIT 1;`);
        }
        hasCompleteSchema = true;
        console.log("[DB] Complete schema verified (all required tables and view aliases present). Skipping DDL creation.");
      } catch (checkErr) {
        hasCompleteSchema = false;
        if (checkErr.errno === 1142 || checkErr.code === "ER_TABLEACCESS_DENIED_ERROR" || checkErr.errno === 1044 || checkErr.code === "ER_DBACCESS_DENIED_ERROR") {
          console.warn(`[DB Schema Probe Notice] Restricted user access-denied error: ${checkErr.message}`);
          throw checkErr;
        }
      }
    }

    if (!hasCompleteSchema) {
      await ensureDatabaseCreated();

      try {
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
            KEY idx_t_participants_rfid (rfid_tag_id),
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

        // 8. OTP Codes Table (Mix Security & Audit Schema: Numeric Epoch Expiry + Hashed Code + Audit Timestamps)
        await db.execute(`
          CREATE TABLE IF NOT EXISTS t_otp_codes (
            id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            mobile VARCHAR(64) NOT NULL,
            code VARCHAR(64) NOT NULL,
            expires_at VARCHAR(64) NOT NULL,
            attempts INT UNSIGNED NOT NULL DEFAULT 0,
            sent_at VARCHAR(64) NOT NULL,
            record_status CHAR(1) NOT NULL DEFAULT 'C',
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            UNIQUE KEY uk_t_otp_mobile (mobile)
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
        `);

        // Ensure mobile column is VARCHAR(64) to support prefixed keys (e.g. HANDOVER:RJ-21K-1009)
        try {
          await db.execute("ALTER TABLE t_otp_codes MODIFY COLUMN mobile VARCHAR(64) NOT NULL;");
        } catch (e) {}

        // Clean up any legacy non-numeric HANDOVER expiry records if present
        try {
          await db.execute("DELETE FROM t_otp_codes WHERE mobile LIKE 'HANDOVER:%' AND expires_at NOT REGEXP '^[0-9]+$';");
        } catch (e) {}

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

        // 9b. Dynamic Site Announcements / Home Popup Table
        await db.execute(`
          CREATE TABLE IF NOT EXISTS m_site_announcements (
            id INT NOT NULL PRIMARY KEY,
            is_active TINYINT(1) NOT NULL DEFAULT 0,
            severity VARCHAR(20) NOT NULL DEFAULT 'info',
            title_hi VARCHAR(200) NOT NULL DEFAULT '',
            title_en VARCHAR(200) NOT NULL DEFAULT '',
            message_hi TEXT NOT NULL,
            message_en TEXT NOT NULL,
            cta_label_hi VARCHAR(80) NOT NULL DEFAULT '',
            cta_label_en VARCHAR(80) NOT NULL DEFAULT '',
            cta_page VARCHAR(40) NOT NULL DEFAULT '',
            image_url MEDIUMTEXT,
            updated_by VARCHAR(100) NOT NULL DEFAULT 'phq_admin',
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
        `);

        // 9b. Dynamic Site Announcements / Home Popup Table
        await db.execute(`
          CREATE TABLE IF NOT EXISTS m_site_announcements (
            id INT NOT NULL PRIMARY KEY,
            is_active TINYINT(1) NOT NULL DEFAULT 0,
            severity VARCHAR(20) NOT NULL DEFAULT 'info',
            title_hi VARCHAR(200) NOT NULL DEFAULT '',
            title_en VARCHAR(200) NOT NULL DEFAULT '',
            message_hi TEXT NOT NULL,
            message_en TEXT NOT NULL,
            cta_label_hi VARCHAR(80) NOT NULL DEFAULT '',
            cta_label_en VARCHAR(80) NOT NULL DEFAULT '',
            cta_page VARCHAR(40) NOT NULL DEFAULT '',
            updated_by VARCHAR(100) NOT NULL DEFAULT 'phq_admin',
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
        `);
      } catch (ddlErr) {
        if (ddlErr.errno === 1142 || ddlErr.code === "ER_TABLEACCESS_DENIED_ERROR") {
          console.warn(`[DB DDL Notice] DDL creation skipped for restricted user: ${ddlErr.message}`);
        } else {
          throw ddlErr;
        }
      }
      // 10. Create Standard View Aliases (Only when absent; avoids requiring DROP privilege)
      const views = [
        { name: "participants", sql: "CREATE VIEW `participants` AS SELECT * FROM `t_participants`;" },
        { name: "admin_users", sql: "CREATE VIEW `admin_users` AS SELECT * FROM `m_admin_users`;" },
        { name: "timing_scans", sql: "CREATE VIEW `timing_scans` AS SELECT * FROM `t_timing_scans`;" },
        { name: "category_sequences", sql: "CREATE VIEW `category_sequences` AS SELECT * FROM `m_category_sequences`;" },
        { name: "otp_codes", sql: "CREATE VIEW `otp_codes` AS SELECT * FROM `t_otp_codes`;" },
        { name: "audit_logs", sql: "CREATE VIEW `audit_logs` AS SELECT * FROM `t_audit_logs`;" },
        { name: "schema_migrations", sql: "CREATE VIEW `schema_migrations` AS SELECT * FROM `m_schema_migrations`;" },
        { name: "race_categories", sql: "CREATE VIEW `race_categories` AS SELECT * FROM `m_race_categories`;" },
        { name: "districts", sql: "CREATE VIEW `districts` AS SELECT * FROM `m_districts`;" }
      ];

      for (const v of views) {
        try {
          await db.execute(`SELECT 1 FROM \`${v.name}\` LIMIT 1;`);
        } catch (viewCheckErr) {
          try {
            await db.execute(v.sql);
          } catch (e) {
            if (e.errno !== 1050 && e.code !== "ER_TABLE_EXISTS_ERROR") {
              if (e.errno === 1142 || e.code === "ER_TABLEACCESS_DENIED_ERROR") {
                console.warn(`[DB] Cannot create view '${v.name}': restricted DDL privilege.`);
              } else {
                throw e;
              }
            }
          }
          // Recheck access to the alias named by v.name
          await db.execute(`SELECT 1 FROM \`${v.name}\` LIMIT 1;`);
        }
      }
    }

    // Ensure idx_t_participants_rfid exists even when schema probe passes
    try {
      const idxCheck = await db.execute({
        sql: `SELECT COUNT(*) AS cnt
              FROM information_schema.statistics
              WHERE table_schema = DATABASE()
                AND table_name = 't_participants'
                AND index_name = 'idx_t_participants_rfid';`,
        args: []
      });
      if (Number(idxCheck.rows[0]?.cnt) === 0) {
        await db.execute("CREATE INDEX idx_t_participants_rfid ON t_participants (rfid_tag_id);");
      }
    } catch (idxErr) {
      if (
        idxErr.errno === 1142 ||
        idxErr.code === "ER_TABLEACCESS_DENIED_ERROR" ||
        idxErr.errno === 1044 ||
        idxErr.code === "ER_DBACCESS_DENIED_ERROR"
      ) {
        console.warn(`[DB DDL Notice] Index creation skipped for restricted user: ${idxErr.message}`);
      } else if (idxErr.errno !== 1061 && idxErr.code !== "ER_DUP_KEYNAME") {
        throw idxErr;
      }
    }

    // Ensure t_otp_codes supports Mix schema (mobile VARCHAR(64), code VARCHAR(64) for SHA-256, id, record_status, timestamps)
    let otpCodeColLen = null;
    try {
      const colsRes = await db.execute({
        sql: `SELECT column_name, CHARACTER_MAXIMUM_LENGTH AS max_len
              FROM information_schema.columns
              WHERE table_schema = DATABASE()
                AND table_name = 't_otp_codes';`,
        args: []
      });
      const colMap = new Map(colsRes.rows.map(r => [String(r.column_name || r.COLUMN_NAME).toLowerCase(), Number(r.max_len ?? r.MAX_LEN)]));
      let alteredOtpSchema = false;

      if (colMap.size > 0) {
        otpCodeColLen = colMap.get("code") || 0;
        if ((colMap.get("mobile") || 0) < 64) {
          await db.execute("ALTER TABLE t_otp_codes MODIFY COLUMN mobile VARCHAR(64) NOT NULL;");
          alteredOtpSchema = true;
        }
        if (otpCodeColLen < 64) {
          await db.execute("ALTER TABLE t_otp_codes MODIFY COLUMN code VARCHAR(64) NOT NULL;");
          otpCodeColLen = 64;
          alteredOtpSchema = true;
        }
        if (!colMap.has("id")) {
          await db.execute("ALTER TABLE t_otp_codes ADD COLUMN id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT UNIQUE FIRST;");
          alteredOtpSchema = true;
        }
        if (!colMap.has("record_status")) {
          await db.execute("ALTER TABLE t_otp_codes ADD COLUMN record_status CHAR(1) NOT NULL DEFAULT 'C';");
          alteredOtpSchema = true;
        }
        if (!colMap.has("created_at")) {
          await db.execute("ALTER TABLE t_otp_codes ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;");
          alteredOtpSchema = true;
        }
        if (!colMap.has("updated_at")) {
          await db.execute("ALTER TABLE t_otp_codes ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;");
          alteredOtpSchema = true;
        }
        if (alteredOtpSchema) {
          try {
            await db.execute("CREATE OR REPLACE VIEW `otp_codes` AS SELECT * FROM `t_otp_codes`;");
          } catch (e) {}
        }
      }
    } catch (colErr) {
      if (otpCodeColLen !== null && otpCodeColLen < 64) {
        throw new Error(`t_otp_codes.code must be at least 64 characters for SHA-256 OTP hashes: ${colErr.message}`);
      }
      if (
        colErr.errno !== 1142 &&
        colErr.code !== "ER_TABLEACCESS_DENIED_ERROR" &&
        colErr.errno !== 1044 &&
        colErr.code !== "ER_DBACCESS_DENIED_ERROR"
      ) {
        console.warn(`[DB Schema Note] Could not verify t_otp_codes Mix schema: ${colErr.message}`);
      }
    }
    if (otpCodeColLen !== null && otpCodeColLen < 64) {
      throw new Error(`Incomplete schema: t_otp_codes.code is ${otpCodeColLen} chars (< 64 required for SHA-256 OTP hashes).`);
    }

    // Ensure m_site_announcements exists and has default row id=1 even on pre-existing schemas
    try {
      await db.execute(`
        CREATE TABLE IF NOT EXISTS m_site_announcements (
          id INT NOT NULL PRIMARY KEY,
          is_active TINYINT(1) NOT NULL DEFAULT 0,
          severity VARCHAR(20) NOT NULL DEFAULT 'info',
          title_hi VARCHAR(200) NOT NULL DEFAULT '',
          title_en VARCHAR(200) NOT NULL DEFAULT '',
          message_hi TEXT NOT NULL,
          message_en TEXT NOT NULL,
          cta_label_hi VARCHAR(80) NOT NULL DEFAULT '',
          cta_label_en VARCHAR(80) NOT NULL DEFAULT '',
          cta_page VARCHAR(40) NOT NULL DEFAULT '',
          image_url MEDIUMTEXT,
          updated_by VARCHAR(100) NOT NULL DEFAULT 'phq_admin',
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
      `);
      try {
        const imgColCheck = await db.execute({
          sql: `SELECT 1 FROM information_schema.columns
                WHERE table_schema = DATABASE() AND table_name = 'm_site_announcements' AND column_name = 'image_url' LIMIT 1;`,
          args: []
        });
        if (imgColCheck.rows.length === 0) {
          await db.execute("ALTER TABLE m_site_announcements ADD COLUMN image_url MEDIUMTEXT AFTER cta_page;");
        }
      } catch (e) {}
      await db.execute(`
        INSERT IGNORE INTO m_site_announcements
          (id, is_active, severity, title_hi, title_en, message_hi, message_en, cta_label_hi, cta_label_en, cta_page, updated_by)
        VALUES
          (1, 0, 'info', 'महत्वपूर्ण सूचना', 'Important Notice', '', '', '', '', '', 'system');
      `);
    } catch (annErr) {
      if (annErr.errno !== 1142 && annErr.code !== "ER_TABLEACCESS_DENIED_ERROR") {
        console.warn(`[DB Notice] Could not ensure m_site_announcements: ${annErr.message}`);
      }
    }

    // Ensure m_site_announcements exists and has default row id=1 even on pre-existing schemas
    try {
      await db.execute(`
        CREATE TABLE IF NOT EXISTS m_site_announcements (
          id INT NOT NULL PRIMARY KEY,
          is_active TINYINT(1) NOT NULL DEFAULT 0,
          severity VARCHAR(20) NOT NULL DEFAULT 'info',
          title_hi VARCHAR(200) NOT NULL DEFAULT '',
          title_en VARCHAR(200) NOT NULL DEFAULT '',
          message_hi TEXT NOT NULL,
          message_en TEXT NOT NULL,
          cta_label_hi VARCHAR(80) NOT NULL DEFAULT '',
          cta_label_en VARCHAR(80) NOT NULL DEFAULT '',
          cta_page VARCHAR(40) NOT NULL DEFAULT '',
          updated_by VARCHAR(100) NOT NULL DEFAULT 'phq_admin',
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
      `);
      await db.execute(`
        INSERT IGNORE INTO m_site_announcements
          (id, is_active, severity, title_hi, title_en, message_hi, message_en, cta_label_hi, cta_label_en, cta_page, updated_by)
        VALUES
          (1, 0, 'info', 'महत्वपूर्ण सूचना', 'Important Notice', '', '', '', '', '', 'system');
      `);
    } catch (annErr) {
      if (annErr.errno !== 1142 && annErr.code !== "ER_TABLEACCESS_DENIED_ERROR") {
        console.warn(`[DB Notice] Could not ensure m_site_announcements: ${annErr.message}`);
      }
    }

    // 11. Seed category sequences if missing (Initialize last_seq to highest bib issued)
    const categories = ['21k', '10k', '5k', '2k'];
    for (const catId of categories) {
      const seqCheck = await db.execute({
        sql: "SELECT last_seq FROM m_category_sequences WHERE category_id = ?",
        args: [catId]
      });
      if (seqCheck.rows.length === 0) {
        const bibRows = await db.execute({
          sql: "SELECT bib_number FROM t_participants WHERE category_id = ? OR bib_number LIKE ?",
          args: [catId, `%${catId.toUpperCase()}%`]
        });
        let maxSeq = 1000;
        for (const r of bibRows.rows) {
          const m = String(r.bib_number || "").match(/(\d{4,})$/);
          if (m) {
            const val = parseInt(m[1], 10);
            if (!isNaN(val) && val > maxSeq) {
              maxSeq = val;
            }
          }
        }
        await db.execute({
          sql: "INSERT IGNORE INTO m_category_sequences (category_id, last_seq) VALUES (?, ?)",
          args: [catId, maxSeq]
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

    // 12. Bootstrap Super Admin Account: Determine whether a SUPER_ADMIN exists
    const superAdminCheck = await db.execute("SELECT count(*) as count FROM m_admin_users WHERE role = 'SUPER_ADMIN';");
    const hasSuperAdmin = Number(superAdminCheck.rows[0]?.count) > 0;

    if (!hasSuperAdmin) {
      // Require explicit environment variables; do NOT use source-defined fallback passwords
      const bootstrapUsername = process.env.ADMIN_BOOTSTRAP_USERNAME?.trim() || "";
      const bootstrapPassword = process.env.ADMIN_BOOTSTRAP_PASSWORD || "";
      const defaultAdminMobile = process.env.ADMIN_BOOTSTRAP_MOBILE?.trim() || "7023233248";

      if (bootstrapUsername && bootstrapPassword) {
        // Explicitly check for username conflict with existing non-superadmin accounts
        const conflictCheck = await db.execute({
          sql: "SELECT id, role FROM m_admin_users WHERE username = ? LIMIT 1",
          args: [bootstrapUsername]
        });

        if (conflictCheck.rows.length > 0) {
          console.error(`[DB Bootstrap Conflict] Cannot provision super-admin: username '${bootstrapUsername}' is already taken by role '${conflictCheck.rows[0].role}'.`);
        } else {
          try {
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
            console.log("[DB] Provisioned initial super-admin account from configured bootstrap credentials in MySQL.");
          } catch (err) {
            // Handle duplicate-key safely across concurrent instances
            if (err.code === "ER_DUP_ENTRY" || err.errno === 1062) {
              const verifySuper = await db.execute("SELECT count(*) as count FROM m_admin_users WHERE role = 'SUPER_ADMIN';");
              if (Number(verifySuper.rows[0]?.count) === 0) {
                throw err;
              }
            } else {
              throw err;
            }
          }
        }
      } else {
        console.log("[DB] No SUPER_ADMIN exists and no explicit ADMIN_BOOTSTRAP_USERNAME / ADMIN_BOOTSTRAP_PASSWORD provided in environment. Skipping super-admin provisioning.");
      }
    }

    // 13. Ensure core expo volunteer account (ROHAN) exists with concurrency safeguard
    const rohanCheck = await db.execute({
      sql: "SELECT count(*) as count FROM m_admin_users WHERE username = 'vol_rohan_3248' OR mobile = '7023233248';",
      args: []
    });
    if (Number(rohanCheck.rows[0]?.count) === 0) {
      try {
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
      } catch (err) {
        if (err.code === "ER_DUP_ENTRY" || err.errno === 1062) {
          const verifyVol = await db.execute({
            sql: "SELECT count(*) as count FROM m_admin_users WHERE username = 'vol_rohan_3248';",
            args: []
          });
          if (Number(verifyVol.rows[0]?.count) === 0) {
            throw err;
          }
        } else {
          throw err;
        }
      }
    }

    // 14. Check SQLite Cutover Migration (Transfers legacy SQLite data to MySQL if present)
    const cutoverCheck = await db.execute({
      sql: "SELECT count(*) as count FROM m_schema_migrations WHERE id = 'sqlite_mysql_cutover_transfer';",
      args: []
    });
    if (Number(cutoverCheck.rows[0]?.count) === 0 && fs.existsSync("data/rajasthan_police_marathon.db")) {
      try {
        const cutoverModule = await import("../scripts/migrate_sqlite_to_mysql.js").catch(() => null);
        if (cutoverModule && typeof cutoverModule.runSqliteToMysqlMigration === "function") {
          await cutoverModule.runSqliteToMysqlMigration("data/rajasthan_police_marathon.db");
        }
      } catch (migErr) {
        console.warn("[DB] Note on automatic SQLite cutover transfer:", migErr.message);
      }
    }

    // 15. Atomic Seed: Initial Demo Participants & Timing Scans
    const seedCheck = await db.execute({
      sql: "SELECT count(*) as count FROM m_schema_migrations WHERE id = 'seed_initial_participants_v1';",
      args: []
    });
    if (Number(seedCheck.rows[0]?.count) === 0) {
      await seedInitialParticipantsAtomically();
    }
    await syncCoreParticipants();

    // 16. Run pending bib normalization migration
    await runBibNormalizationMigration();

    // Final schema readiness verification: verify all required objects are accessible before marking successful
    const requiredObjects = [
      "t_participants",
      "t_timing_scans",
      "m_admin_users",
      "m_category_sequences",
      "t_otp_codes",
      "t_audit_logs",
      "m_schema_migrations",
      "m_race_categories",
      "m_districts",
      "participants",
      "timing_scans",
      "admin_users",
      "category_sequences",
      "otp_codes",
      "audit_logs",
      "schema_migrations",
      "race_categories",
      "districts"
    ];
    for (const obj of requiredObjects) {
      await db.execute(`SELECT 1 FROM \`${obj}\` LIMIT 1;`);
    }

    // Mark completion marker in m_schema_migrations if table exists
    try {
      await db.execute("INSERT IGNORE INTO m_schema_migrations (id) VALUES ('schema_init_completed_v1');");
    } catch {}

    isDbInitialized = true;
    dbInitError = null;
    console.log(`[DB] MySQL Schema & Views initialized successfully.`);
    return { success: true };
  } catch (err) {
    isDbInitialized = false;
    dbInitError = err;
    if (err.errno === 1142 || err.code === "ER_TABLEACCESS_DENIED_ERROR" || err.errno === 1044 || err.code === "ER_DBACCESS_DENIED_ERROR") {
      console.warn(`[DB] Access-denied error encountered during initialization: ${err.message}. Schema setup is incomplete.`);
    } else {
      console.error("[DB Init Error]:", err);
    }
    throw err;
  }
}

/**
 * Seed Initial Participants & Timing Scans within a single atomic transaction
 */
async function seedInitialParticipantsAtomically() {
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

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    for (const s of samples) {
      await conn.query(
        `INSERT IGNORE INTO t_participants (
          id, bib_number, full_name, gender, dob, mobile, masked_mobile, emergency_contact, emergency_relation, blood_group,
          category_id, category_name, district_id, district_name, tshirt_size, certificate_id, qr_token, status,
          overall_rank, gender_rank, finish_time, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
        [
          s.id, s.bib, s.name, s.gender, s.dob, s.mobile, s.masked, s.emergency, s.relation, s.blood,
          s.catId, s.catName, s.distId, s.distName, s.tshirt, s.certId, `SEC-TOKEN-${s.bib}`, s.status,
          s.overallRank, s.genderRank, s.finishTime
        ]
      );
    }

    for (const sc of scans) {
      await conn.query(
        `INSERT INTO t_timing_scans (bib_number, checkpoint_id, checkpoint_name, km, scan_time, elapsed_seconds, pace, speed_kmh, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
        [sc.bib, sc.cp, sc.name, sc.km, sc.time, sc.el, sc.pace, sc.speed]
      );
    }

    await conn.query(`
      UPDATE t_participants 
      SET certificate_issued = 1, gate_entered = 1, certificate_issued_at = COALESCE(certificate_issued_at, created_at)
      WHERE bib_number IN ('RJ-21K-1009', 'RJ-10K-3419', 'RJ-05K-3042');
    `);

    // Record migration in the same transaction
    await conn.query("INSERT IGNORE INTO m_schema_migrations (id, applied_at) VALUES ('seed_initial_participants_v1', NOW());");

    await conn.commit();
    console.log(`[DB] Seeded initial participant & timing records atomically in MySQL.`);
  } catch (err) {
    await conn.rollback();
    console.error("[DB Atomic Seed Error]:", err);
    throw err;
  } finally {
    conn.release();
  }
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
