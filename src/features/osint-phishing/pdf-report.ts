import type { OsintPhishingResult } from "@/features/osint-phishing/types";
import type { AiScanSummary } from "@/lib/ai/scan-summarizer";
import type { OsintExternalIntel } from "@/lib/tools/threat-intel-enrichment";

export interface PhishingReportInput {
  analysis: OsintPhishingResult;
  externalIntel?: OsintExternalIntel | null;
  aiSummary?: AiScanSummary | null;
}

export interface PdfReportSection {
  heading: string;
  lines: string[];
  monospace?: boolean;
}

export interface PdfReport {
  fileName: string;
  title: string;
  generatedAtLabel: string;
  verdict: OsintPhishingResult["verdict"];
  verdictLabel: string;
  riskScore: number;
  sections: PdfReportSection[];
}

const VERDICT_LABELS: Record<OsintPhishingResult["verdict"], string> = {
  malicious: "TERDETEKSI PHISING (MALICIOUS)",
  suspicious: "MENCURIGAKAN (SUSPICIOUS)",
  benign: "AMAN / RENDAH RISIKO (BENIGN)",
  unknown: "BELUM CUKUP BUKTI (UNKNOWN)",
};

const PUNCTUATION: Record<string, string> = {
  "‘": "'",
  "’": "'",
  "“": '"',
  "”": '"',
  "–": "-",
  "—": "-",
  "•": "-",
  "…": "...",
  "→": "->",
  "≤": "<=",
  "≥": ">=",
};

/**
 * The built-in PDF fonts only cover Latin-1. Anything else is printed as its code point,
 * which also keeps homoglyphs and bidi overrides visible to the analyst.
 */
export function toPdfSafeText(value: string): string {
  return value.replace(/[^\n\x20-\x7E\xA0-\xAC\xAE-\xFF]/gu, (char) => {
    if (char === "\t") return "  ";
    if (char === "\r") return "";
    const replacement = PUNCTUATION[char];
    if (replacement !== undefined) return replacement;
    const code = char.codePointAt(0) ?? 0;
    return `[U+${code.toString(16).toUpperCase().padStart(4, "0")}]`;
  });
}

