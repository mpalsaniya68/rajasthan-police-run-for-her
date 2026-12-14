-- ========================================================
-- RAJASTHAN POLICE MARATHON - PRODUCTION MYSQL SCHEMA
-- Standards: m_ (Master Tables) | t_ (Transaction Tables)
-- Engine: InnoDB | Charset: utf8mb4 | Collation: utf8mb4_unicode_ci
-- Safe Bootstrap: Idempotent & Non-Destructive (No DROP TABLE)
-- ========================================================

CREATE DATABASE IF NOT EXISTS `rajasthan_police_marathon`
  DEFAULT CHARACTER SET utf8mb4
  DEFAULT COLLATE utf8mb4_unicode_ci;

USE `rajasthan_police_marathon`;

-- ========================================================
-- SECTION A: MASTER TABLES (m_)
-- ========================================================

-- 1. Master: Admin Users & Staff (अधिकारी एवं वालंटियर मास्टर)
CREATE TABLE IF NOT EXISTS `m_admin_users` (
  `id` VARCHAR(64) NOT NULL,
  `username` VARCHAR(50) NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `role` VARCHAR(50) NOT NULL,
  `full_name` VARCHAR(120) NOT NULL,
  `mobile` VARCHAR(15) DEFAULT '',
  `designation` VARCHAR(100) DEFAULT '',
  `counter_id` VARCHAR(50) DEFAULT '',
  `counter_name` VARCHAR(100) DEFAULT '',
  `district_id` VARCHAR(50) DEFAULT 'jaipur_comm',
  `district_name` VARCHAR(100) DEFAULT 'जयपुर पुलिस आयुक्तालय',
  `plain_passcode` VARCHAR(50) DEFAULT '',
  `status` VARCHAR(20) DEFAULT 'ACTIVE',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_m_admin_username` (`username`),
  KEY `idx_m_admin_role` (`role`),
  KEY `idx_m_admin_mobile` (`mobile`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Master: Race Category Sequences (BIB नंबर काउंटर मास्टर)
CREATE TABLE IF NOT EXISTS `m_category_sequences` (
  `category_id` VARCHAR(20) NOT NULL,
  `last_seq` INT UNSIGNED NOT NULL DEFAULT 1000,
  PRIMARY KEY (`category_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Master: Race Categories Reference (दौड़ श्रेणी मास्टर)
CREATE TABLE IF NOT EXISTS `m_race_categories` (
  `category_id` VARCHAR(20) NOT NULL,
  `category_name_en` VARCHAR(100) NOT NULL,
  `category_name_hi` VARCHAR(100) NOT NULL,
  `distance_km` DECIMAL(5,2) NOT NULL,
  `fee_amount` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `status` VARCHAR(20) DEFAULT 'ACTIVE',
  PRIMARY KEY (`category_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Master: Districts & Units Reference (जिला एवं यूनिट मास्टर)
CREATE TABLE IF NOT EXISTS `m_districts` (
  `district_id` VARCHAR(50) NOT NULL,
  `district_name_en` VARCHAR(100) NOT NULL,
  `district_name_hi` VARCHAR(100) NOT NULL,
  `venue_type` VARCHAR(30) DEFAULT 'district',
  `status` VARCHAR(20) DEFAULT 'ACTIVE',
  PRIMARY KEY (`district_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Master: Schema Migrations (सिस्टम वर्ज़न ट्रैकर मास्टर)
CREATE TABLE IF NOT EXISTS `m_schema_migrations` (
  `id` VARCHAR(100) NOT NULL,
  `applied_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- ========================================================
-- SECTION B: TRANSACTION TABLES (t_)
-- ========================================================

-- 6. Transaction: Participants Registration (रजिस्ट्रेशन ट्रांजैक्शन)
CREATE TABLE IF NOT EXISTS `t_participants` (
  `id` VARCHAR(64) NOT NULL,
  `bib_number` VARCHAR(30) NOT NULL,
  `full_name` VARCHAR(120) NOT NULL,
  `gender` VARCHAR(20) NOT NULL,
  `dob` DATE NOT NULL,
  `mobile` VARCHAR(15) NOT NULL,
  `masked_mobile` VARCHAR(20) NOT NULL,
  `email` VARCHAR(150) DEFAULT '',
  `emergency_contact` VARCHAR(15) NOT NULL,
  `emergency_relation` VARCHAR(50) NOT NULL,
  `blood_group` VARCHAR(10) NOT NULL,
  `category_id` VARCHAR(20) NOT NULL,
  `category_name` VARCHAR(100) NOT NULL,
  `district_id` VARCHAR(50) NOT NULL,
  `district_name` VARCHAR(100) NOT NULL,
  `venue_type` VARCHAR(30) DEFAULT '',
  `tshirt_size` VARCHAR(10) NOT NULL,
  `id_type` VARCHAR(30) DEFAULT NULL,
  `id_last4` VARCHAR(10) DEFAULT NULL,
  `id_masked` VARCHAR(50) DEFAULT '',
  `id_raw` VARCHAR(100) DEFAULT '',
  `id_hash` VARCHAR(128) DEFAULT '',
  `institution` VARCHAR(150) DEFAULT NULL,
  `batch_id` VARCHAR(50) DEFAULT NULL,
  `certificate_id` VARCHAR(50) NOT NULL,
  `qr_token` VARCHAR(120) NOT NULL,
  `medical_condition` VARCHAR(50) DEFAULT '',
  `medical_notes` TEXT DEFAULT NULL,
  `kit_collected` TINYINT(1) DEFAULT 0,
  `kit_collected_at` DATETIME DEFAULT NULL,
  `rfid_tag_id` VARCHAR(50) DEFAULT '',
  `physical_bib_number` VARCHAR(30) DEFAULT '',
  `collected_by` VARCHAR(100) DEFAULT '',
  `fee_amount` DECIMAL(10, 2) DEFAULT 0.00,
  `payment_status` VARCHAR(30) DEFAULT 'FREE',
  `order_id` VARCHAR(64) DEFAULT '',
  `transaction_id` VARCHAR(100) DEFAULT '',
  `payment_method` VARCHAR(50) DEFAULT 'FREE_REGISTRATION',
  `paid_at` DATETIME DEFAULT NULL,
  `gate_entered` TINYINT(1) DEFAULT 0,
  `gate_entry_time` DATETIME DEFAULT NULL,
  `certificate_issued` TINYINT(1) DEFAULT 0,
  `certificate_issued_at` DATETIME DEFAULT NULL,
  `cert_template_type` VARCHAR(30) DEFAULT 'DISTRICT',
  `status` VARCHAR(30) DEFAULT 'CONFIRMED',
  `finish_time` VARCHAR(30) DEFAULT NULL,
  `overall_rank` INT UNSIGNED DEFAULT NULL,
  `gender_rank` INT UNSIGNED DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_t_participants_bib` (`bib_number`),
  UNIQUE KEY `uk_t_participants_cert` (`certificate_id`),
  KEY `idx_t_participants_mobile` (`mobile`),
  KEY `idx_t_participants_rfid` (`rfid_tag_id`),
  KEY `idx_t_participants_physical_bib` (`physical_bib_number`),
  KEY `idx_t_participants_qr` (`qr_token`),
  KEY `idx_t_participants_category` (`category_id`),
  KEY `idx_t_participants_district` (`district_id`),
  KEY `idx_t_participants_kit` (`kit_collected`),
  KEY `idx_t_participants_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Transaction: Timing Scans (RFID चेकपॉइंट स्कैन)
CREATE TABLE IF NOT EXISTS `t_timing_scans` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `bib_number` VARCHAR(30) NOT NULL,
  `checkpoint_id` VARCHAR(50) NOT NULL,
  `checkpoint_name` VARCHAR(100) NOT NULL,
  `km` DECIMAL(5, 2) NOT NULL,
  `scan_time` VARCHAR(35) NOT NULL,
  `elapsed_seconds` INT UNSIGNED NOT NULL,
  `pace` VARCHAR(20) DEFAULT NULL,
  `speed_kmh` DECIMAL(5, 2) DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_t_timing_bib` (`bib_number`),
  KEY `idx_t_timing_checkpoint` (`checkpoint_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Transaction: OTP Codes (मोबाइल लॉगिन सत्यापन - Mix Security & Audit Schema)
CREATE TABLE IF NOT EXISTS `t_otp_codes` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `mobile` VARCHAR(64) NOT NULL,
  `code` VARCHAR(64) NOT NULL,
  `expires_at` BIGINT NOT NULL,
  `attempts` INT UNSIGNED NOT NULL DEFAULT 0,
  `sent_at` BIGINT NOT NULL,
  `record_status` CHAR(1) NOT NULL DEFAULT 'C',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_t_otp_mobile` (`mobile`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Transaction: Audit Logs (सिस्टम सुरक्षा ऑडिट ट्रेल)
CREATE TABLE IF NOT EXISTS `t_audit_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `actor` VARCHAR(100) NOT NULL,
  `action` VARCHAR(100) NOT NULL,
  `details` TEXT DEFAULT NULL,
  `ip` VARCHAR(45) DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_t_audit_action` (`action`),
  KEY `idx_t_audit_actor` (`actor`),
  KEY `idx_t_audit_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9b. Master: Site Announcements / Home Popup Notice
CREATE TABLE IF NOT EXISTS `m_site_announcements` (
  `id` INT NOT NULL PRIMARY KEY,
  `is_active` TINYINT(1) NOT NULL DEFAULT 0,
  `severity` VARCHAR(20) NOT NULL DEFAULT 'info',
  `title_hi` VARCHAR(200) NOT NULL DEFAULT '',
  `title_en` VARCHAR(200) NOT NULL DEFAULT '',
  `message_hi` TEXT NOT NULL,
  `message_en` TEXT NOT NULL,
  `cta_label_hi` VARCHAR(80) NOT NULL DEFAULT '',
  `cta_label_en` VARCHAR(80) NOT NULL DEFAULT '',
  `cta_page` VARCHAR(40) NOT NULL DEFAULT '',
  `image_url` MEDIUMTEXT,
  `updated_by` VARCHAR(100) NOT NULL DEFAULT 'phq_admin',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9c. Transactional: Durable SMS Outbox Retry Queue
CREATE TABLE IF NOT EXISTS `t_sms_outbox` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `mobile` VARCHAR(20) NOT NULL,
  `message` TEXT NOT NULL,
  `template_id` VARCHAR(64) NOT NULL DEFAULT '',
  `kind` VARCHAR(40) NOT NULL DEFAULT 'general',
  `status` VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  `attempts` INT UNSIGNED NOT NULL DEFAULT 0,
  `max_attempts` INT UNSIGNED NOT NULL DEFAULT 5,
  `last_error` VARCHAR(500) DEFAULT '',
  `next_retry_at` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `sent_at` DATETIME DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_sms_outbox_status_retry` (`status`, `next_retry_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- ========================================================
-- SECTION C: COMPATIBILITY VIEWS (DIRECT QUERY ALIASES)
-- Seamlessly maps direct table queries to underlying m_/t_ tables
-- ========================================================

CREATE OR REPLACE VIEW `participants` AS SELECT * FROM `t_participants`;
CREATE OR REPLACE VIEW `admin_users` AS SELECT * FROM `m_admin_users`;
CREATE OR REPLACE VIEW `timing_scans` AS SELECT * FROM `t_timing_scans`;
CREATE OR REPLACE VIEW `category_sequences` AS SELECT * FROM `m_category_sequences`;
CREATE OR REPLACE VIEW `otp_codes` AS SELECT * FROM `t_otp_codes`;
CREATE OR REPLACE VIEW `audit_logs` AS SELECT * FROM `t_audit_logs`;
CREATE OR REPLACE VIEW `schema_migrations` AS SELECT * FROM `m_schema_migrations`;
CREATE OR REPLACE VIEW `race_categories` AS SELECT * FROM `m_race_categories`;
CREATE OR REPLACE VIEW `districts` AS SELECT * FROM `m_districts`;
CREATE OR REPLACE VIEW `site_announcements` AS SELECT * FROM `m_site_announcements`;
CREATE OR REPLACE VIEW `sms_outbox` AS SELECT * FROM `t_sms_outbox`;


-- ========================================================
-- SECTION D: NON-DESTRUCTIVE INITIAL SEED DATA
-- Safe idempotent inserts: existing rows are never overwritten
-- ========================================================

-- 1. Sequences Seed
INSERT IGNORE INTO `m_category_sequences` (`category_id`, `last_seq`) VALUES
('21k', 1000),
('10k', 1000),
('5k', 1000),
('2k', 1000);

-- 2. Race Categories Seed
INSERT IGNORE INTO `m_race_categories` (`category_id`, `category_name_en`, `category_name_hi`, `distance_km`, `fee_amount`, `status`) VALUES
('21k', 'Half Marathon (21.097 KM)', 'हाफ मैराथन (21 किमी)', 21.10, 0.00, 'ACTIVE'),
('10k', 'Police Run (10 KM)', 'पुलिस रन (10 किमी)', 10.00, 0.00, 'ACTIVE'),
('5k',  'Citizens Run / Open (5 KM)', 'सिटीजंस रन / ओपन (5 किमी)', 5.00, 0.00, 'ACTIVE'),
('2k',  'Children & Senior Citizens Run (2 KM)', 'बाल एवं वरिष्ठ नागरिक रन (2 किमी)', 2.00, 0.00, 'ACTIVE');

-- NOTE ON ADMIN CREATION:
-- Admin users and volunteers are NOT hardcoded here for security.
-- On application start, the server automatically provisions the super-admin account
-- using the secure credentials defined in your .env file:
-- ADMIN_BOOTSTRAP_USERNAME, ADMIN_BOOTSTRAP_PASSWORD, ADMIN_BOOTSTRAP_MOBILE

-- ========================================================
-- SECTION E: STANDARD COMPATIBILITY VIEWS (OPTIONAL)
-- Allows querying without table prefixes (e.g. participants -> t_participants)
-- ========================================================

CREATE OR REPLACE VIEW `participants` AS SELECT * FROM `t_participants`;
CREATE OR REPLACE VIEW `admin_users` AS SELECT * FROM `m_admin_users`;
CREATE OR REPLACE VIEW `timing_scans` AS SELECT * FROM `t_timing_scans`;
CREATE OR REPLACE VIEW `category_sequences` AS SELECT * FROM `m_category_sequences`;
CREATE OR REPLACE VIEW `otp_codes` AS SELECT * FROM `t_otp_codes`;
CREATE OR REPLACE VIEW `audit_logs` AS SELECT * FROM `t_audit_logs`;
CREATE OR REPLACE VIEW `schema_migrations` AS SELECT * FROM `m_schema_migrations`;
CREATE OR REPLACE VIEW `race_categories` AS SELECT * FROM `m_race_categories`;
CREATE OR REPLACE VIEW `districts` AS SELECT * FROM `m_districts`;
CREATE OR REPLACE VIEW `site_announcements` AS SELECT * FROM `m_site_announcements`;
CREATE OR REPLACE VIEW `sms_outbox` AS SELECT * FROM `t_sms_outbox`;
