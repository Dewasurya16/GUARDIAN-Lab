import type { UnifiedWebSecurityScanBundle } from "@/features/web-security/types";

export function defangIndicator(raw: string): string {
  const cleaned = raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, 2048);
  if (!cleaned) return "";

  // Leave MD5 and SHA-256 hex hashes unmodified.
  if (/^[a-f0-9]{32}$|^[a-f0-9]{64}$/i.test(cleaned)) {
    return cleaned.toLowerCase();
  }

  return cleaned
    .replace(/^https:\/\//i, "hxxps://")
    .replace(/^http:\/\//i, "hxxp://")
    .replace(/\./g, "[.]");
}

/**
 * Neutralizes spreadsheet formula injection (=, +, -, @, tab, CR) and quotes per RFC 4180.
 */
export function escapeCsvCell(
  raw: string | number | boolean | null | undefined,
): string {
  const text = raw === null || raw === undefined ? "" : String(raw);
  const formulaSafe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  const escaped = formulaSafe.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function buildCsvReport(bundle: UnifiedWebSecurityScanBundle): string {
  const rows: string[][] = [];

  if (bundle.threatBatch) {
    rows.push([
      "Indikator",
      "Indikator (Defang)",
      "Status Eksekusi",
      "Tipe",
      "Reputasi",
      "Skor Risiko",
      "Jumlah Sinyal",
      "Catatan / Galat",
    ]);
    for (const item of bundle.threatBatch.items) {
      rows.push([
        item.indicator,
        defangIndicator(item.indicator),
        item.status,
        item.report?.indicatorKind.toUpperCase() ?? "-",
        item.report?.reputationStatus ?? "-",
        item.report ? String(item.report.riskScore) : "-",
        item.report ? String(item.report.indicators.length) : "0",
        item.errorMessage ?? item.report?.indicators[0]?.title ?? "-",
      ]);
    }
  } else if (bundle.websiteReport) {
    rows.push([
      "Target",
      "ID Temuan",
      "Kategori",
      "Tingkat Risiko",
      "OWASP Top 10",
      "OWASP ASVS",
      "CWE",
      "OWASP WSTG",
      "Judul",
      "Ringkasan",
      "Bukti Teknis",
      "Saran Perbaikan",
    ]);
    for (const f of bundle.websiteReport.findings) {
      rows.push([
        bundle.websiteReport.finalUrl,
        f.id,
        f.category,
        f.severity,
        f.owaspTop10 ?? "-",
        f.owaspAsvs ?? "-",
        f.cweId ?? "-",
        f.wstgId ?? "-",
        f.title,
        f.summary,
        f.evidence,
        f.remediation,
      ]);
    }
  } else if (bundle.threatIntel) {
    rows.push([
      "Target (Defang)",
      "Tipe",
      "Reputasi",
      "Skor Risiko",
      "Kategori Sinyal",
      "Tingkat Risiko",
      "Judul Sinyal",
      "Detail",
    ]);
    for (const ind of bundle.threatIntel.indicators) {
      rows.push([
        defangIndicator(bundle.threatIntel.normalizedTarget),
        bundle.threatIntel.indicatorKind.toUpperCase(),
        bundle.threatIntel.reputationStatus,
        String(bundle.threatIntel.riskScore),
        ind.category,
        ind.severity,
        ind.title,
        ind.detail,
      ]);
    }
  }

  return rows.map((row) => row.map(escapeCsvCell).join(",")).join("\r\n");
}
