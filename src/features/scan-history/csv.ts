import type { ScanSummary } from "./summarize";

export interface ScanHistoryCsvRow {
  completedAt: string | null;
  summary: ScanSummary;
  caseCode: string | null;
}

const HEADER = ["Waktu Selesai", "Modul", "Target", "Indikator", "Verdict", "Severity", "Judul", "Kasus"];

// Spreadsheets run cells starting with these as formulas (CSV injection).
const FORMULA_START = /^[=+\-@\t\r]/;

function cell(value: string | null): string {
  if (!value) return "";
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toScanHistoryCsv(rows: ScanHistoryCsvRow[]): string {
  const lines = rows.map(({ completedAt, summary, caseCode }) =>
    [completedAt, summary.module, summary.target, summary.indicator, summary.verdict, summary.severity, summary.title, caseCode]
      .map(cell)
      .join(","),
  );
  return [HEADER.join(","), ...lines].map((line) => `${line}\r\n`).join("");
}
