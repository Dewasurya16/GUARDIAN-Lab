import { checkDomain } from "@/features/qr-phishing/lookalike";
import type { QrLinkReport, QrSourceResult } from "@/features/qr-phishing/types";
import type { ThreatFeedProviderResult, ThreatIntelReport } from "@/features/web-security/types";
import { runThreatIntelligenceCheck } from "@/lib/tools/web-threat-intel";
import type { IocVerdict } from "@/lib/schemas/security";

const URLHAUS_TIMEOUT_MS = 6_000;
const CONFIRMED_THREAT_SCORE = 80;
// A look-alike name is strong evidence but not proof, so it stops short of "malicious".
const IMITATION_SCORE = 70;

export interface InspectQrDependencies {
  threatCheck?: (url: string) => Promise<ThreatIntelReport>;
  urlhausLookup?: (urls: string[]) => Promise<QrSourceResult>;
  /** Domains the team knows to be genuine. */
  officialDomains?: string[];
}

/** Looks up the exact links, not the host: shared hosts would otherwise be false positives. */
async function lookupUrlhaus(urls: string[]): Promise<QrSourceResult> {
  const name = "URLhaus (abuse.ch)";
  const authKey = process.env.ABUSECH_AUTH_KEY?.trim();
  if (!authKey) {
    return { name, status: "inactive", detail: "ABUSECH_AUTH_KEY belum diisi." };
  }
  try {
    for (const url of urls) {
      const response = await fetch("https://urlhaus-api.abuse.ch/v1/url/", {
        method: "POST",
        headers: { "Auth-Key": authKey, "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ url }).toString(),
        signal: AbortSignal.timeout(URLHAUS_TIMEOUT_MS),
      });
      if (!response.ok) {
        return { name, status: "error", detail: `URLhaus menjawab HTTP ${response.status}.` };
      }
      const body = (await response.json()) as {
        query_status?: string;
        threat?: string;
        url_status?: string;
      };
      if (body.query_status === "ok") {
        return {
          name,
          status: "flagged",
          detail: `Tautan terdaftar sebagai ${body.threat ?? "ancaman"} (status: ${body.url_status ?? "tidak diketahui"}).`,
        };
      }
      if (body.query_status !== "no_results") {
        return { name, status: "error", detail: `URLhaus: ${body.query_status ?? "jawaban tidak dikenal"}.` };
      }
    }
    return { name, status: "no_record", detail: "Tidak ada di daftar tautan malware URLhaus." };
  } catch {
    return { name, status: "error", detail: "URLhaus tidak dapat dihubungi." };
  }
}

function toSource(feed: ThreatFeedProviderResult): QrSourceResult {
  const name = feed.provider;
  // The shared engine substitutes a local guess when a key is missing; here that is not evidence.
  if (feed.mode !== "live_api") {
    return { name, status: "inactive", detail: "API key belum diisi, sumber ini tidak dipakai." };
  }
  if (feed.error) return { name, status: "error", detail: feed.verdictSummary };
  if (feed.flagged) return { name, status: "flagged", detail: feed.verdictSummary };
  const stats = feed.stats;
  if (stats && stats.malicious + stats.suspicious + stats.harmless + (stats.undetected ?? 0) === 0) {
    return { name, status: "no_record", detail: "Tautan ini belum pernah dianalisis." };
  }
  return { name, status: "clean", detail: feed.verdictSummary };
}

function findImitation(urls: string[], officialDomains: string[]) {
  for (const url of urls) {
    const check = checkDomain(url, officialDomains);
    if (check?.status === "imitation") return check;
  }
  return null;
}

function decideVerdict(report: ThreatIntelReport, sources: QrSourceResult[]): IocVerdict {
  if (sources.some((source) => source.status === "flagged")) return "malicious";
  if (report.reputationStatus === "Berbahaya") return "malicious";
  if (report.reputationStatus === "Mencurigakan") return "suspicious";
  // "No findings" is only meaningful when a live source actually evaluated the link.
  return sources.some((source) => source.status === "clean") ? "benign" : "unknown";
}

export async function inspectQrLink(
  url: string,
  deps: InspectQrDependencies = {},
): Promise<QrLinkReport> {
  const threatCheck =
    deps.threatCheck ?? ((target: string) => runThreatIntelligenceCheck({ indicator: target }));
  const report = await threatCheck(url);
  const finalUrl = report.normalizedTarget;
  const urlhaus = await (deps.urlhausLookup ?? lookupUrlhaus)(
    Array.from(new Set([finalUrl, url])),
  );
  const sources = [...report.threatFeeds.map(toSource), urlhaus];
  const confirmed = sources.some((source) => source.status === "flagged");

  const imitation = findImitation([url, finalUrl], deps.officialDomains ?? []);
  const verdict = decideVerdict(report, sources);
  const score = confirmed ? Math.max(CONFIRMED_THREAT_SCORE, report.riskScore) : report.riskScore;
  const findings: QrLinkReport["findings"] = report.indicators
    .filter((item) => item.id !== "threat-clean-baseline")
    .map(({ id, severity, title, detail }) => ({ id, severity, title, detail }));
  if (imitation) {
    findings.unshift({
      id: "qr-domain-imitation",
      severity: "High",
      title: `Diduga meniru ${imitation.official}`,
      detail: imitation.reason,
    });
  }

  return {
    inputUrl: url,
    finalUrl,
    verdict: imitation && verdict !== "malicious" ? "suspicious" : verdict,
    riskScore: imitation ? Math.max(IMITATION_SCORE, score) : score,
    findings,
    redirects: (report.redirectTrace?.hops ?? []).map((hop) => ({
      url: hop.url,
      statusCode: hop.statusCode,
      blocked: Boolean(hop.blockedBySsrf),
    })),
    domainAgeDays: report.whoisRdap?.domainAgeDays ?? null,
    registrar: report.whoisRdap?.registrar ?? null,
    sources,
    scannedAt: report.scannedAt,
  };
}
