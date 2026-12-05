-- =============================================================================
-- GUARDIANS Super App: Migration 0005
-- Scan history no longer belongs to an incident.
-- 0001 made scan_jobs.incident_id NOT NULL with ON DELETE CASCADE, so every scan
-- saved without an incident (QR, standalone malware/OS hardening scans) was
-- rejected, and deleting an incident would have deleted its scan history.
-- Schema only: existing rows keep their incident_id.
-- =============================================================================

ALTER TABLE public.scan_jobs ALTER COLUMN incident_id DROP NOT NULL;

ALTER TABLE public.scan_jobs DROP CONSTRAINT IF EXISTS scan_jobs_incident_id_fkey;

ALTER TABLE public.scan_jobs
  ADD CONSTRAINT scan_jobs_incident_id_fkey
  FOREIGN KEY (incident_id) REFERENCES public.incidents (id) ON DELETE SET NULL;
