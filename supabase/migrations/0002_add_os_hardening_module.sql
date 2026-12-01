-- =============================================================================
-- GUARDIANS Super App — Migration 0002: Add OS Hardening Security Module
-- Zero-downtime enum extension (preserves existing network_anomaly rows)
-- =============================================================================

ALTER TYPE public.security_module ADD VALUE IF NOT EXISTS 'os_hardening';
