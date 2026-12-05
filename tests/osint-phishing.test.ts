import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_RDAP_CLIENT,
  OsintPhishingResultSchema,
  analyzeOsintPhishing,
  applyExternalThreatIntelToAnalysis,
  defangIoc,
  detectTyposquatting,
  extractDomainIntelligence,
  parseRawEmailInput,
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

  it("detects corporate/HR BEC phishing on free webmail (hr.winglobal.logistics@gmail.com) without false positives on personal Gmail", async () => {
    const offlineDeps = {
      dnsResolver: {
        resolveA: vi.fn(async () => ["142.250.190.5"]),
        resolveAAAA: vi.fn(async () => []),
        resolveMx: vi.fn(async () => [{ exchange: "gmail-smtp-in.l.google.com", priority: 5 }]),
        resolveTxt: vi.fn(async () => [["v=spf1 redirect=_spf.google.com"]]),
      },
      rdapClient: { lookupDomain: vi.fn(async () => null) },
    };

    const becResult = await analyzeOsintPhishing(
      {
        target: "hr.winglobal.logistics@gmail.com",
        protectedBrands: ["instansi.go.id", "google.com", "kemenkeu.go.id"],
        includeRdap: false,
      },
      offlineDeps,
    );

    expect(becResult.emailAssessment?.fromAddress).toBe("hr.winglobal.logistics@gmail.com");
    expect(becResult.emailAssessment?.isFreeWebmail).toBe(true);
    expect(becResult.emailAssessment?.freemailImpersonation).toBe(true);
    expect(becResult.riskScore).toBeGreaterThanOrEqual(70);
    expect(becResult.verdict).toBe("malicious");
    expect(becResult.warnings.length).toBeGreaterThan(0);
    expect(becResult.warnings.every((w) => !w.includes("—"))).toBe(true);
    expect(becResult.scoreBreakdown?.reduce((acc, f) => acc + f.points, 0)).toBe(70);
    expect(becResult.mitreTechniques?.map((t) => t.techniqueId)).toEqual(
      expect.arrayContaining(["T1656", "T1586.002"]),
    );
    expect(becResult.defangedIocs).toContain("hr.winglobal.logistics[@]gmail[.]com");
    expect(becResult.defenseRules?.emailGatewayRule).toContain("hr\\.winglobal\\.logistics@gmail\\.com");
    expect(becResult.defenseRules?.emailGatewayRule).not.toContain("/@gmail\\.com/i");
    expect(becResult.defenseRules?.siemKqlQuery).toContain(
      'SenderFromAddress =~ "hr.winglobal.logistics@gmail.com"',
    );

    const personalResult = await analyzeOsintPhishing(
      {
        target: "budi.santoso@gmail.com",
        protectedBrands: ["instansi.go.id", "google.com"],
        includeRdap: false,
      },
      offlineDeps,
    );

    expect(personalResult.emailAssessment?.freemailImpersonation).toBe(false);
    expect(personalResult.riskScore).toBe(0);
    expect(personalResult.warnings).toHaveLength(0);
  });

  it("parses raw .eml headers, SPF/DKIM/DMARC, HTML link mismatch, and Indonesian phishing lures", async () => {
    const rawEml = [
      'From: "HRD PT WinGlobal Logistics" <hr.winglobal.logistics@gmail.com>',
      "Reply-To: konfirmasi@win-gl0bal-rekrutmen.xyz",
      "Return-Path: <bounce@mailer-unknown.top>",
      "Authentication-Results: mx.google.com; spf=fail; dkim=fail; dmarc=fail",
      "Subject: Undangan Wawancara Kerja - Konfirmasi Dalam 24 Jam",
      "",
      'Harap segera konfirmasi panggilan interview dan lakukan pembayaran biaya akomodasi tiket pesawat melalui <a href="https://bit.ly/3fakehr">https://winglobal-logistics.com/karir</a>.',
    ].join("\r\n");

    const parsed = parseRawEmailInput(rawEml);
    expect(parsed.fromAddress).toBe("hr.winglobal.logistics@gmail.com");
    expect(parsed.displayName).toBe("HRD PT WinGlobal Logistics");
    expect(parsed.replyToAddress).toBe("konfirmasi@win-gl0bal-rekrutmen.xyz");
    expect(parsed.spfResult).toBe("fail");
    expect(parsed.dkimResult).toBe("fail");
    expect(parsed.dmarcResult).toBe("fail");
    expect(parsed.mismatchedHtmlLinks).toHaveLength(1);

    const analysis = await analyzeOsintPhishing(
      {
        rawEmail: rawEml,
        protectedBrands: ["instansi.go.id", "google.com"],
        includeRdap: false,
      },
      {
        dnsResolver: {
          resolveA: vi.fn(async () => []),
          resolveAAAA: vi.fn(async () => []),
          resolveMx: vi.fn(async () => []),
          resolveTxt: vi.fn(async () => []),
        },
        rdapClient: { lookupDomain: vi.fn(async () => null) },
      },
    );

    expect(analysis.verdict).toBe("malicious");
    expect(analysis.riskScore).toBeGreaterThanOrEqual(85);
    expect(analysis.emailAssessment?.replyToMismatch).toBe(true);
    expect(analysis.emailAssessment?.displayNameSpoofing).toBe(true);
    expect(analysis.emailAssessment?.extractedUrls).toContain("https://bit.ly/3fakehr");
  });

  it("merges VirusTotal and URLhaus detections into final riskScore and verdict", async () => {
    const base = await analyzeOsintPhishing(
      {
        target: "https://example-unknown-portal.net/home",
        includeRdap: false,
      },
      {
        dnsResolver: {
          resolveA: vi.fn(async () => []),
          resolveAAAA: vi.fn(async () => []),
          resolveMx: vi.fn(async () => []),
          resolveTxt: vi.fn(async () => []),
        },
        rdapClient: { lookupDomain: vi.fn(async () => null) },
      },
    );
    expect(base.verdict).toBe("unknown");

    const enriched = applyExternalThreatIntelToAnalysis(base, {
      virusTotal: {
        queried: true,
        found: true,
        malicious: 12,
        suspicious: 1,
        harmless: 60,
      },
      urlhaus: {
        queried: true,
        found: true,
        threat: "phishing_payload",
        urlStatus: "online",
        tags: ["phishing"],
      },
      sourcesUsed: ["virustotal_v3", "urlhaus_abuse_ch"],
      sourcesSkipped: [],
    });

    expect(enriched.verdict).toBe("malicious");
    expect(enriched.riskScore).toBeGreaterThanOrEqual(90);
    expect(enriched.warnings.some((w) => w.includes("URLhaus"))).toBe(true);
    expect(enriched.warnings.some((w) => w.includes("VirusTotal"))).toBe(true);
    expect(enriched.scoreBreakdown?.some((f) => f.category === "threat_intel")).toBe(true);
    expect(enriched.mitreTechniques?.map((t) => t.techniqueId)).toContain("T1566.002");
  });

  it("defangs emails, URLs, and domains safely for Blue Team reports", () => {
    expect(defangIoc("hr.winglobal.logistics@gmail.com")).toBe(
      "hr.winglobal.logistics[@]gmail[.]com",
    );
    expect(defangIoc("https://g00gle-login.xyz/signin")).toBe(
      "hxxps://g00gle-login[.]xyz/signin",
    );
    expect(defangIoc("evil-portal.xyz")).toBe("evil-portal[.]xyz");
  });

  it("detects brand-in-subdomain spoofing via detectTyposquatting", () => {
    const subSpoof = detectTyposquatting("google.com.verify-login.site", ["google.com"]);
    expect(subSpoof.isSuspected).toBe(true);
    expect(subSpoof.matchedBrand).toBe("google.com");
    expect(subSpoof.signals).toContain("brand_in_subdomain:google.com");
  });
});
