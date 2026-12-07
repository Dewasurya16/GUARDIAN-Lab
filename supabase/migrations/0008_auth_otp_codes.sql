-- =============================================================================
-- GUARDIANS Super App: Migration 0008
-- One-time email codes for email verification and MFA recovery
-- (docs/specs/2026-12-07-auth-otp-mfa-spec.md, R2-R4, R10, section 5).
--
-- Only the server touches this table, through the service role. RLS is on with no policy, and
-- anon/authenticated lose every privilege, so no browser token can read, write or spend a code.
-- Codes are stored as HMAC-SHA256 hex, never as plain digits.
-- Safe to run more than once.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.auth_otp_codes (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  purpose       TEXT NOT NULL CHECK (purpose IN ('email_verify', 'mfa_recovery')),
  code_hash     TEXT NOT NULL CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  expires_at    TIMESTAMPTZ NOT NULL,
  consumed_at   TIMESTAMPTZ,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  ip_address    INET,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- The live code lookup (claim) and the resend cooldown (newest code, used or not).
CREATE INDEX IF NOT EXISTS idx_auth_otp_codes_live
  ON public.auth_otp_codes (user_id, purpose, created_at DESC)
  WHERE consumed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_auth_otp_codes_latest
  ON public.auth_otp_codes (user_id, purpose, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_auth_otp_codes_expires_at
  ON public.auth_otp_codes (expires_at);

ALTER TABLE public.auth_otp_codes ENABLE ROW LEVEL SECURITY;

-- Supabase's default privileges grant new public tables to anon and authenticated directly,
-- so revoking from PUBLIC alone would leave them in place.
REVOKE ALL ON TABLE public.auth_otp_codes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.auth_otp_codes TO service_role;

-- Spends one attempt on the newest live code, under a row lock, before the app compares the hash.
-- Parallel guesses queue on the lock, so the attempt limit holds however many arrive at once.
-- Expiry is judged by the database clock only, so app and database never disagree about it.
CREATE OR REPLACE FUNCTION public.claim_auth_otp_attempt(
  p_user_id UUID,
  p_purpose TEXT,
  p_max_attempts INTEGER
)
RETURNS TABLE (id UUID, code_hash TEXT, attempt_count INTEGER, status TEXT)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_row public.auth_otp_codes%ROWTYPE;
BEGIN
  SELECT c.* INTO v_row
  FROM public.auth_otp_codes AS c
  WHERE c.user_id = p_user_id
    AND c.purpose = p_purpose
    AND c.consumed_at IS NULL
  ORDER BY c.created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF v_row.expires_at <= NOW() THEN
    RETURN QUERY SELECT v_row.id, v_row.code_hash, v_row.attempt_count, 'expired'::TEXT;
    RETURN;
  END IF;

  IF v_row.attempt_count >= p_max_attempts THEN
    RETURN QUERY SELECT v_row.id, v_row.code_hash, v_row.attempt_count, 'exhausted'::TEXT;
    RETURN;
  END IF;

  UPDATE public.auth_otp_codes AS c
  SET attempt_count = c.attempt_count + 1
  WHERE c.id = v_row.id;

  RETURN QUERY SELECT v_row.id, v_row.code_hash, v_row.attempt_count + 1, 'claimed'::TEXT;
END;
$$;

-- Same default-privilege trap as the table: anon could otherwise burn another user's attempts.
REVOKE ALL ON FUNCTION public.claim_auth_otp_attempt(UUID, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_auth_otp_attempt(UUID, TEXT, INTEGER) TO service_role;

COMMIT;
