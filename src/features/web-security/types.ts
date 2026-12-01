import type { DataClassification, IncidentSeverity } from "@/lib/schemas/security";

export type WebScanMode = "passive_headers_tls" | "authorized_active_scan";

export interface WebSecurityScanRequest {
  incidentId: string;
  targetUrl: string;
  mode: WebScanMode;
  classification: DataClassification;
  /** Mandatory approved record ID from `public.approvals` when mode is `authorized_active_scan`. */
  approvalId?: string;
}

export interface SecurityHeaderFinding {
  header: string;
  present: boolean;
  value?: string;
  recommendation?: string;
}

export interface TlsCertificateSummary {
  valid: boolean;
  protocol?: string;
  issuer?: string;
  validFrom?: string;
  validTo?: string;
  daysUntilExpiry?: number;
}

export interface WebVulnerabilityFinding {
  id: string;
  title: string;
  severity: IncidentSeverity;
  evidenceSummary: string;
  remediation: string;
}

export interface WebSecurityScanResult {
  targetUrl: string;
  mode: WebScanMode;
  headerScore: number;
  headers: SecurityHeaderFinding[];
  tls: TlsCertificateSummary | null;
  findings: WebVulnerabilityFinding[];
  scannedAt: string;
}

export interface WebSecurityScannerPort {
  enqueueScan(request: WebSecurityScanRequest): Promise<{ jobId: string; queueName: string }>;
}
