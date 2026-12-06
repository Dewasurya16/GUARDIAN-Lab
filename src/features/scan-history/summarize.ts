import { parse } from "tldts";
import {
  IncidentSeveritySchema,
  IocVerdictSchema,
  SecurityModuleSchema,
  type IocVerdict,
  type SecurityModule,
} from "@/lib/schemas/security";

export type ScanSeverity = "low" | "medium" | "high" | "critical";
export type ScanSummaryModule =
  | SecurityModule
  | "qr_phishing"
  | "identity_osint"
  | "data_breach"
  | "other";

export interface ScanSummary {
  module: ScanSummaryModule;
  target: string;
  indicator: string | null;
  verdict: IocVerdict;
  severity: ScanSeverity;
  title: string;
}

export type IndicatorKind = "url" | "domain" | "sha256" | "host";

const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const CRITICAL_SCORE = 90;
const HIGH_SCORE = 70;

export function normalizeIndicator(kind: IndicatorKind, value: string): string | null {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return null;

  if (kind === "sha256") return SHA256_PATTERN.test(trimmed) ? trimmed : null;
  if (kind === "host") return `host:${trimmed}`;

  const parsed = parse(trimmed);
  if (parsed.isIp && parsed.hostname) return parsed.hostname;
  return parsed.domain ?? parsed.hostname ?? null;
}

type Json = Record<string, unknown>;

