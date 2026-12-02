-- ============================================================================
-- GUARDIANS Super App — Replace network_anomaly enum value with hardening
-- Migration: 0002_rename_network_anomaly_to_hardening.sql
-- Safe & idempotent for both fresh and existing databases.
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_enum AS e
    JOIN pg_type AS t ON t.oid = e.enumtypid
    JOIN pg_namespace AS n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public'
      AND t.typname = 'security_module'
      AND e.enumlabel = 'network_anomaly'
  ) THEN
    ALTER TYPE public.security_module RENAME VALUE 'network_anomaly' TO 'hardening';
  END IF;
END
$$;
