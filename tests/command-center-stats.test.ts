import { describe, expect, it } from "vitest";
import { buildCommandStats } from "@/features/command-center/stats";
import type { CaseRecord } from "@/features/cases/types";

const NOW = new Date("2026-12-05T10:00:00.000Z"); // 17:00 WIB

const scan = (at: string, module: string, result: unknown, payload: unknown = {}) => ({
  module,
  payload,
  result,
  created_at: at,
  completed_at: at,
});
const malware = (at: string, verdict: string, riskScore: number) =>
  scan(at, "malware_scan", { report: { sha256: "a".repeat(64), fileName: "x.exe", verdict, riskScore } });

const activeCase = (id: string, severity: CaseRecord["severity"], status: CaseRecord["status"] = "open"): CaseRecord => ({
  id,
  code: `KS-20261205-${id}`,
  title: `Kasus ${id}`,
  indicator: `${id}.com`,
  severity,
  status,
  sourceModule: "web_security",
  createdAt: NOW.toISOString(),
  updatedAt: NOW.toISOString(),
  resolvedAt: null,
});

describe("buildCommandStats", () => {
  it("buckets scans per WIB day, oldest first, with an empty day for every day in range", () => {
    const stats = buildCommandStats({
      now: NOW,
      days: 3,
      scans: [
        malware("2026-12-05T02:00:00.000Z", "malicious", 95), // 5 Dec WIB, critical
        malware("2026-12-04T18:30:00.000Z", "benign", 5), // 01:30 WIB on 5 Dec, low
        malware("2026-12-04T10:00:00.000Z", "suspicious", 75), // 4 Dec, high
      ],
      cases: [],
      truncated: false,
    });
    expect(stats.daily.map((d) => d.date)).toEqual(["2026-12-03", "2026-12-04", "2026-12-05"]);
    expect(stats.daily[0]).toEqual({ date: "2026-12-03", low: 0, medium: 0, high: 0, critical: 0, total: 0 });
    expect(stats.daily[1]).toMatchObject({ high: 1, total: 1 });
    expect(stats.daily[2]).toMatchObject({ low: 1, critical: 1, total: 2 });
  });

  it("drops scans outside the window and counts totals, verdicts and modules", () => {
    const stats = buildCommandStats({
      now: NOW,
      days: 7,
      scans: [
        malware("2026-12-05T01:00:00.000Z", "malicious", 80),
        malware("2026-11-01T01:00:00.000Z", "malicious", 99),
        scan("2026-12-05T03:00:00.000Z", "web_security", { qrReport: { inputUrl: "https://a.b.com", finalUrl: "https://a.b.com", verdict: "benign", riskScore: 3 } }, { scanType: "qr_link", url: "https://a.b.com" }),
        scan("2026-12-05T04:00:00.000Z", "network_anomaly", null),
      ],
      cases: [activeCase("a", "critical"), activeCase("b", "high", "investigating"), activeCase("c", "critical", "resolved")],
      truncated: false,
    });
    expect(stats.totals).toEqual({ scans: 3, dangerous: 1, activeCases: 2, criticalCases: 1 });
    expect(stats.verdicts).toEqual({ malicious: 1, suspicious: 0, benign: 1, unknown: 1 });
    expect(stats.modules.find((m) => m.module === "malware_scan")).toEqual({ module: "malware_scan", count: 1, dangerous: 1 });
    expect(stats.modules.find((m) => m.module === "qr_phishing")?.dangerous).toBe(0);
    expect(stats.modules.find((m) => m.module === "qr_phishing")?.count).toBe(1);
    expect(stats.modules.find((m) => m.module === "os_hardening")?.count).toBe(0);
    expect(stats.modules.map((m) => m.count)).toEqual([...stats.modules.map((m) => m.count)].sort((x, y) => y - x));
    expect(stats.orbit.map((c) => c.id)).toEqual(["a", "b"]);
  });

  it("orders orbit nodes by severity and caps them", () => {
    const cases = Array.from({ length: 60 }, (_, i) => activeCase(`n${i}`, i === 59 ? "critical" : "medium"));
    const stats = buildCommandStats({ now: NOW, days: 7, scans: [], cases, truncated: true });
    expect(stats.orbit).toHaveLength(40);
    expect(stats.orbit[0]?.id).toBe("n59");
    expect(stats.truncated).toBe(true);
    expect(stats.range).toMatchObject({ days: 7, to: NOW.toISOString() });
  });

  it("counts the previous period of the same length for comparison", () => {
    const stats = buildCommandStats({
      now: NOW,
      days: 3,
      scans: [
        malware("2026-12-05T02:00:00.000Z", "malicious", 95), // current
        malware("2026-12-02T03:00:00.000Z", "malicious", 90), // previous (2 Dec), dangerous
        malware("2026-11-30T03:00:00.000Z", "benign", 2), // previous (30 Nov), safe
        malware("2026-11-29T03:00:00.000Z", "malicious", 99), // older than both windows
      ],
      cases: [],
      truncated: false,
    });
    expect(stats.totals.scans).toBe(1);
    expect(stats.previous).toEqual({ scans: 2, dangerous: 1 });
  });

  it("drops the comparison when rows were capped, since the oldest rows are the ones missing", () => {
    const stats = buildCommandStats({ now: NOW, days: 3, scans: [], cases: [], truncated: true });
    expect(stats.previous).toBeNull();
  });
});
