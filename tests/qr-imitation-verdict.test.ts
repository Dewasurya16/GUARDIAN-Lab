import { describe, expect, it } from "vitest";
import { inspectQrLink } from "@/features/qr-phishing/inspect-link";
import type { ThreatIntelReport } from "@/features/web-security/types";

const threatCheck = async (target: string) =>
  ({
    normalizedTarget: target,
    riskScore: 5,
    reputationStatus: "Aman",
    threatFeeds: [],
    indicators: [],
    scannedAt: "2026-12-04T00:00:00.000Z",
  }) as unknown as ThreatIntelReport;
const urlhausLookup = async () => ({ name: "URLhaus", status: "clean" as const, detail: "" });
const inspect = (url: string) =>
  inspectQrLink(url, { threatCheck, urlhausLookup, officialDomains: ["contohbank.co.id"] });

describe("inspectQrLink with official domains", () => {
  it("raises the verdict and records a finding for an imitation", async () => {
    const report = await inspect("https://c0ntohbank.co.id/");
    expect(report).toMatchObject({ verdict: "suspicious", riskScore: 70 });
    expect(report.findings[0]?.title).toBe("Diduga meniru contohbank.co.id");
  });

  it("leaves the genuine domain untouched", async () => {
    const report = await inspect("https://contohbank.co.id/");
    expect(report).toMatchObject({ verdict: "benign", riskScore: 5, findings: [] });
  });
});
