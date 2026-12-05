import { describe, expect, it } from "vitest";
import { toScanHistoryCsv } from "@/features/scan-history/csv";
import type { ScanSummary } from "@/features/scan-history/summarize";

const summary = (overrides: Partial<ScanSummary> = {}): ScanSummary => ({
  module: "malware_scan",
  target: "invoice.exe",
  indicator: "a".repeat(64),
  verdict: "malicious",
  severity: "critical",
  title: "Berkas invoice.exe",
  ...overrides,
});

describe("toScanHistoryCsv", () => {
  it("writes a header and one line per row, ending with CRLF", () => {
    const csv = toScanHistoryCsv([{ completedAt: "2026-12-05T10:00:00.000Z", summary: summary(), caseCode: "KS-20261205-0001" }]);
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe("Waktu Selesai,Modul,Target,Indikator,Verdict,Severity,Judul,Kasus");
    expect(lines[1]).toBe(`2026-12-05T10:00:00.000Z,malware_scan,invoice.exe,${"a".repeat(64)},malicious,critical,Berkas invoice.exe,KS-20261205-0001`);
    expect(csv.endsWith("\r\n")).toBe(true);
  });

  it("quotes commas, quotes and line breaks", () => {
    const csv = toScanHistoryCsv([{ completedAt: null, summary: summary({ target: 'a,"b"\nc', indicator: null }), caseCode: null }]);
    expect(csv.split("\r\n")[1]).toBe(`,malware_scan,"a,""b""\nc",,malicious,critical,Berkas invoice.exe,`);
  });

  it("neutralizes values a spreadsheet would run as a formula", () => {
    for (const evil of ["=HYPERLINK(\"x\")", "+1", "-2", "@SUM(A1)", "\t=1"]) {
      const line = toScanHistoryCsv([{ completedAt: null, summary: summary({ target: evil }), caseCode: null }]).split("\r\n")[1];
      expect(line?.split(",")[2]?.replace(/^"/, "").startsWith("'")).toBe(true);
    }
  });

  it("writes only the header when there are no rows", () => {
    expect(toScanHistoryCsv([])).toBe("Waktu Selesai,Modul,Target,Indikator,Verdict,Severity,Judul,Kasus\r\n");
  });
});
