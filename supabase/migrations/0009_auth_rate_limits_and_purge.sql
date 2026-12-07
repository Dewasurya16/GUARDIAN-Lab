-- =============================================================================
-- GUARDIANS Super App: Migration 0009
-- Shared rate limits for the auth routes, and scheduled clean-up of spent codes
-- (docs/plans/2026-12-07-auth-otp-mfa-plan.md, steps 20 and 21).
--
-- Part 1 and part 2 are separate transactions on purpose: if this project refuses the pg_cron
-- extension, part 2 fails alone and the rate limits from part 1 stay in place.
-- Safe to run more than once.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Part 1: rate limit counters
-- ---------------------------------------------------------------------------
BEGIN;

-- One row per bucket per fixed window. bucket_key is "<limiter>:<sha256 of the key>", so the table
-- never holds an email address or an IP address in readable form.
CREATE TABLE IF NOT EXISTS public.auth_rate_limits (
  bucket_key   TEXT NOT NULL CHECK (char_length(bucket_key) BETWEEN 1 AND 200),
  window_start TIMESTAMPTZ NOT NULL,
  hit_count    INTEGER NOT NULL DEFAULT 0 CHECK (hit_count >= 0),
  PRIMARY KEY (bucket_key, window_start)
);

CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_window_start
  ON public.auth_rate_limits (window_start);

ALTER TABLE public.auth_rate_limits ENABLE ROW LEVEL SECURITY;

-- Same Supabase default-privilege trap as migration 0008: revoke from anon and authenticated by name.
REVOKE ALL ON TABLE public.auth_rate_limits FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.auth_rate_limits TO service_role;

-- Counts one hit and returns the window's total, in one atomic statement: parallel requests from
-- several server instances all land on the same row, so none of them can slip past the limit.
-- The app compares the total with its limit. Fixed windows allow at most twice the limit across a
-- window boundary, which is acceptable for these limits.
CREATE OR REPLACE FUNCTION public.hit_auth_rate_limit(
  p_key TEXT,
  p_window_seconds INTEGER
)
RETURNS TABLE (hit_count INTEGER, retry_after_seconds INTEGER)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_window_start TIMESTAMPTZ;
  v_hits INTEGER;
BEGIN
  IF p_window_seconds IS NULL OR p_window_seconds < 1 OR p_window_seconds > 86400 THEN
    RAISE EXCEPTION 'p_window_seconds must be between 1 and 86400';
  END IF;

  v_window_start := to_timestamp(floor(extract(epoch FROM now()) / p_window_seconds) * p_window_seconds);

  INSERT INTO public.auth_rate_limits AS r (bucket_key, window_start, hit_count)
  VALUES (p_key, v_window_start, 1)
  ON CONFLICT (bucket_key, window_start) DO UPDATE SET hit_count = r.hit_count + 1
  RETURNING r.hit_count INTO v_hits;

  RETURN QUERY SELECT
    v_hits,
    GREATEST(1, ceil(extract(epoch FROM (v_window_start + make_interval(secs => p_window_seconds) - now())))::INTEGER);
END;
$$;

REVOKE ALL ON FUNCTION public.hit_auth_rate_limit(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hit_auth_rate_limit(TEXT, INTEGER) TO service_role;

COMMIT;

-- ---------------------------------------------------------------------------
-- Part 2: hourly clean-up with pg_cron
-- ---------------------------------------------------------------------------
BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

-- cron.schedule replaces an existing job with the same name, so re-running keeps one job.
-- A day of margin: a code past expiry is already useless, and the newest one still drives the resend cooldown.
SELECT cron.schedule(
  'guardians-purge-auth-codes',
  '17 * * * *',
  $job$
    DELETE FROM public.auth_otp_codes WHERE expires_at < now() - interval '1 day';
    DELETE FROM public.auth_rate_limits WHERE window_start < now() - interval '1 day';
  $job$
);

COMMIT;
