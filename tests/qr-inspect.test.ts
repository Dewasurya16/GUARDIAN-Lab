import { describe, expect, it } from "vitest";
import type { ThreatFeedProviderResult, ThreatIntelReport } from "@/features/web-security/types";
import { inspectQrLink } from "@/features/qr-phishing/inspect-link";
import { crc16Ccitt, parseQrContent } from "@/features/qr-phishing/parse-qr-content";

function feed(over: Partial<ThreatFeedProviderResult>): ThreatFeedProviderResult {
  return {
    provider: "VirusTotal",
    mode: "live_api",
    queried: true,
    flagged: false,
    verdictSummary: "",
    stats: { malicious: 0, suspicious: 0, harmless: 70, undetected: 5 },
    ...over,
  };
}

function report(over: Partial<ThreatIntelReport>): ThreatIntelReport {
  return {
    indicator: "https://example.com",
    normalizedTarget: "https://example.com/",
    indicatorKind: "url",
    reputationStatus: "Aman",
    riskScore: 0,
    demoFallbackActive: false,
    demoFallbackNotice: null,
    indicators: [],
    redirectTrace: null,
    dns: null,
    whoisRdap: null,
    threatFeeds: [feed({})],
    scannedAt: "2026-12-04T00:00:00.000Z",
    ...over,
  };
}

const clean = async () => ({ name: "URLhaus", status: "no_record" as const, detail: "-" });

describe("inspectQrLink", () => {
  it("calls a link low risk only when a live reputation source vouched for it", async () => {
    const result = await inspectQrLink("https://example.com", {
      threatCheck: async () => report({}),
      urlhausLookup: clean,
    });
    expect(result.verdict).toBe("benign");
  });

  it("never shows demo verdicts and answers unknown without live evidence", async () => {
    const result = await inspectQrLink("https://example.com", {
      threatCheck: async () =>
        report({
          threatFeeds: [
            feed({ mode: "demo_local_heuristic", queried: false, flagged: true, verdictSummary: "Mode Demo" }),
          ],
        }),
      urlhausLookup: clean,
    });
    expect(result.verdict).toBe("unknown");
    expect(result.sources[0]).toMatchObject({ status: "inactive" });
    expect(JSON.stringify(result)).not.toContain("Mode Demo");
  });

  it("escalates to malicious when URLhaus lists the exact link", async () => {
    const result = await inspectQrLink("https://example.com/x", {
      threatCheck: async () => report({}),
      urlhausLookup: async () => ({ name: "URLhaus", status: "flagged", detail: "malware_download" }),
    });
    expect(result.verdict).toBe("malicious");
    expect(result.riskScore).toBeGreaterThanOrEqual(80);
  });

  it("treats a VirusTotal entry without any engine result as no record", async () => {
    const result = await inspectQrLink("https://example.com", {
      threatCheck: async () =>
        report({
          threatFeeds: [feed({ stats: { malicious: 0, suspicious: 0, harmless: 0, undetected: 0 } })],
        }),
      urlhausLookup: clean,
    });
    expect(result.sources[0]).toMatchObject({ status: "no_record" });
    expect(result.verdict).toBe("unknown");
  });
});

describe("QRIS integrity", () => {
  const tlv = (tag: string, value: string) => `${tag}${String(value.length).padStart(2, "0")}${value}`;
  const body = [
    tlv("00", "01"),
    tlv("01", "12"),
    tlv("26", tlv("00", "ID.CO.CONTOH.WWW")),
    tlv("51", tlv("00", "ID.CO.QRIS.WWW") + tlv("02", "ID1020000000001")),
    tlv("53", "360"),
    tlv("54", "15000"),
    tlv("58", "ID"),
    tlv("59", "TOKO UJI"),
    tlv("60", "MEDAN"),
  ].join("") + "6304";

  it("implements CRC-16/CCITT-FALSE", () => {
    expect(crc16Ccitt("123456789")).toBe("29B1");
  });

  it("reads provider, NMID and amount and verifies the checksum", () => {
    expect(parseQrContent(body + crc16Ccitt(body))).toMatchObject({
      kind: "qris",
      checksumValid: true,
      nmid: "ID1020000000001",
      providers: ["ID.CO.CONTOH.WWW"],
      amount: "15000",
    });
  });

  it("flags an edited merchant name through the checksum", () => {
    const tampered = (body + crc16Ccitt(body)).replace("TOKO UJI", "TOKO ABC");
    expect(parseQrContent(tampered)).toMatchObject({ kind: "qris", checksumValid: false });
  });
});

describe("domain registration lookup", () => {
  it("identifies itself to rdap.org, which rejects anonymous clients with 403", async () => {
    const seen: Array<Record<string, string>> = [];
    const { runThreatIntelligenceCheck } = await import("@/lib/tools/web-threat-intel");
    await runThreatIntelligenceCheck(
      { indicator: "https://example.com" },
      {
        virusTotalApiKey: "",
        googleSafeBrowsingApiKey: "",
        dnsLookupImpl: async () => [{ address: "93.184.216.34" }],
        dnsResolver: {
          resolveA: async () => [],
          resolveAAAA: async () => [],
          resolveMx: async () => [],
          resolveTxt: async () => [],
        },
        fetchImpl: (async (input: string | URL | Request, init?: RequestInit) => {
          if (String(input).startsWith("https://rdap.org/")) {
            seen.push(init?.headers as Record<string, string>);
          }
          return new Response("{}", { status: 200 });
        }) as typeof fetch,
      },
    );
    expect(seen[0]?.["User-Agent"]).toMatch(/GUARDIANS/);
  });
});
