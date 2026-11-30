-- ========================================================
-- RAJASTHAN POLICE MARATHON - PRODUCTION MYSQL SCHEMA
-- Standards: m_ (Master Tables) | t_ (Transaction Tables)
-- Engine: InnoDB | Charset: utf8mb4 | Collation: utf8mb4_unicode_ci
-- ========================================================

CREATE DATABASE IF NOT EXISTS `rajasthan_police_marathon`
  DEFAULT CHARACTER SET utf8mb4
  DEFAULT COLLATE utf8mb4_unicode_ci;

USE `rajasthan_police_marathon`;

-- ========================================================
-- SECTION A: MASTER TABLES (m_)
-- ========================================================

-- 1. Master: Admin Users & Staff (अधिकारी एवं वालंटियर मास्टर)
DROP TABLE IF EXISTS `m_admin_users`;
CREATE TABLE `m_admin_users` (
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
DROP TABLE IF EXISTS `m_category_sequences`;
CREATE TABLE `m_category_sequences` (
  `category_id` VARCHAR(20) NOT NULL,
  `last_seq` INT UNSIGNED NOT NULL DEFAULT 1000,
  PRIMARY KEY (`category_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Master: Race Categories Reference (दौड़ श्रेणी मास्टर)
DROP TABLE IF EXISTS `m_race_categories`;
CREATE TABLE `m_race_categories` (
  `category_id` VARCHAR(20) NOT NULL,
  `category_name_en` VARCHAR(100) NOT NULL,
  `category_name_hi` VARCHAR(100) NOT NULL,
  `distance_km` DECIMAL(5,2) NOT NULL,
  `fee_amount` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `status` VARCHAR(20) DEFAULT 'ACTIVE',
  PRIMARY KEY (`category_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Master: Districts & Units Reference (जिला एवं यूनिट मास्टर)
DROP TABLE IF EXISTS `m_districts`;
CREATE TABLE `m_districts` (
  `district_id` VARCHAR(50) NOT NULL,
  `district_name_en` VARCHAR(100) NOT NULL,
  `district_name_hi` VARCHAR(100) NOT NULL,
  `venue_type` VARCHAR(30) DEFAULT 'district',
  `status` VARCHAR(20) DEFAULT 'ACTIVE',
  PRIMARY KEY (`district_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Master: Schema Migrations (सिस्टम वर्ज़न ट्रैकर मास्टर)
DROP TABLE IF EXISTS `m_schema_migrations`;
CREATE TABLE `m_schema_migrations` (
  `id` VARCHAR(100) NOT NULL,
  `applied_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- ========================================================
-- SECTION B: TRANSACTION TABLES (t_)
-- ========================================================

-- 6. Transaction: Participants Registration (रजिस्ट्रेशन ट्रांजैक्शन)
DROP TABLE IF EXISTS `t_participants`;
CREATE TABLE `t_participants` (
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
  KEY `idx_t_participants_physical_bib` (`physical_bib_number`),
  KEY `idx_t_participants_qr` (`qr_token`),
  KEY `idx_t_participants_category` (`category_id`),
  KEY `idx_t_participants_district` (`district_id`),
  KEY `idx_t_participants_kit` (`kit_collected`),
  KEY `idx_t_participants_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Transaction: Timing Scans (RFID चेकपॉइंट स्कैन)
DROP TABLE IF EXISTS `t_timing_scans`;
CREATE TABLE `t_timing_scans` (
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

-- 8. Transaction: OTP Codes (मोबाइल लॉगिन सत्यापन)
DROP TABLE IF EXISTS `t_otp_codes`;
CREATE TABLE `t_otp_codes` (
  `mobile` VARCHAR(15) NOT NULL,
  `code` VARCHAR(10) NOT NULL,
  `expires_at` BIGINT NOT NULL,
  `attempts` INT UNSIGNED DEFAULT 0,
  `sent_at` BIGINT NOT NULL,
  PRIMARY KEY (`mobile`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Transaction: Audit Logs (सिस्टम सुरक्षा ऑडिट ट्रेल)
DROP TABLE IF EXISTS `t_audit_logs`;
CREATE TABLE `t_audit_logs` (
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


-- ========================================================
-- SECTION C: INITIAL SEED DATA
-- ========================================================

-- 1. Sequences Seed
INSERT INTO `m_category_sequences` (`category_id`, `last_seq`) VALUES
('21k', 1000),
('10k', 1000),
('5k', 1000),
('2k', 1000)
ON DUPLICATE KEY UPDATE `last_seq` = VALUES(`last_seq`);

-- 2. Race Categories Seed
INSERT INTO `m_race_categories` (`category_id`, `category_name_en`, `category_name_hi`, `distance_km`, `fee_amount`, `status`) VALUES
('21k', 'Half Marathon (21.097 KM)', 'हाफ मैराथन (21 किमी)', 21.10, 0.00, 'ACTIVE'),
('10k', 'Police Run (10 KM)', 'पुलिस रन (10 किमी)', 10.00, 0.00, 'ACTIVE'),
('5k',  'Citizens Run / Open (5 KM)', 'सिटीजंस रन / ओपन (5 किमी)', 5.00, 0.00, 'ACTIVE'),
('2k',  'Children & Senior Citizens Run (2 KM)', 'बाल एवं वरिष्ठ नागरिक रन (2 किमी)', 2.00, 0.00, 'ACTIVE')
ON DUPLICATE KEY UPDATE `category_name_hi` = VALUES(`category_name_hi`);

-- 3. Core Admin & Volunteer Users
INSERT INTO `m_admin_users` (`id`, `username`, `password_hash`, `role`, `full_name`, `mobile`, `district_id`, `district_name`, `counter_id`, `counter_name`, `designation`, `status`, `created_at`) VALUES
('admin-phq-001', 'phq_admin', 'e22e519c23b204652fb60a17eb9fd7240c3132e48aa1c2fd695d7bb54c9da2c1', 'SUPER_ADMIN', 'Police State Nodal Officer', '7023233248', 'ALL', 'समस्त राजस्थान (PHQ)', '', '', 'Nodal Officer', 'ACTIVE', NOW()),
('vol-mwesytzg-1025', 'vol_rohan_3248', 'aa0fd805f03c38fd02fdc24363db6d273fcf1ecf41d468174fa42991912876b4', 'EXPO_VOLUNTEER', 'ROHAN', '7023233248', 'jaipur_comm', 'जयपुर पुलिस आयुक्तालय', 'counter_01', 'काउंटर-01 (21KM हाफ मैराथन - पुरुष)', 'कांस्टेबल (Constable)', 'ACTIVE', NOW())
ON DUPLICATE KEY UPDATE `status` = 'ACTIVE';

-- 4. Initial Demo Runners
INSERT INTO `t_participants` (
  `id`, `bib_number`, `full_name`, `gender`, `dob`, `mobile`, `masked_mobile`, `emergency_contact`, `emergency_relation`,
  `blood_group`, `category_id`, `category_name`, `district_id`, `district_name`, `venue_type`, `tshirt_size`,
  `certificate_id`, `qr_token`, `kit_collected`, `status`, `finish_time`, `overall_rank`, `gender_rank`, `created_at`
) VALUES
('P-2fdfdd3a', 'RJ-21K-1009', 'Madan Palsaniya', 'male', '2000-01-01', '7023233248', 'XXXXXX3248', '7627002063', 'Guardian', 'B+', '21k', '21 KM Half Marathon', 'jaipur_comm', 'Jaipur', 'jaipur', 'L', 'RJ-POL-2027-03ABE3', 'SEC-TOKEN-RJ-21K-1009', 1, 'CERT_ISSUED', '01:34:20', 5, 4, NOW()),
('P-3419', 'RJ-10K-3419', 'Vikram Singh Shekhawat', 'male', '1994-08-20', '9414012345', 'XXXXXX2345', '9414099887', 'Brother', 'O+', '10k', '10 KM Speed Challenge', 'jaipur_comm', 'Jaipur', 'jaipur', 'L', 'RPM-2027-RAJ-3419', 'SEC-TOKEN-RJ-10K-3419', 1, 'FINISHED', '00:44:10', 8, 6, NOW()),
('P-3042', 'RJ-05K-3042', 'Kavita Meena', 'female', '1998-07-14', '9414000002', 'XXXXXX0002', '9414099887', 'Guardian', 'O+', '5k', '5 KM Community Run', 'udaipur', 'Udaipur', 'district', 'N/A', 'RJ-POL-2027-3042', 'SEC-TOKEN-RJ-05K-3042', 0, 'FINISHED', NULL, 12, 5, NOW())
ON DUPLICATE KEY UPDATE `status` = VALUES(`status`);

-- 5. Initial Timing Scans for Demo Runners
INSERT INTO `t_timing_scans` (`bib_number`, `checkpoint_id`, `checkpoint_name`, `km`, `scan_time`, `elapsed_seconds`, `pace`, `speed_kmh`, `created_at`) VALUES
('RJ-21K-1009', 'start', 'Albert Hall Start Gantry', 0.0, '06:00:00 AM', 0, '0:00', 0, NOW()),
('RJ-21K-1009', 'birla_mandir', 'Birla Mandir', 2.5, '06:11:20 AM', 680, '4:26 min/km', 13.5, NOW()),
('RJ-21K-1009', 'ru_gate', 'Rajasthan University Gate', 5.0, '06:22:35 AM', 1355, '4:30 min/km', 13.3, NOW()),
('RJ-21K-1009', 'finish', 'Albert Hall Grand Finish Line', 21.097, '07:34:20 AM', 5660, '4:28 min/km', 13.4, NOW()),
('RJ-10K-3419', 'start', 'Albert Hall Start Gantry', 0.0, '06:15:00 AM', 0, '0:00', 0, NOW()),
('RJ-10K-3419', 'ru_gate', 'Rajasthan University Gate', 5.0, '06:37:30 AM', 1350, '4:30 min/km', 13.3, NOW()),
('RJ-10K-3419', 'finish', 'Albert Hall Grand Finish Line', 10.0, '06:59:10 AM', 2650, '4:24 min/km', 13.6, NOW()),
('RJ-05K-3042', 'start', 'Albert Hall Start Gantry', 0.0, '06:45:00 AM', 0, '0:00', 0, NOW()),
('RJ-05K-3042', 'finish', 'Albert Hall Grand Finish Line', 5.0, '07:12:45 AM', 1662, '5:32 min/km', 10.8, NOW());
