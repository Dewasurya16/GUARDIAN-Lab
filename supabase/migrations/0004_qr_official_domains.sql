-- ============================================================================
-- 0004_qr_official_domains.sql
-- ----------------------------------------------------------------------------
-- Team-wide list of genuine domains used by the QR phishing scanner to spot
-- imitations. Adds one new table only; existing tables are not touched.
-- Safe to run more than once. Requires public.is_active_analyst() and
-- public.is_admin() from 0001_init_cybersec.sql.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.qr_official_domains (
  domain     TEXT PRIMARY KEY
             CHECK (domain = lower(domain) AND char_length(domain) BETWEEN 4 AND 253 AND position('.' IN domain) > 1),
  added_by   UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.qr_official_domains ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.qr_official_domains FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.qr_official_domains TO authenticated;
GRANT ALL ON public.qr_official_domains TO service_role;

DROP POLICY IF EXISTS qr_official_domains_select_analysts ON public.qr_official_domains;
CREATE POLICY qr_official_domains_select_analysts
  ON public.qr_official_domains FOR SELECT
  TO authenticated
  USING (public.is_active_analyst());

DROP POLICY IF EXISTS qr_official_domains_insert_own ON public.qr_official_domains;
CREATE POLICY qr_official_domains_insert_own
  ON public.qr_official_domains FOR INSERT
  TO authenticated
  WITH CHECK (public.is_active_analyst() AND added_by = auth.uid());

DROP POLICY IF EXISTS qr_official_domains_delete_own_or_admin ON public.qr_official_domains;
CREATE POLICY qr_official_domains_delete_own_or_admin
  ON public.qr_official_domains FOR DELETE
  TO authenticated
  USING (public.is_active_analyst() AND (added_by = auth.uid() OR public.is_admin()));

-- Makes the API see the new table immediately.
NOTIFY pgrst, 'reload schema';