/** PDF viewers auto-link URLs, so hostile indicators must never appear in clickable form. */
export function defangText(value: string): string {
  return value
    .replace(/\bhttp(s?):\/\//gi, "hxxp$1://")
    .replace(/\b(?:[\p{L}\p{N}_-]+\.)+\p{L}{2,}\b/gu, (host) => host.replace(/\./g, "[.]"))
    .replace(/\b(\d{1,3}\.\d{1,3}\.\d{1,3})\.(\d{1,3})\b/g, "$1[.]$2");
}

function bullets(items: string[], emptyText: string): string[] {
  return items.length > 0 ? items.map((item) => `- ${item}`) : [emptyText];
}

function describeExternalIntel(intel: OsintExternalIntel | null | undefined): string[] {
  if (!intel) return ["Intelijen eksternal tidak tersedia untuk scan ini."];
  const { virusTotal: vt, urlhaus } = intel;

  let vtLine = "VirusTotal: tidak dijalankan.";
  if (vt.error) vtLine = `VirusTotal: gagal (${defangText(vt.error)}).`;
  else if (vt.queried) {
    vtLine = vt.found
      ? `VirusTotal: ${vt.malicious} malicious, ${vt.suspicious} suspicious, ${vt.harmless} harmless.`
      : "VirusTotal: target belum ada di basis data.";
  }

  let urlhausLine = "URLhaus: tidak dijalankan.";
  if (urlhaus.error) urlhausLine = `URLhaus: gagal (${defangText(urlhaus.error)}).`;
  else if (urlhaus.queried) {
    urlhausLine = urlhaus.found
      ? `URLhaus: TERDAFTAR (${urlhaus.threat ?? "ancaman tidak disebutkan"}, status ${urlhaus.urlStatus ?? "-"}).`
      : "URLhaus: tidak terdaftar.";
  }

  return [vtLine, urlhausLine];
}

export function buildPhishingReport(input: PhishingReportInput, generatedAt: Date): PdfReport {
  const { analysis, externalIntel, aiSummary } = input;
  const email = analysis.emailAssessment;
  const optional = (label: string, value: string | null | undefined) =>
    value ? [`${label}: ${defangText(value)}`] : [];

  const sections: PdfReportSection[] = [
    {
      heading: "Target",
      lines: [
        `Target: ${defangText(analysis.target)}`,
        ...optional("Domain utama", analysis.etldPlusOne ?? analysis.normalizedDomain),
        ...(analysis.blockedBySsrfGuard
          ? [`Diblokir SSRF Guard: ${defangText(analysis.blockReason ?? "alasan tidak disebutkan")}`]
          : []),
        ...(analysis.typosquatting.isSuspected
          ? [
              `Indikasi typosquatting terhadap ${defangText(analysis.typosquatting.matchedBrand ?? "-")} (${defangText(analysis.typosquatting.signals.join(", "))})`,
            ]
          : []),
      ],
    },
  ];

  if (email) {
    sections.push({
      heading: "Identitas Email",
      lines: [
        ...optional("From", email.fromAddress),
        ...optional("Nama tampilan", email.displayName),
        ...optional("Reply-To", email.replyToAddress),
        ...optional("Return-Path", email.returnPathAddress),
        ...optional("Subjek", email.subject),
        `Reply-To tidak cocok: ${email.replyToMismatch ? "YA" : "tidak"}`,
        `Kegagalan autentikasi: ${email.authFailures.join(", ") || "tidak ada yang tercatat"}`,
        `Tautan terekstrak: ${email.extractedUrlCount}`,
        ...(email.extractedUrls ?? []).map((url) => `- ${defangText(url)}`),
      ],
    });
  }

  sections.push(
    {
      heading: "Temuan Indikator Phising",
      lines: bullets(analysis.warnings.map(defangText), "Tidak ada indikator peringatan."),
    },
    {
      heading: "Rincian Bobot Skor",
      lines: bullets(
        (analysis.scoreBreakdown ?? []).map(
          (f) => `+${f.points} [${f.category.toUpperCase()}] ${defangText(f.label)}`,
        ),
        "Tidak ada faktor risiko tambahan.",
      ),
    },
    { heading: "Intelijen Ancaman", lines: describeExternalIntel(externalIntel) },
    {
      heading: "Pemetaan MITRE ATT&CK",
      lines: bullets(
        (analysis.mitreTechniques ?? []).map(
          (m) => `${m.techniqueId} (${m.tactic}): ${m.name} - ${m.url}`,
        ),
        "Tidak ada teknik terpetakan.",
      ),
    },
    {
      heading: "IOC (Defanged)",
      lines: bullets((analysis.defangedIocs ?? []).map(defangText), "Tidak ada IOC."),
      monospace: true,
    },
  );

  if (analysis.defenseRules) {
    // Rules stay verbatim: defanging would break them when pasted into a gateway or SIEM.
    sections.push(
      {
        heading: "Aturan Blokir Email Gateway (nilai asli, siap salin)",
        lines: analysis.defenseRules.emailGatewayRule.split("\n"),
        monospace: true,
      },
      {
        heading: "SIEM / KQL Hunting Query (nilai asli, siap salin)",
        lines: analysis.defenseRules.siemKqlQuery.split("\n"),
        monospace: true,
      },
    );
  }

  if (aiSummary) {
    sections.push({
      heading: `Ringkasan SOC (${aiSummary.provider} / ${aiSummary.modelName})`,
      lines: [
        defangText(aiSummary.summary),
        ...aiSummary.recommendedActions.map((action, i) => `${i + 1}. ${defangText(action)}`),
      ],
    });
  }

  const slug =
    (analysis.etldPlusOne ?? analysis.target).replace(/[^a-zA-Z0-9.-]+/g, "_").slice(0, 32) ||
    "report";

  return {
    fileName: `guardians-phising-${slug}.pdf`,
    title: "Laporan Deteksi Phising & Email GUARDIANS",
    generatedAtLabel: `Dibuat: ${generatedAt.toLocaleString("id-ID", { dateStyle: "long", timeStyle: "short" })}`,
    verdict: analysis.verdict,
    verdictLabel: VERDICT_LABELS[analysis.verdict],
    riskScore: analysis.riskScore,
    sections: sections.map((section) => ({
      ...section,
      heading: toPdfSafeText(section.heading),
      lines: section.lines.map(toPdfSafeText),
    })),
  };
}
