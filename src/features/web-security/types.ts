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

// ============================================================================
// Unified Web Security Suite Contracts (Passive Scanner + Threat Intelligence)
// ============================================================================

export type FindingRiskLevel = "Critical" | "High" | "Medium" | "Low" | "Info";

export type ThreatReputationStatus = "Aman" | "Mencurigakan" | "Berbahaya";

export type ThreatIndicatorKind = "url" | "domain" | "ip" | "md5" | "sha256";

export type WebScanType = "website" | "threat";

export interface WebRemediationSnippets {
  nginx: string;
  apache: string;
  nextjs: string;
  summaryNotes: string[];
}

export interface DetailedWebFinding {
  id: string;
  title: string;
  category:
    | "tls"
    | "headers"
    | "exposure"
    | "cookies_cors"
    | "email_auth"
    | "html"
    | "reputation";
  severity: FindingRiskLevel;
  summary: string;
  technicalDetail: string;
  evidence: string;
  remediation: string;
  owaspTop10?: string;
  owaspAsvs?: string;
  cweId?: string;
  wstgId?: string;
}

export interface TlsCipherAudit {
  strength: "strong" | "weak" | "unknown";
  hasForwardSecrecy: boolean;
  isAead: boolean;
  warnings: string[];
  note: string;
}

export interface CspDirectiveAudit {
  present: boolean;
  missingHardeningDirectives: string[];
  note: string;
}

export interface DeprecatedHeaderFinding {
  header: string;
  value: string;
  reason: string;
  recommendation: string;
}

export interface OwaspCompliancePillar {
  id: "a02_crypto" | "a05_misconfig" | "a08_integrity" | "asvs_v3_session" | "a10_ssrf_guard";
  code: string;
  title: string;
  standardRef: string;
  passed: number;
  total: number;
  percent: number;
  status: "pass" | "warn" | "fail";
  summary: string;
}

export interface OwaspComplianceSummary {
  overallPercent: number;
  pillars: OwaspCompliancePillar[];
  standardsReferenced: string[];
  passiveScopeCovered: string[];
  passiveScopeOutOfScope: string[];
  scopeDisclaimer: string;
}

export interface HtmlSecurityAudit {
  inspected: boolean;
  bytesRead: number;
  mixedContentUrls: string[];
  insecureFormActions: string[];
  externalScriptsWithoutSri: string[];
  unsafeBlankLinks?: string[];
  metaGenerator: string | null;
}

export interface BrowserIsolationAndCacheAudit {
  coop: string | null;
  corp: string | null;
  coep: string | null;
  cacheControl: string | null;
  sensitiveCacheWarning: boolean;
  isolationScore: number;
  note: string;
}

export interface DnsCaaAudit {
  domainChecked: string | null;
  present: boolean;
  issuers: string[];
  status: "pass" | "info";
  note: string;
}

export interface HttpToHttpsRedirectCheck {
  checked: boolean;
  enforcesHttps: boolean;
  status: "enforced" | "not_enforced" | "unreachable" | "not_applicable";
  httpStatus: number | null;
  redirectLocation: string | null;
  note: string;
}

export interface CategoryScoreItem {
  id: "tls" | "headers" | "cookies_cors" | "html" | "email_auth";
  label: string;
  score: number;
  status: "pass" | "warn" | "fail";
}

export interface PublicFileExposureCheck {
  path: string;
  checkedUrl: string;
  found: boolean;
  httpStatus: number | null;
  summary: string;
  preview: string | null;
}

export interface DetectedTechnology {
  name: string;
  sourceHeader: string;
  rawValue: string;
  exposureRisk: "Low" | "Info";
}

export interface CookiePrefixScopeFinding {
  cookieName: string;
  issues: string[];
}

export interface CookieSecurityCheck {
  name: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite: string | null;
  isSessionCookie?: boolean;
  issues: string[];
  status: "pass" | "warn" | "fail";
}

