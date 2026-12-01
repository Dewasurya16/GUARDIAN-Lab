-- ============================================================================
-- GUARDIANS Super App — Initial Cybersecurity Schema & Row-Level Security
-- Migration: 0001_init_cybersec.sql
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Domain Enums
-- ----------------------------------------------------------------------------
CREATE TYPE public.analyst_role AS ENUM ('soc_analyst', 'admin');

CREATE TYPE public.data_classification AS ENUM (
  'internal_sensitive',
  'public_ioc'
);

CREATE TYPE public.security_module AS ENUM (
  'osint_phishing',
  'malware_scan',
  'web_security',
  'network_anomaly'
);

CREATE TYPE public.incident_severity AS ENUM (
  'low',
  'medium',
  'high',
  'critical'
);

CREATE TYPE public.incident_status AS ENUM (
  'open',
  'triaging',
  'investigating',
  'awaiting_approval',
  'contained',
  'resolved',
  'false_positive'
);

CREATE TYPE public.ioc_type AS ENUM (
  'ip',
  'domain',
  'url',
  'sha256',
  'email'
);

CREATE TYPE public.ioc_verdict AS ENUM (
  'unknown',
  'benign',
  'suspicious',
  'malicious'
);

CREATE TYPE public.scan_job_status AS ENUM (
  'queued',
  'active',
  'completed',
  'failed',
  'cancelled'
);

CREATE TYPE public.approval_status AS ENUM (
  'pending',
  'approved',
  'rejected',
  'expired'
);

CREATE TYPE public.audit_actor_type AS ENUM (
  'user',
  'agent',
  'worker',
  'system'
);

-- ----------------------------------------------------------------------------
-- 2. Shared Trigger Function for updated_at
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Core Tables
-- ----------------------------------------------------------------------------

-- 3.1 Server-managed Analyst Profiles (RBAC source of truth; never trust user_metadata)
CREATE TABLE public.user_profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL DEFAULT '',
  role public.analyst_role NOT NULL DEFAULT 'soc_analyst',
  department TEXT NOT NULL DEFAULT 'SOC',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_user_profiles_updated_at
  BEFORE UPDATE ON public.user_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3.2 Security Incidents
CREATE TABLE public.incidents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  severity public.incident_severity NOT NULL DEFAULT 'medium',
  status public.incident_status NOT NULL DEFAULT 'open',
  data_classification public.data_classification NOT NULL DEFAULT 'internal_sensitive',
  source_module public.security_module NOT NULL DEFAULT 'osint_phishing',
  assigned_to UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  summary TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE INDEX idx_incidents_status_created_at
  ON public.incidents (status, created_at DESC);
CREATE INDEX idx_incidents_classification
  ON public.incidents (data_classification, created_at DESC);
CREATE INDEX idx_incidents_assigned_to
  ON public.incidents (assigned_to);

CREATE TRIGGER trg_incidents_updated_at
  BEFORE UPDATE ON public.incidents
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3.3 Indicators of Compromise (IOCs)
CREATE TABLE public.iocs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id UUID NOT NULL REFERENCES public.incidents(id) ON DELETE CASCADE,
  ioc_type public.ioc_type NOT NULL,
  value TEXT NOT NULL,
  normalized_value TEXT NOT NULL,
  classification public.data_classification NOT NULL DEFAULT 'public_ioc',
  risk_score SMALLINT NOT NULL DEFAULT 0 CHECK (risk_score >= 0 AND risk_score <= 100),
  verdict public.ioc_verdict NOT NULL DEFAULT 'unknown',
  enrichment_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_iocs_incident_type_value UNIQUE (incident_id, ioc_type, normalized_value)
);

CREATE INDEX idx_iocs_incident_id ON public.iocs (incident_id);
CREATE INDEX idx_iocs_normalized_value ON public.iocs (ioc_type, normalized_value);
CREATE INDEX idx_iocs_verdict_score ON public.iocs (verdict, risk_score DESC);

-- 3.4 Background Scan Jobs (BullMQ-backed; status/results updated exclusively by server/worker)
CREATE TABLE public.scan_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id UUID NOT NULL REFERENCES public.incidents(id) ON DELETE CASCADE,
  ioc_id UUID REFERENCES public.iocs(id) ON DELETE SET NULL,
  queue_name TEXT NOT NULL,
  bullmq_job_id TEXT UNIQUE,
  module public.security_module NOT NULL,
  status public.scan_job_status NOT NULL DEFAULT 'queued',
  priority SMALLINT NOT NULL DEFAULT 5 CHECK (priority >= 1 AND priority <= 10),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  result JSONB,
  error_message TEXT,
  requested_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_scan_jobs_incident_id ON public.scan_jobs (incident_id);
CREATE INDEX idx_scan_jobs_ioc_id ON public.scan_jobs (ioc_id);
CREATE INDEX idx_scan_jobs_status_created_at ON public.scan_jobs (status, created_at DESC);

CREATE TRIGGER trg_scan_jobs_updated_at
  BEFORE UPDATE ON public.scan_jobs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3.5 Human-in-the-Loop (HITL) Approvals
