import { describe, expect, it } from "vitest";
import { plainSummary } from "@/components/command-center/plain-language";
import type { CommandStats } from "@/features/command-center/stats";
import { buildSummaryOfficialPdf } from "@/lib/reports/official-pdf";

const day = (date: string, low: number, high: number) => ({ date, low, medium: 2, high, critical: 1, total: low + 3 + high });
const stats: CommandStats = {
  range: { days: 7, from: "2026-11-29T00:00:00.000Z", to: "2026-12-05T10:00:00.000Z" },
  totals: { scans: 142, dangerous: 23, activeCases: 14, criticalCases: 3 },
  previous: { scans: 120, dangerous: 26 },
  daily: ["29", "30"].map((d) => day(`2026-11-${d}`, 9, 2)).concat(["01", "02", "03", "04", "05"].map((d) => day(`2026-12-${d}`, 14, 3))),
  modules: [
    { module: "web_security", count: 58, dangerous: 9 },
    { module: "osint_phishing", count: 36, dangerous: 7 },
    { module: "os_hardening", count: 0, dangerous: 0 },
  ],
  verdicts: { malicious: 18, suspicious: 21, benign: 88, unknown: 15 },
  orbit: [],
  truncated: false,
};

describe("buildSummaryOfficialPdf", () => {
  it("builds a report with status, AI analysis, comparison and tables", async () => {
    const briefing = { modelName: "deepseek-chat", generatedAt: "2026-12-05T10:12:00.000Z", briefing: { ringkasan: "Ada 3 kasus kritis yang perlu segera ditangani minggu ini.", pola: null, saran: ["Tangani kasus kritis hari ini."] } };
    const { doc, fileName } = await buildSummaryOfficialPdf({ stats, summary: plainSummary(stats), briefing });
    const text = doc.output();
    expect(fileName).toBe("GUARDIANS-Ringkasan-Keamanan-20261205-7hari.pdf");
    for (const expected of ["LAPORAN RINGKASAN KEAMANAN", "Status: Bahaya", "Ada 3 kasus kritis", "Dibanding 7 hari sebelumnya", "deepseek-chat", "Web Security", "Dipastikan jahat"]) {
      expect(text).toContain(expected);
    }
    // Unused checkers are left out of the table.
    expect(text).not.toContain("OS Hardening");
    if (process.env.SUMMARY_PDF_OUT) (await import("node:fs")).writeFileSync(process.env.SUMMARY_PDF_OUT, Buffer.from(doc.output("arraybuffer")));
  });

  it("says plainly when the AI analysis was unavailable", async () => {
    const { doc } = await buildSummaryOfficialPdf({ stats, summary: plainSummary(stats), briefing: null });
    expect(doc.output()).toContain("Analisis AI tidak tersedia");
  });
});
