-- ========================================================
-- WARNING: DESTRUCTIVE DEVELOPMENT-ONLY RESET SCRIPT
-- DO NOT RUN ON PRODUCTION SYSTEMS OR LIVE DATABASES!
-- This script unconditionally DROPS all tables and re-seeds sample records.
-- ========================================================

USE `rajasthan_police_marathon`;

-- Disable Foreign Key checks temporarily for clean drop
SET FOREIGN_KEY_CHECKS = 0;

DROP VIEW IF EXISTS `districts`;
DROP VIEW IF EXISTS `race_categories`;
DROP VIEW IF EXISTS `schema_migrations`;
DROP VIEW IF EXISTS `audit_logs`;
DROP VIEW IF EXISTS `otp_codes`;
DROP VIEW IF EXISTS `category_sequences`;
DROP VIEW IF EXISTS `timing_scans`;
DROP VIEW IF EXISTS `admin_users`;
DROP VIEW IF EXISTS `participants`;

DROP TABLE IF EXISTS `t_audit_logs`;
DROP TABLE IF EXISTS `t_otp_codes`;
DROP TABLE IF EXISTS `t_timing_scans`;
DROP TABLE IF EXISTS `t_participants`;
DROP TABLE IF EXISTS `m_schema_migrations`;
DROP TABLE IF EXISTS `m_districts`;
DROP TABLE IF EXISTS `m_race_categories`;
DROP TABLE IF EXISTS `m_category_sequences`;
DROP TABLE IF EXISTS `m_admin_users`;

SET FOREIGN_KEY_CHECKS = 1;

-- Now source the safe schema to rebuild
-- In MySQL CLI: source rajasthan_police_marathon.sql;
