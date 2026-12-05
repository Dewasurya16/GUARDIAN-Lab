-- =============================================================================
-- GUARDIANS Super App: Migration 0006
-- Cases reuse public.incidents. Findings are grouped by a normalized indicator
-- (registrable domain, lower-case sha256, or host:<hostname>).
-- The partial unique index guarantees one active case per indicator even when
-- two scans finish at the same moment; resolved and false_positive cases do
-- not block a new case for the same indicator.
-- Schema only: existing incidents keep indicator NULL and are not affected.
-- =============================================================================

ALTER TABLE public.incidents ADD COLUMN IF NOT EXISTS indicator TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_incidents_active_indicator
  ON public.incidents (indicator)
  WHERE indicator IS NOT NULL AND status IN ('open', 'investigating');
