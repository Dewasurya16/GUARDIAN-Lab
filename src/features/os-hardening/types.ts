export type OsFamily = "linux" | "windows";
export type ControlStatus = "pass" | "fail" | "warn";

export interface CisControlFinding {
  controlId: string;
  title: string;
  category: "ssh" | "kernel" | "firewall" | "auth" | "service" | "windows_policy";
  status: ControlStatus;
  severity: "low" | "medium" | "high" | "critical";
  evidence: string;
  remediation: string;
}

export interface PackageVulnHit {
  packageName: string;
  version: string;
  ecosystem: string;
  vulnId: string;
  summary: string;
  aliases: string[];
}

export interface OsHardeningReport {
  osFamily: OsFamily;
  hostname: string;
  osVersion: string;
  complianceScore: number;
  riskLevel: "low" | "medium" | "high" | "critical";
  passedCount: number;
  failedCount: number;
  warnCount: number;
  controls: CisControlFinding[];
  cveFindings: PackageVulnHit[];
  sourcesUsed: string[];
  requiresHitlForRemediation: true;
}
