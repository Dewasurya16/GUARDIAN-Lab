-- =============================================================================
-- GUARDIANS Super App: Migration 0007
-- Role-scoped reads (docs/specs/2026-12-06-role-access-spec.md, R1-R3).
-- Analysts read only their own scan history, audit entries and cases; admins read all.
-- The app filters the same way in its queries; this is the second layer, so a bug in a route
-- or a direct PostgREST call with an analyst token cannot widen the read.
-- Server code that needs team-wide counts (Command Center, worker, Telegram, MCP tokens) uses
-- the service role, which bypasses RLS by design.
-- Policies only: no table or data change. Safe to run more than once.
-- =============================================================================

BEGIN;

-- scan_jobs: own rows or admin. Rows without requested_by (system or worker) are admin-only.
DROP POLICY IF EXISTS scan_jobs_select_analysts ON public.scan_jobs;
DROP POLICY IF EXISTS scan_jobs_select_own_or_admin ON public.scan_jobs;
CREATE POLICY scan_jobs_select_own_or_admin
  ON public.scan_jobs FOR SELECT
  TO authenticated
  USING (
    public.is_active_analyst()
    AND (requested_by = auth.uid() OR public.is_admin())
  );

-- audit_logs: own actions or admin.
DROP POLICY IF EXISTS audit_logs_select_analysts ON public.audit_logs;
DROP POLICY IF EXISTS audit_logs_select_own_or_admin ON public.audit_logs;
CREATE POLICY audit_logs_select_own_or_admin
  ON public.audit_logs FOR SELECT
  TO authenticated
  USING (
    public.is_active_analyst()
    AND (actor_id = auth.uid() OR public.is_admin())
  );

-- incidents (cases): opened by the analyst, holding one of their scans, or admin.
DROP POLICY IF EXISTS incidents_select_analysts ON public.incidents;
DROP POLICY IF EXISTS incidents_select_own_or_admin ON public.incidents;
CREATE POLICY incidents_select_own_or_admin
  ON public.incidents FOR SELECT
  TO authenticated
  USING (
    public.is_active_analyst()
    AND (
      public.is_admin()
      OR created_by = auth.uid()
      OR EXISTS (
        SELECT 1 FROM public.scan_jobs sj
        WHERE sj.incident_id = incidents.id AND sj.requested_by = auth.uid()
      )
    )
  );

-- The EXISTS above and the history page both filter scan_jobs by requested_by.
CREATE INDEX IF NOT EXISTS idx_scan_jobs_requested_by_created_at
  ON public.scan_jobs (requested_by, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id_created_at
  ON public.audit_logs (actor_id, created_at DESC);

COMMIT;
