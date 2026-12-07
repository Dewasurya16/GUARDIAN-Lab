export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type AnalystRole = "soc_analyst" | "admin";
export type DataClassificationDb = "internal_sensitive" | "public_ioc";
export type SecurityModuleDb =
  | "osint_phishing"
  | "malware_scan"
  | "web_security"
  | "os_hardening"
  | "network_anomaly";
export type IncidentSeverityDb = "low" | "medium" | "high" | "critical";
export type IncidentStatusDb =
  | "open"
  | "triaging"
  | "investigating"
  | "awaiting_approval"
  | "contained"
  | "resolved"
  | "false_positive";
export type IocTypeDb = "ip" | "domain" | "url" | "sha256" | "email";
export type IocVerdictDb = "unknown" | "benign" | "suspicious" | "malicious";
export type ScanJobStatusDb =
  | "queued"
  | "active"
  | "completed"
  | "failed"
  | "cancelled";
export type ApprovalStatusDb = "pending" | "approved" | "rejected" | "expired";
export type AuditActorTypeDb = "user" | "agent" | "worker" | "system";

export interface Database {
  public: {
    Tables: {
      user_profiles: {
        Row: {
          id: string;
          email: string;
          full_name: string;
          role: AnalystRole;
          department: string;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email: string;
          full_name?: string;
          role?: AnalystRole;
          department?: string;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          email?: string;
          full_name?: string;
          role?: AnalystRole;
          department?: string;
          is_active?: boolean;
          updated_at?: string;
        };
        Relationships: [];
      };
      incidents: {
        Row: {
          id: string;
          code: string;
          title: string;
          description: string;
          severity: IncidentSeverityDb;
          status: IncidentStatusDb;
          data_classification: DataClassificationDb;
          source_module: SecurityModuleDb;
          assigned_to: string | null;
          created_by: string | null;
          summary: string | null;
          metadata: Json;
          created_at: string;
          updated_at: string;
          resolved_at: string | null;
          indicator: string | null;
        };
        Insert: {
          id?: string;
          code: string;
          title: string;
          description?: string;
          severity?: IncidentSeverityDb;
          status?: IncidentStatusDb;
          data_classification?: DataClassificationDb;
          source_module?: SecurityModuleDb;
          assigned_to?: string | null;
          created_by?: string | null;
          summary?: string | null;
          metadata?: Json;
          created_at?: string;
          updated_at?: string;
          resolved_at?: string | null;
          indicator?: string | null;
        };
        Update: {
          title?: string;
          description?: string;
          severity?: IncidentSeverityDb;
          status?: IncidentStatusDb;
          data_classification?: DataClassificationDb;
          source_module?: SecurityModuleDb;
          assigned_to?: string | null;
          summary?: string | null;
          metadata?: Json;
          updated_at?: string;
          resolved_at?: string | null;
          indicator?: string | null;
        };
        Relationships: [];
      };
      iocs: {
        Row: {
          id: string;
          incident_id: string;
          ioc_type: IocTypeDb;
          value: string;
          normalized_value: string;
          classification: DataClassificationDb;
          risk_score: number;
          verdict: IocVerdictDb;
          enrichment_data: Json;
          first_seen_at: string;
          last_seen_at: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          incident_id: string;
          ioc_type: IocTypeDb;
          value: string;
          normalized_value: string;
          classification?: DataClassificationDb;
          risk_score?: number;
          verdict?: IocVerdictDb;
          enrichment_data?: Json;
          first_seen_at?: string;
          last_seen_at?: string;
          created_at?: string;
        };
        Update: {
          classification?: DataClassificationDb;
          risk_score?: number;
          verdict?: IocVerdictDb;
          enrichment_data?: Json;
          last_seen_at?: string;
        };
        Relationships: [];
      };
      scan_jobs: {
        Row: {
          id: string;
          incident_id: string | null;
          ioc_id: string | null;
          queue_name: string;
          bullmq_job_id: string | null;
          module: SecurityModuleDb;
          status: ScanJobStatusDb;
          priority: number;
          payload: Json;
          result: Json | null;
          error_message: string | null;
          requested_by: string | null;
          started_at: string | null;
          completed_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          incident_id?: string | null;
          ioc_id?: string | null;
          queue_name: string;
          bullmq_job_id?: string | null;
          module: SecurityModuleDb;
          status?: ScanJobStatusDb;
          priority?: number;
          payload?: Json;
          result?: Json | null;
          error_message?: string | null;
          requested_by?: string | null;
          started_at?: string | null;
          completed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          incident_id?: string | null;
          bullmq_job_id?: string | null;
          status?: ScanJobStatusDb;
          priority?: number;
          result?: Json | null;
          error_message?: string | null;
          started_at?: string | null;
          completed_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      qr_official_domains: {
        Row: { domain: string; added_by: string; created_at: string };
        Insert: { domain: string; added_by?: string; created_at?: string };
        Update: Record<string, never>;
        Relationships: [];
      };
      auth_rate_limits: {
        Row: { bucket_key: string; window_start: string; hit_count: number };
        Insert: { bucket_key: string; window_start: string; hit_count?: number };
        Update: { bucket_key?: string; window_start?: string; hit_count?: number };
        Relationships: [];
      };
      auth_otp_codes: {
        Row: {
          id: string;
          user_id: string;
          purpose: "email_verify" | "mfa_recovery";
          code_hash: string;
          expires_at: string;
          consumed_at: string | null;
          attempt_count: number;
          ip_address: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          purpose: "email_verify" | "mfa_recovery";
          code_hash: string;
          expires_at: string;
          consumed_at?: string | null;
          attempt_count?: number;
          ip_address?: string | null;
          created_at?: string;
        };
        Update: { consumed_at?: string | null };
        Relationships: [];
      };
      auth_backup_codes: {
        Row: { id: string; user_id: string; code_hash: string; used_at: string | null; created_at: string };
        Insert: { id?: string; user_id: string; code_hash: string; used_at?: string | null; created_at?: string };
        Update: { used_at?: string | null };
        Relationships: [];
      };
      auth_mfa_recovery_requests: {
        Row: {
          id: string;
          user_id: string;
          status: "pending" | "cancelled" | "completed";
          execute_after: string;
          cancel_token_hash: string;
          requested_ip: string | null;
          requested_user_agent: string | null;
          created_at: string;
          resolved_at: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          status?: "pending" | "cancelled" | "completed";
          execute_after: string;
          cancel_token_hash: string;
          requested_ip?: string | null;
          requested_user_agent?: string | null;
          created_at?: string;
          resolved_at?: string | null;
        };
        Update: { status?: "pending" | "cancelled" | "completed"; resolved_at?: string | null };
        Relationships: [];
      };
      approvals: {
        Row: {
          id: string;
          incident_id: string;
          scan_job_id: string | null;
          action_type: string;
          action_summary: string;
          target_resource: string;
          risk_level: IncidentSeverityDb;
          status: ApprovalStatusDb;
          requested_by: string | null;
          decided_by: string | null;
          decision_reason: string | null;
          payload: Json;
          expires_at: string | null;
          decided_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          incident_id: string;
          scan_job_id?: string | null;
          action_type: string;
          action_summary: string;
          target_resource: string;
          risk_level?: IncidentSeverityDb;
          status?: ApprovalStatusDb;
          requested_by?: string | null;
          decided_by?: string | null;
          decision_reason?: string | null;
          payload?: Json;
          expires_at?: string | null;
          decided_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          status?: ApprovalStatusDb;
          decided_by?: string | null;
          decision_reason?: string | null;
          decided_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      audit_logs: {
        Row: {
          id: string;
          incident_id: string | null;
          actor_id: string | null;
          actor_type: AuditActorTypeDb;
          action: string;
          resource_type: string;
          resource_id: string | null;
          data_classification: DataClassificationDb;
          model_provider: string | null;
          model_name: string | null;
          metadata: Json;
          ip_address: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          incident_id?: string | null;
          actor_id?: string | null;
          actor_type: AuditActorTypeDb;
          action: string;
          resource_type: string;
          resource_id?: string | null;
          data_classification?: DataClassificationDb;
          model_provider?: string | null;
          model_name?: string | null;
          metadata?: Json;
          ip_address?: string | null;
          created_at?: string;
        };
        Update: never;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      current_user_role: {
        Args: Record<PropertyKey, never>;
        Returns: AnalystRole | null;
      };
      is_active_analyst: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      is_admin: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      claim_auth_otp_attempt: {
        Args: { p_user_id: string; p_purpose: string; p_max_attempts: number };
        Returns: { id: string; code_hash: string; attempt_count: number; status: string }[];
      };
      hit_auth_rate_limit: {
        Args: { p_key: string; p_window_seconds: number };
        Returns: { hit_count: number; retry_after_seconds: number }[];
      };
      peek_auth_rate_limit: {
        Args: { p_key: string; p_window_seconds: number };
        Returns: { hit_count: number; retry_after_seconds: number }[];
      };
      replace_auth_backup_codes: {
        Args: { p_user_id: string; p_hashes: string[] };
        Returns: number;
      };
      schedule_auth_mfa_recovery: {
        Args: { p_user_id: string; p_delay_seconds: number; p_cancel_token_hash: string; p_ip: string | null; p_user_agent: string | null };
        Returns: { id: string; execute_after: string }[];
      };
      complete_auth_mfa_recovery: {
        Args: { p_user_id: string };
        Returns: { id: string | null; status: string }[];
      };
    };
    Enums: {
      analyst_role: AnalystRole;
      data_classification: DataClassificationDb;
      security_module: SecurityModuleDb;
      incident_severity: IncidentSeverityDb;
      incident_status: IncidentStatusDb;
      ioc_type: IocTypeDb;
      ioc_verdict: IocVerdictDb;
      scan_job_status: ScanJobStatusDb;
      approval_status: ApprovalStatusDb;
      audit_actor_type: AuditActorTypeDb;
    };
    CompositeTypes: Record<string, never>;
  };
}
