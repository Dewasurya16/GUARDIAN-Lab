import { describe, expect, it } from "vitest";
import { changeFrom, plainSummary } from "@/components/command-center/plain-language";
import type { CommandStats } from "@/features/command-center/stats";

const day = (date: string, total: number, high = 0) => ({ date, low: total - high, medium: 0, high, critical: 0, total });

function stats(overrides: Partial<CommandStats> = {}): CommandStats {
  return {
    range: { days: 7, from: "2026-11-29T00:00:00.000Z", to: "2026-12-05T10:00:00.000Z" },
    totals: { scans: 120, dangerous: 20, activeCases: 4, criticalCases: 0 },
    previous: { scans: 100, dangerous: 23 },
    daily: [day("2026-12-03", 10), day("2026-12-04", 30, 5), day("2026-12-05", 20)],
    modules: [
      { module: "web_security", count: 70, dangerous: 12 },
      { module: "malware_scan", count: 50, dangerous: 8 },
    ],
    verdicts: { malicious: 8, suspicious: 12, benign: 90, unknown: 10 },
    orbit: [],
    truncated: false,
    ...overrides,
  };
}

describe("plainSummary", () => {
  it("calls the situation dangerous when any critical case is open", () => {
    const summary = plainSummary(stats({ totals: { scans: 120, dangerous: 20, activeCases: 4, criticalCases: 2 } }));
    expect(summary.level).toBe("bahaya");
    expect(summary.headline).toBe("Ada 2 kasus kritis yang perlu segera ditangani.");
  });

  it("asks for attention when cases are open but none is critical", () => {
    const summary = plainSummary(stats());
    expect(summary.level).toBe("waspada");
    expect(summary.headline).toBe("Ada 4 kasus terbuka, belum ada yang kritis.");
  });

  it("reports calm when nothing is open and nothing dangerous was found", () => {
    const summary = plainSummary(
      stats({ totals: { scans: 50, dangerous: 0, activeCases: 0, criticalCases: 0 }, verdicts: { malicious: 0, suspicious: 0, benign: 50, unknown: 0 } }),
    );
    expect(summary.level).toBe("aman");
    expect(summary.headline).toBe("Tidak ada ancaman yang perlu ditangani saat ini.");
  });

  it("explains the period in everyday words, with the dangerous share as '1 dari N'", () => {
    expect(plainSummary(stats()).detail).toBe(
      "Dalam 7 hari terakhir sistem memeriksa 120 tautan, berkas, dan perangkat. 20 di antaranya berbahaya, kira-kira 1 dari setiap 6 pemeriksaan.",
    );
  });

  it("says plainly when nothing was checked", () => {
    const summary = plainSummary(stats({ totals: { scans: 0, dangerous: 0, activeCases: 0, criticalCases: 0 }, daily: [], modules: [] }));
    expect(summary.detail).toBe("Belum ada pemeriksaan dalam 7 hari terakhir.");
    expect(summary.busiestDay).toBeNull();
    expect(summary.topModule).toBeNull();
  });

  it("names the busiest day, the most used checker, and the verdict mix", () => {
    const summary = plainSummary(stats());
    expect(summary.busiestDay).toBe("Hari tersibuk 4 Des dengan 30 pemeriksaan, 5 di antaranya berbahaya.");
    expect(summary.topModule).toBe("Paling sering dipakai: Web Security (70 pemeriksaan, 12 berbahaya).");
    expect(summary.verdictMix).toBe("90 aman, 12 mencurigakan, 8 terbukti berbahaya, 10 belum bisa dipastikan.");
  });

  it("compares with the previous period in plain words", () => {
    expect(plainSummary(stats()).comparison).toBe("Dibanding 7 hari sebelumnya: pemeriksaan naik 20 (dari 100), yang berbahaya turun 3 (dari 23).");
    expect(plainSummary(stats({ previous: { scans: 120, dangerous: 20 } })).comparison).toBe("Dibanding 7 hari sebelumnya: jumlah pemeriksaan dan yang berbahaya sama.");
    expect(plainSummary(stats({ previous: null })).comparison).toBeNull();
  });
});

describe("changeFrom", () => {
  it("describes the change for a KPI chip, with a tone that marks more danger as bad", () => {
    expect(changeFrom(25, 20, "more-is-bad")).toEqual({ text: "naik 5", tone: "bad" });
    expect(changeFrom(15, 20, "more-is-bad")).toEqual({ text: "turun 5", tone: "good" });
    expect(changeFrom(25, 20, "neutral")).toEqual({ text: "naik 5", tone: "neutral" });
    expect(changeFrom(20, 20, "more-is-bad")).toEqual({ text: "sama", tone: "neutral" });
  });
});
