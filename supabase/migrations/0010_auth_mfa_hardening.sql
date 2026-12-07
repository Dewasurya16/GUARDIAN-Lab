-- =============================================================================
-- GUARDIANS Super App: Migration 0010
-- MFA hardening: one-time backup codes, delayed email recovery, and a read-only
-- rate limit peek for the TOTP failure lock
-- (docs/specs/2026-12-07-auth-mfa-hardening-spec.md, section 5).
--
-- Same rules as 0008/0009: RLS on with no policy, anon/authenticated revoked by name,
-- only service_role touches these objects. Safe to run more than once.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- Backup codes. Stored as HMAC-SHA256 hex of "backup:<user>:<code>", never as plain text.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.auth_backup_codes (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code_hash  TEXT NOT NULL CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  used_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, code_hash)
);

ALTER TABLE public.auth_backup_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.auth_backup_codes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.auth_backup_codes TO service_role;

-- One transaction, so a failure part-way never leaves a user with half a set or none at all.
CREATE OR REPLACE FUNCTION public.replace_auth_backup_codes(
  p_user_id UUID,
  p_hashes TEXT[]
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  v_count := COALESCE(array_length(p_hashes, 1), 0);
  IF v_count < 1 OR v_count > 20 THEN
    RAISE EXCEPTION 'p_hashes must hold between 1 and 20 entries';
  END IF;

  DELETE FROM public.auth_backup_codes WHERE user_id = p_user_id;

  INSERT INTO public.auth_backup_codes (user_id, code_hash)
  SELECT p_user_id, hash FROM unnest(p_hashes) AS hash;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.replace_auth_backup_codes(UUID, TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_auth_backup_codes(UUID, TEXT[]) TO service_role;

-- ---------------------------------------------------------------------------
-- Delayed email recovery requests.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.auth_mfa_recovery_requests (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status               TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'cancelled', 'completed')),
  execute_after        TIMESTAMPTZ NOT NULL,
  cancel_token_hash    TEXT NOT NULL UNIQUE CHECK (cancel_token_hash ~ '^[0-9a-f]{64}$'),
  requested_ip         INET,
  requested_user_agent TEXT CHECK (requested_user_agent IS NULL OR char_length(requested_user_agent) <= 300),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at          TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_auth_mfa_recovery_one_pending
  ON public.auth_mfa_recovery_requests (user_id)
  WHERE status = 'pending';

ALTER TABLE public.auth_mfa_recovery_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.auth_mfa_recovery_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.auth_mfa_recovery_requests TO service_role;

-- A new request replaces a pending one and restarts the clock: the owner always gets the full delay
-- to notice the newest request.
CREATE OR REPLACE FUNCTION public.schedule_auth_mfa_recovery(
  p_user_id UUID,
  p_delay_seconds INTEGER,
  p_cancel_token_hash TEXT,
  p_ip INET,
  p_user_agent TEXT
)
RETURNS TABLE (id UUID, execute_after TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
#variable_conflict use_column
BEGIN
  IF p_delay_seconds IS NULL OR p_delay_seconds < 60 OR p_delay_seconds > 604800 THEN
    RAISE EXCEPTION 'p_delay_seconds must be between 60 and 604800';
  END IF;

  UPDATE public.auth_mfa_recovery_requests AS r
  SET status = 'cancelled', resolved_at = NOW()
  WHERE r.user_id = p_user_id AND r.status = 'pending';

  RETURN QUERY
  INSERT INTO public.auth_mfa_recovery_requests AS r
    (user_id, execute_after, cancel_token_hash, requested_ip, requested_user_agent)
  VALUES
    (p_user_id, NOW() + make_interval(secs => p_delay_seconds), p_cancel_token_hash, p_ip, left(p_user_agent, 300))
  RETURNING r.id, r.execute_after;
END;
$$;

REVOKE ALL ON FUNCTION public.schedule_auth_mfa_recovery(UUID, INTEGER, TEXT, INET, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schedule_auth_mfa_recovery(UUID, INTEGER, TEXT, INET, TEXT) TO service_role;

-- Whether the delay has passed is decided by the database clock, under a row lock, so two
-- presses of the button cannot both complete it.
CREATE OR REPLACE FUNCTION public.complete_auth_mfa_recovery(p_user_id UUID)
RETURNS TABLE (id UUID, status TEXT)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_row public.auth_mfa_recovery_requests%ROWTYPE;
BEGIN
  SELECT r.* INTO v_row
  FROM public.auth_mfa_recovery_requests AS r
  WHERE r.user_id = p_user_id AND r.status = 'pending'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::UUID, 'none'::TEXT;
    RETURN;
  END IF;

  IF v_row.execute_after > NOW() THEN
    RETURN QUERY SELECT v_row.id, 'not_ready'::TEXT;
    RETURN;
  END IF;

  UPDATE public.auth_mfa_recovery_requests AS r
  SET status = 'completed', resolved_at = NOW()
  WHERE r.id = v_row.id;

  RETURN QUERY SELECT v_row.id, 'completed'::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_auth_mfa_recovery(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_auth_mfa_recovery(UUID) TO service_role;

-- ---------------------------------------------------------------------------
-- Rate limit peek: the TOTP lock must read the failure count without adding to it.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.peek_auth_rate_limit(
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
BEGIN
  IF p_window_seconds IS NULL OR p_window_seconds < 1 OR p_window_seconds > 86400 THEN
    RAISE EXCEPTION 'p_window_seconds must be between 1 and 86400';
  END IF;

  v_window_start := to_timestamp(floor(extract(epoch FROM now()) / p_window_seconds) * p_window_seconds);

  RETURN QUERY SELECT
    COALESCE((SELECT r.hit_count FROM public.auth_rate_limits AS r
              WHERE r.bucket_key = p_key AND r.window_start = v_window_start), 0),
    GREATEST(1, ceil(extract(epoch FROM (v_window_start + make_interval(secs => p_window_seconds) - now())))::INTEGER);
END;
$$;

REVOKE ALL ON FUNCTION public.peek_auth_rate_limit(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.peek_auth_rate_limit(TEXT, INTEGER) TO service_role;

COMMIT;