export interface CorsConfigurationAudit {
  allowOrigin: string | null;
  allowCredentials: boolean;
  reflectedOriginTested?: boolean;
  reflectedArbitraryOrigin?: boolean;
  allowsNullOrigin?: boolean;
  varyOrigin?: boolean;
  missingVaryOrigin?: boolean;
  status: "pass" | "warn" | "fail";
  note: string;
}

export interface EmailAuthPosture {
  domainChecked: string | null;
  spf: {
    present: boolean;
    record: string | null;
    status: "pass" | "warn" | "fail";
    note: string;
  };
  dmarc: {
    present: boolean;
    record: string | null;
    policy: string | null;
    status: "pass" | "warn" | "fail";
    note: string;
  };
}

export interface RedirectHop {
  hop: number;
  url: string;
  statusCode: number | null;
  location: string | null;
  durationMs: number;
  protocolDowngrade: boolean;
  crossDomainJump: boolean;
  blockedBySsrf?: boolean;
  note?: string;
}

export interface RedirectTraceSummary {
  traced: boolean;
  startUrl: string;
  finalUrl: string;
  totalHops: number;
  hasProtocolDowngrade: boolean;
  hasCrossDomainJump: boolean;
  hasRedirectLoop: boolean;
  usesUrlShortener: boolean;
  blockedBySsrf: boolean;
  blockReason?: string;
  hops: RedirectHop[];
}

export interface ThreatIndicatorItem {
  id: string;
  category: "redirect" | "heuristics" | "dns_whois" | "threat_feed" | "hash";
  severity: FindingRiskLevel;
  title: string;
  detail: string;
}

export interface ThreatFeedProviderResult {
  provider: "VirusTotal" | "Google Safe Browsing";
  mode: "live_api" | "demo_local_heuristic";
  queried: boolean;
  flagged: boolean;
  verdictSummary: string;
  stats?: {
    malicious: number;
    suspicious: number;
    harmless: number;
    undetected?: number;
  };
  threatTypes?: string[];
  error?: string;
}

export interface ThreatIntelReport {
  indicator: string;
  normalizedTarget: string;
  indicatorKind: ThreatIndicatorKind;
  reputationStatus: ThreatReputationStatus;
  riskScore: number;
  demoFallbackActive: boolean;
  demoFallbackNotice: string | null;
  indicators: ThreatIndicatorItem[];
  redirectTrace: RedirectTraceSummary | null;
  dns: {
    a: string[];
    aaaa: string[];
    mx: string[];
    txt: string[];
  } | null;
  whoisRdap: {
    registrar: string | null;
    registrationDate: string | null;
    expirationDate: string | null;
    domainAgeDays: number | null;
    statuses: string[];
  } | null;
  threatFeeds: ThreatFeedProviderResult[];
  scannedAt: string;
}

export interface BulkThreatCheckItem {
  indicator: string;
  status: "ok" | "blocked" | "error";
  errorMessage?: string;
  report?: ThreatIntelReport;
}

export interface BulkThreatBatchReport {
  items: BulkThreatCheckItem[];
  summary: {
    total: number;
    aman: number;
    mencurigakan: number;
    berbahaya: number;
    blockedOrError: number;
  };
  scannedAt: string;
}

export interface UnifiedWebSecurityScanBundle {
  scanType: WebScanType;
  targetLabel: string;
  scannedAt: string;
  websiteReport?: import("@/lib/tools/web-security").WebSecurityScanReport;
  threatIntel?: ThreatIntelReport;
  threatBatch?: BulkThreatBatchReport;
  fixSnippets?: WebRemediationSnippets;
}

export interface RecentWebScanEntry {
  id: string;
  scanType: WebScanType;
  targetLabel: string;
  badgeText: string;
  statusTone: "safe" | "warn" | "danger";
  scoreLabel: string;
  numericScore?: number;
  scannedAt: string;
  bundle: UnifiedWebSecurityScanBundle;
}
