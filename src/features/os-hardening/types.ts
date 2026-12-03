export type OsFamily = "linux" | "windows";
export type AssetProfile = "workstation" | "server";
export type ControlStatus = "pass" | "fail" | "warn";

export type ControlCategory =
  | "ssh"
  | "kernel"
  | "firewall"
  | "auth"
  | "service"
  | "windows_policy"
  | "endpoint"
  | "logging";

export interface CisControlFinding {
  controlId: string;
  title: string;
  category: ControlCategory;
  status: ControlStatus;
  severity: "low" | "medium" | "high" | "critical";
  evidence: string;
  remediation: string;
  businessImpact: string;
  complianceRefs: string[];
  remediationCommand?: string;
}

export interface PackageVulnHit {
  packageName: string;
  version: string;
  ecosystem: string;
  vulnId: string;
  summary: string;
  aliases: string[];
  referenceUrl?: string;
}

export interface StandardComplianceCoverage {
  standard: string;
  passed: number;
  total: number;
  percent: number;
}

export interface ExecutiveBrief {
  readinessStatus: "siap_operasi" | "perlu_perbaikan" | "kritis_belum_layak";
  readinessLabel: string;
  headline: string;
  projectedScoreAfterHardening: number;
  scoreGain: number;
  topBusinessRisks: string[];
  standardsCoverage: StandardComplianceCoverage[];
}

export interface RemediationScriptBundle {
  fileName: string;
  language: "bash" | "powershell";
  controlCount: number;
  lineCount: number;
  content: string;
}

export interface ExposedPortFinding {
  port: number;
  service: string;
  risk: "low" | "medium" | "high" | "critical";
  recommendation: string;
}

export interface ForensicStartupEntry {
  location: string;
  name: string;
  command: string;
  suspicious: boolean;
  reason: string | null;
}

export interface ForensicEstablishedConnection {
  remoteAddress: string;
  remotePort: number;
  serviceHint: string;
  suspicious: boolean;
  reason: string | null;
}

export interface ForensicSecurityEventSummary {
  status: "ok" | "admin_required" | "unavailable";
  failedLogins24h: number;
  newAccounts24h: number;
  logCleared24h: number;
}

export interface HostForensicsTriage {
  collected: boolean;
  evidenceId: string;
  snapshotSha256: string;
  collectedAtUtc: string;
  suspiciousCount: number;
  startupEntries: ForensicStartupEntry[];
  localAdmins: string[];
  establishedConnections: ForensicEstablishedConnection[];
  securityEvents: ForensicSecurityEventSummary;
}

export interface OsHardeningReport {
  osFamily: OsFamily;
  assetProfile: AssetProfile;
  hostname: string;
  osVersion: string;
  complianceScore: number;
  riskLevel: "low" | "medium" | "high" | "critical";
  passedCount: number;
  failedCount: number;
  warnCount: number;
  controls: CisControlFinding[];
  cveFindings: PackageVulnHit[];
  exposedPorts: ExposedPortFinding[];
  hostForensics?: HostForensicsTriage;
  executiveBrief: ExecutiveBrief;
  remediationScript: RemediationScriptBundle;
  sourcesUsed: string[];
  requiresHitlForRemediation: true;
}
