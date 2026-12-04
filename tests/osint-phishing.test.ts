import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_RDAP_CLIENT,
  OsintPhishingResultSchema,
  analyzeOsintPhishing,
  detectTyposquatting,
  extractDomainIntelligence,
} from "@/lib/tools/osint-phishing";

describe("OSINT & Phishing Tool (src/lib/tools/osint-phishing.ts)", () => {
  it("skips every DNS and RDAP call when local-only lookup is requested", async () => {
    const resolve = vi.fn();
    const lookupDomain = vi.fn();
    const result = await analyzeOsintPhishing({ target: "example.com" }, {
      skipNetwork: true,
      dnsResolver: { resolveA: resolve, resolveAAAA: resolve, resolveMx: resolve, resolveTxt: resolve },
      rdapClient: { lookupDomain },
    });
    expect(resolve).not.toHaveBeenCalled(); expect(lookupDomain).not.toHaveBeenCalled();
    expect(result.lookupStatus).toEqual({ dns: "skipped", rdap: "skipped" });
  });
  it.each([0, 1, 4])("distinguishes empty DNS from %s failed resolvers", async failedCount => {
    const resolve = (index: number) => vi.fn(async () => { if (index < failedCount) throw new Error("DNS unavailable"); return []; });
    const result = await analyzeOsintPhishing({ target: "example.com", includeRdap: false }, {
      dnsResolver: { resolveA: resolve(0), resolveAAAA: resolve(1), resolveMx: resolve(2), resolveTxt: resolve(3) },
    });
    expect(result.lookupStatus?.dns).toBe(failedCount === 4 ? "error" : failedCount ? "partial" : "empty");
    expect(result.dns.a).toEqual([]);
  });
  it("treats a domain that does not exist as empty DNS, not as a failed lookup", async () => {
    const answer = (code: string) => vi.fn(async () => { throw Object.assign(new Error(code), { code }); });
    const gone = await analyzeOsintPhishing({ target: "cdglobalclouds.com", includeRdap: false }, {
      dnsResolver: { resolveA: answer("ENOTFOUND"), resolveAAAA: answer("ENOTFOUND"), resolveMx: answer("ENOTFOUND"), resolveTxt: answer("ENODATA") },
    });
    expect(gone.lookupStatus?.dns).toBe("empty");
    const timedOut = await analyzeOsintPhishing({ target: "cdglobalclouds.com", includeRdap: false }, {
      dnsResolver: { resolveA: answer("ENOTFOUND"), resolveAAAA: answer("ENOTFOUND"), resolveMx: answer("ENOTFOUND"), resolveTxt: answer("ETIMEOUT") },
    });
    expect(timedOut.lookupStatus?.dns).toBe("partial");
  });
  it("asks RDAP with an identifying User-Agent and reads the registrar name", async () => {
    const fetchMock = vi.fn(async () => Response.json({ handle: "2336799_DOMAIN_COM-VRSN", status: ["client delete prohibited"],
      events: [{ eventAction: "registration", eventDate: "1995-08-14T04:00:00Z" }, { eventAction: "expiration", eventDate: "2027-08-13T04:00:00Z" }],
      entities: [{ roles: ["registrar"], vcardArray: ["vcard", [["version", {}, "text", "4.0"], ["fn", {}, "text", "RESERVED-Internet Assigned Numbers Authority"]]] }] }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const summary = await DEFAULT_RDAP_CLIENT.lookupDomain("example.com");
      expect(summary).toMatchObject({ registrar: "RESERVED-Internet Assigned Numbers Authority", registrationDate: "1995-08-14T04:00:00Z" });
      const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      // rdap.org (Cloudflare) answers 403 to the default "node" User-Agent.
      expect(new Headers(init.headers).get("user-agent")).toMatch(/^GUARDIAN-Lab\//);
    } finally { vi.unstubAllGlobals(); }
  });
  it("extracts eTLD+1 and subdomain using tldts", () => {
    const intel = extractDomainIntelligence("https://auth.login.example.co.id/signin?next=1");

    expect(intel.hostname).toBe("auth.login.example.co.id");
    expect(intel.etldPlusOne).toBe("example.co.id");
    expect(intel.subdomain).toBe("auth.login");
    expect(intel.isPublicSuffixValid).toBe(true);
  });

  it("detects lookalike / homoglyph typosquatting against protected brands", () => {
    const leetMatch = detectTyposquatting("g00gle-secure.com", ["google.com"]);
    expect(leetMatch.isSuspected).toBe(true);
    expect(leetMatch.matchedBrand).toBe("google.com");

    const closeEdit = detectTyposquatting("instansii.go.id", ["instansi.go.id"]);
    expect(closeEdit.isSuspected).toBe(true);
    expect(closeEdit.matchedBrand).toBe("instansi.go.id");

    const exactOfficial = detectTyposquatting("google.com", ["google.com"]);
    expect(exactOfficial.isSuspected).toBe(false);
  });

  it("blocks private/metadata/internal targets with SSRF guard before outbound calls", async () => {
    const resolveA = vi.fn();
    const lookupDomain = vi.fn();

    const metadataRes = await analyzeOsintPhishing(
      { target: "http://169.254.169.254/latest/meta-data" },
      {
        dnsResolver: {
          resolveA,
          resolveAAAA: vi.fn(),
          resolveMx: vi.fn(),
          resolveTxt: vi.fn(),
        },
        rdapClient: { lookupDomain },
      },
    );

    expect(metadataRes.blockedBySsrfGuard).toBe(true);
    expect(resolveA).not.toHaveBeenCalled();
    expect(lookupDomain).not.toHaveBeenCalled();

    const rfc1918Res = await analyzeOsintPhishing(
      { target: "192.168.10.25" },
      {
        dnsResolver: {
          resolveA,
          resolveAAAA: vi.fn(),
          resolveMx: vi.fn(),
          resolveTxt: vi.fn(),
        },
        rdapClient: { lookupDomain },
      },
    );

    expect(rfc1918Res.blockedBySsrfGuard).toBe(true);
    expect(resolveA).not.toHaveBeenCalled();
  });

  it("enriches public phishing domain via DNS/RDAP adapters and scores email SPF/DKIM/DMARC failures", async () => {
    const result = await analyzeOsintPhishing(
      {
        target: "https://g00gle-login.xyz/reset",
        protectedBrands: ["google.com"],
        includeRdap: true,
        emailHeaders: {
          fromAddress: "security@google.com",
          replyToAddress: "collect@g00gle-login.xyz",
          spfResult: "fail",
          dkimResult: "fail",
          dmarcResult: "fail",
          extractedUrls: ["https://g00gle-login.xyz/reset"],
          attachmentSha256Hashes: ["c".repeat(64)],
        },
      },
      {
        dnsResolver: {
          resolveA: vi.fn(async () => ["203.0.113.88"]),
          resolveAAAA: vi.fn(async () => []),
          resolveMx: vi.fn(async () => [{ exchange: "mail.g00gle-login.xyz", priority: 10 }]),
          resolveTxt: vi.fn(async () => [["v=spf1 ~all"]]),
        },
        rdapClient: {
          lookupDomain: vi.fn(async () => ({
            registrar: "Example Registrar LLC",
            registrationDate: "2026-11-28T00:00:00Z",
            statuses: ["clientTransferProhibited"],
          })),
        },
      },
    );

    expect(() => OsintPhishingResultSchema.parse(result)).not.toThrow();
    expect(result.blockedBySsrfGuard).toBe(false);
    expect(result.etldPlusOne).toBe("g00gle-login.xyz");
    expect(result.typosquatting.isSuspected).toBe(true);
    expect(result.emailAssessment?.replyToMismatch).toBe(true);
    expect(result.emailAssessment?.authFailures).toEqual(["spf:fail", "dkim:fail", "dmarc:fail"]);
    expect(result.riskScore).toBeGreaterThanOrEqual(70);
    expect(result.verdict).toBe("malicious");
  });
});