function asObject(value: unknown): Json | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Json) : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function score(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function verdictOf(value: unknown): IocVerdict {
  const parsed = IocVerdictSchema.safeParse(value);
  return parsed.success ? parsed.data : "unknown";
}

const REPUTATION_VERDICT: Record<string, IocVerdict> = {
  Berbahaya: "malicious",
  Mencurigakan: "suspicious",
  Aman: "benign",
};

// Severity rules from the spec (R3): a module's own level is kept, the score can only raise it.
function severityOf(verdict: IocVerdict, riskScore: number | null, ownLevel: unknown = null): ScanSeverity {
  const level = IncidentSeveritySchema.safeParse(ownLevel);
  const own = level.success ? level.data : null;
  if (own === "critical" || (riskScore !== null && riskScore >= CRITICAL_SCORE)) return "critical";
  if (own === "high" || verdict === "malicious" || (riskScore !== null && riskScore >= HIGH_SCORE)) return "high";
  if (own === "medium" || verdict === "suspicious") return "medium";
  return "low";
}

function build(
  module: ScanSummaryModule,
  target: string,
  indicator: string | null,
  verdict: IocVerdict,
  severity: ScanSeverity,
  title: string,
): ScanSummary {
  return { module, target, indicator, verdict, severity, title };
}

function unknownSummary(module: string, payload: Json | null): ScanSummary {
  const parsed = SecurityModuleSchema.safeParse(module);
  const target = text(payload?.target) ?? text(payload?.url) ?? text(payload?.hostname) ?? "-";
  return build(parsed.success ? parsed.data : "other", target, null, "unknown", "low", `Scan ${target}`);
}

function summarizeQr(payload: Json, qr: Json): ScanSummary {
  const target = text(qr.inputUrl) ?? text(payload.url) ?? "-";
  const landing = text(qr.finalUrl) ?? target;
  const indicator = normalizeIndicator("url", landing);
  const verdict = verdictOf(qr.verdict);
  return build("qr_phishing", target, indicator, verdict, severityOf(verdict, score(qr.riskScore)), `QR mengarah ke ${indicator ?? landing}`);
}

function summarizeMalware(report: Json): ScanSummary | null {
  const sha256 = text(report.sha256);
  if (!sha256) return null;
  const verdict = verdictOf(report.verdict);
  const target = text(report.fileName) ?? sha256;
  return build("malware_scan", target, normalizeIndicator("sha256", sha256), verdict, severityOf(verdict, score(report.riskScore)), `Berkas ${target}`);
}

function summarizeOsHardening(report: Json): ScanSummary | null {
  const hostname = text(report.hostname);
  if (!hostname) return null;
  return build("os_hardening", hostname, normalizeIndicator("host", hostname), "unknown", severityOf("unknown", null, report.riskLevel), `Audit host ${hostname}`);
}

function summarizePhishing(source: Json, fromEmail: boolean): ScanSummary | null {
  const target = text(source.target);
  const domain = text(source.domain) ?? text(source.etldPlusOne) ?? text(source.normalizedDomain) ?? target;
  if (!target || !domain) return null;
  const indicator = normalizeIndicator("domain", domain);
  const verdict = verdictOf(source.verdict);
  const title = fromEmail ? `Email phishing terkait ${indicator ?? domain}` : `Pemeriksaan ${indicator ?? domain}`;
  return build("osint_phishing", target, indicator, verdict, severityOf(verdict, score(source.riskScore)), title);
}

function summarizeWebsite(website: Json, threat: Json | null): ScanSummary | null {
  const target = text(website.targetUrl);
  if (!target) return null;
  const indicator = normalizeIndicator("url", target);
  const verdict = threat ? REPUTATION_VERDICT[String(threat.reputationStatus)] ?? "unknown" : "unknown";
  const weakGrade = website.grade === "F" || website.grade === "D";
  const severity = severityOf(verdict, threat ? score(threat.riskScore) : null, weakGrade ? "medium" : null);
  return build("web_security", target, indicator, verdict, severity, `Keamanan situs ${indicator ?? target}`);
}

function summarizeThreat(threat: Json): ScanSummary | null {
  const target = text(threat.target);
  if (!target) return null;
  const kind: IndicatorKind = threat.indicatorKind === "sha256" ? "sha256" : "url";
  const indicator = normalizeIndicator(kind, target);
  const verdict = REPUTATION_VERDICT[String(threat.reputationStatus)] ?? "unknown";
  return build("web_security", target, indicator, verdict, severityOf(verdict, score(threat.riskScore)), `Reputasi ${indicator ?? target}`);
}

function summarizeThreatBatch(batch: Json): ScanSummary | null {
  const total = score(batch.total);
  if (total === null || total <= 0) return null;
  const malicious = score(batch.malicious) ?? 0;
  const suspicious = score(batch.suspicious) ?? 0;
  const highestRisk = score(batch.highestRiskScore);
  const statusVerdict = REPUTATION_VERDICT[String(batch.reputationStatus)];
  const verdict: IocVerdict =
    statusVerdict ?? (malicious > 0 ? "malicious" : suspicious > 0 ? "suspicious" : "benign");
  const severity = severityOf(verdict, highestRisk);
  const detail = malicious > 0
    ? ` (${malicious} berbahaya)`
    : suspicious > 0
      ? ` (${suspicious} mencurigakan)`
      : "";
  return build(
    "web_security",
    `Cek Massal (${total} indikator)`,
    null,
    verdict,
    severity,
    `Cek Massal ${total} indikator${detail}`,
  );
}

function summarizeIdentity(payload: Json, report: Json): ScanSummary | null {
  const target = text(report.target) ?? text(payload.target);
  if (!target) return null;
  const trust = asObject(report.trust);
  const trustVerdict = text(trust?.verdict);
  const risks = asObject(trust?.risks);
  const scamScore = score(asObject(risks?.scam)?.score);
  const botScore = score(asObject(risks?.bot)?.score);
  const topRisk =
    scamScore !== null && botScore !== null
      ? Math.max(scamScore, botScore)
      : scamScore ?? botScore;

  let verdict: IocVerdict = "unknown";
  if (trustVerdict === "scam_indication") verdict = "malicious";
  else if (trustVerdict === "bot_indication" || trustVerdict === "needs_review") verdict = "suspicious";
  else if (trustVerdict === "valid") verdict = "benign";

  return build(
    "identity_osint",
    target,
    null,
    verdict,
    severityOf(verdict, topRisk),
    `OSINT Identitas: ${target}`,
  );
}

function summarizeDataBreach(payload: Json, report: Json): ScanSummary | null {
  const domain = text(report.domain) ?? text(payload.domain);
  if (!domain) return null;
  const demo = report.demo === true;
  const counts = asObject(report.counts);
  const kritis = score(counts?.kritis) ?? 0;
  const tinggi = score(counts?.tinggi) ?? 0;
  const sedang = score(counts?.sedang) ?? 0;
  const rendah = score(counts?.rendah) ?? 0;
  const sources = Array.isArray(report.sources) ? report.sources : [];
  const lunarRecords = sources.reduce<number>((sum, item) => {
    const src = asObject(item);
    if (src?.id === "lunar_infostealer" && src.status === "berhasil") {
      return sum + (score(src.records) ?? 0);
    }
    return sum;
  }, 0);

  let severity: ScanSeverity = "low";
  if (kritis > 0) severity = "critical";
  else if (tinggi > 0) severity = "high";
  else if (sedang > 0 || lunarRecords > 0) severity = "medium";

  let verdict: IocVerdict = "unknown";
  if (kritis > 0 || tinggi > 0) verdict = "malicious";
  else if (sedang > 0 || rendah > 0 || lunarRecords > 0) verdict = "suspicious";
  else if (report.complete === true) verdict = "benign";

  const indicator = demo ? null : normalizeIndicator("domain", domain);
  const title = demo ? `Data Breach (Contoh) ${domain}` : `Data Breach ${domain}`;
  return build("data_breach", domain, indicator, verdict, severity, title);
}

function summarizeKnown(module: string, payload: Json, result: Json): ScanSummary | null {
  const report = asObject(result.report);
  const qr = asObject(result.qrReport);
  if (qr && payload.scanType === "qr_link") return summarizeQr(payload, qr);

  const identityReport = asObject(result.identityReport);
  if (identityReport && payload.scanType === "identity_osint") {
    return summarizeIdentity(payload, identityReport);
  }

  const breachReport = asObject(result.breachReport);
  if (breachReport && payload.scanType === "data_breach") {
    return summarizeDataBreach(payload, breachReport);
  }

  switch (module) {
    case "malware_scan":
      return report ? summarizeMalware(report) : null;
    case "os_hardening":
      return report ? summarizeOsHardening(report) : null;
    case "osint_phishing": {
      if (identityReport) return summarizeIdentity(payload, identityReport);
      if (breachReport) return summarizeDataBreach(payload, breachReport);
      const page = asObject(result.phishing);
      if (page) return summarizePhishing(page, page.mode === "email");
      const queued = asObject(result.osint);
      return queued ? summarizePhishing(queued, false) : null;
    }
    case "web_security": {
      const batchSummary = asObject(result.threatBatchSummary);
      if (batchSummary) return summarizeThreatBatch(batchSummary);
      const website = asObject(result.website) ?? report;
      const threat = asObject(result.threat);
      if (website) return summarizeWebsite(website, threat);
      return threat ? summarizeThreat(threat) : null;
    }
    default:
      return null;
  }
}

/** Never throws: rows from older app versions or unknown modules fall back to a neutral summary. */
export function summarizeScanJob(job: { module: string; payload: unknown; result: unknown }): ScanSummary {
  const payload = asObject(job.payload);
  const result = asObject(job.result);
  try {
    const known = result ? summarizeKnown(job.module, payload ?? {}, result) : null;
    return known ?? unknownSummary(job.module, payload);
  } catch {
    return unknownSummary(job.module, payload);
  }
}