CREATE TABLE public.approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id UUID NOT NULL REFERENCES public.incidents(id) ON DELETE CASCADE,
  scan_job_id UUID REFERENCES public.scan_jobs(id) ON DELETE SET NULL,
  action_type TEXT NOT NULL,
  action_summary TEXT NOT NULL,
  target_resource TEXT NOT NULL,
  risk_level public.incident_severity NOT NULL DEFAULT 'high',
  status public.approval_status NOT NULL DEFAULT 'pending',
  requested_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  decided_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  decision_reason TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  expires_at TIMESTAMPTZ,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_approvals_incident_id ON public.approvals (incident_id);
CREATE INDEX idx_approvals_status_created_at ON public.approvals (status, created_at DESC);

CREATE TRIGGER trg_approvals_updated_at
  BEFORE UPDATE ON public.approvals
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3.6 Immutable Audit Logs (append-only, server/worker writes exclusively)
CREATE TABLE public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id UUID REFERENCES public.incidents(id) ON DELETE SET NULL,
  actor_id UUID,
  actor_type public.audit_actor_type NOT NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  data_classification public.data_classification NOT NULL DEFAULT 'internal_sensitive',
  model_provider TEXT,
  model_name TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address INET,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_logs_incident_id ON public.audit_logs (incident_id, created_at DESC);
CREATE INDEX idx_audit_logs_actor_action ON public.audit_logs (actor_type, action, created_at DESC);
CREATE INDEX idx_audit_logs_created_at ON public.audit_logs (created_at DESC);

-- ----------------------------------------------------------------------------
-- 4. RBAC Helper Functions (SECURITY DEFINER)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS public.analyst_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT up.role
  FROM public.user_profiles AS up
  WHERE up.id = auth.uid()
    AND up.is_active = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_active_analyst()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_user_role() IN ('soc_analyst', 'admin');
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_user_role() = 'admin';
$$;

REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_active_analyst() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_active_analyst() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. Enable Row-Level Security & Restrict Direct Table Privileges
-- ----------------------------------------------------------------------------
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.iocs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scan_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Enforce defense-in-depth privilege revocations on server/worker-owned mutations
REVOKE INSERT, UPDATE, DELETE ON public.audit_logs FROM anon, authenticated;
REVOKE UPDATE, DELETE ON public.scan_jobs FROM anon, authenticated;
REVOKE DELETE ON public.approvals FROM anon, authenticated;

-- ----------------------------------------------------------------------------
-- 6. RLS Policies
-- ----------------------------------------------------------------------------

-- 6.1 user_profiles
CREATE POLICY user_profiles_select_own_or_admin
  ON public.user_profiles FOR SELECT
  TO authenticated
  USING (id = auth.uid() OR public.is_admin());

CREATE POLICY user_profiles_update_admin_only
  ON public.user_profiles FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 6.2 incidents
CREATE POLICY incidents_select_analysts
  ON public.incidents FOR SELECT
  TO authenticated
  USING (public.is_active_analyst());

CREATE POLICY incidents_insert_analysts
  ON public.incidents FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_analyst()
    AND (created_by IS NULL OR created_by = auth.uid())
  );

CREATE POLICY incidents_update_analysts
  ON public.incidents FOR UPDATE
  TO authenticated
  USING (public.is_active_analyst())
  WITH CHECK (public.is_active_analyst());

CREATE POLICY incidents_delete_admin_only
  ON public.incidents FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 6.3 iocs
CREATE POLICY iocs_select_analysts
  ON public.iocs FOR SELECT
  TO authenticated
  USING (public.is_active_analyst());

CREATE POLICY iocs_insert_analysts
  ON public.iocs FOR INSERT
  TO authenticated
  WITH CHECK (public.is_active_analyst());

CREATE POLICY iocs_update_analysts
  ON public.iocs FOR UPDATE
  TO authenticated
  USING (public.is_active_analyst())
  WITH CHECK (public.is_active_analyst());

CREATE POLICY iocs_delete_admin_only
  ON public.iocs FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 6.4 scan_jobs (clients can read and enqueue queued jobs only; server/worker updates status/results)
CREATE POLICY scan_jobs_select_analysts
  ON public.scan_jobs FOR SELECT
  TO authenticated
  USING (public.is_active_analyst());

CREATE POLICY scan_jobs_insert_queued_analysts
  ON public.scan_jobs FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_analyst()
    AND status = 'queued'
    AND result IS NULL
    AND error_message IS NULL
    AND requested_by = auth.uid()
  );

-- 6.5 approvals (HITL gate)
CREATE POLICY approvals_select_analysts
  ON public.approvals FOR SELECT
  TO authenticated
  USING (public.is_active_analyst());

CREATE POLICY approvals_insert_pending_analysts
  ON public.approvals FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_analyst()
    AND status = 'pending'
    AND decided_by IS NULL
    AND requested_by = auth.uid()
  );

CREATE POLICY approvals_update_decision_analysts
  ON public.approvals FOR UPDATE
  TO authenticated
  USING (
    public.is_active_analyst()
    AND status = 'pending'
  )
  WITH CHECK (
    public.is_active_analyst()
    AND decided_by = auth.uid()
    AND (
      status IN ('approved', 'rejected')
      OR (public.is_admin() AND status = 'expired')
    )
  );

-- 6.6 audit_logs (read-only for analysts; writes exclusively via service_role)
CREATE POLICY audit_logs_select_analysts
  ON public.audit_logs FOR SELECT
  TO authenticated
  USING (public.is_active_analyst());
