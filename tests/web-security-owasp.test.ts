import { describe, expect, it, vi } from "vitest";
import { buildCsvReport } from "@/features/web-security/formatters";
import { runWebSecurityScan } from "@/lib/tools/web-security";
import {
  evaluateCookiePrefixScope,
  evaluateCspDirectives,
  evaluateDeprecatedHeaders,
  evaluateTlsCipherStrength,
} from "@/lib/tools/web-security-standards";

describe("OWASP Web Security Standards Engine (src/lib/tools/web-security-standards.ts)", () => {
  it("evaluates TLS cipher strength per NIST SP 800-52 Rev. 2 and OWASP ASVS V9.1.2", () => {
    const tls13 = evaluateTlsCipherStrength("TLSv1.3", "TLS_AES_256_GCM_SHA384");
    expect(tls13.strength).toBe("strong");
    expect(tls13.hasForwardSecrecy).toBe(true);
    expect(tls13.isAead).toBe(true);

    const strong12 = evaluateTlsCipherStrength("TLSv1.2", "ECDHE-RSA-AES128-GCM-SHA256");
    expect(strong12.strength).toBe("strong");

    const weakCbc = evaluateTlsCipherStrength("TLSv1.2", "AES256-SHA");
    expect(weakCbc.strength).toBe("weak");
    expect(weakCbc.hasForwardSecrecy).toBe(false);
    expect(weakCbc.isAead).toBe(false);
    expect(weakCbc.warnings.length).toBeGreaterThanOrEqual(2);

    const weak3Des = evaluateTlsCipherStrength("TLSv1.2", "DES-CBC3-SHA");
    expect(weak3Des.strength).toBe("weak");

    const legacyProto = evaluateTlsCipherStrength("TLSv1.1", "ECDHE-RSA-AES128-SHA");
    expect(legacyProto.strength).toBe("weak");
  });

  it("evaluates CSP hardening directives per OWASP CSP Cheat Sheet & ASVS V14.4.3", () => {
    const complete = evaluateCspDirectives(
      "default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
    );
    expect(complete.present).toBe(true);
    expect(complete.missingHardeningDirectives).toEqual([]);

    const minimal = evaluateCspDirectives("default-src 'self'");
    expect(minimal.present).toBe(true);
    expect(minimal.missingHardeningDirectives).toEqual(
      expect.arrayContaining([
        "object-src 'none'",
        "base-uri 'self'",
        "frame-ancestors 'none'",
        "form-action 'self'",
      ]),
    );
  });

  it("flags deprecated security headers per OWASP Secure Headers Project and allows X-XSS-Protection: 0", () => {
    const riskyHeaders = new Map<string, string>([
      ["x-xss-protection", "1; mode=block"],
      ["expect-ct", "max-age=86400"],
    ]);
    const issues = evaluateDeprecatedHeaders(riskyHeaders);
    expect(issues.map((i) => i.header)).toEqual(["x-xss-protection", "expect-ct"]);

    const safeHeaders = new Map<string, string>([["x-xss-protection", "0"]]);
    expect(evaluateDeprecatedHeaders(safeHeaders)).toEqual([]);
  });

  it("checks sensitive session cookie prefixes (__Host- / __Secure-) and broad Domain scope", () => {
    const findings = evaluateCookiePrefixScope([
      "session_id=abc; Path=/; Domain=.contoh.id; Secure; HttpOnly",
      "__Host-session=xyz; Path=/; Secure; HttpOnly; SameSite=Strict",
      "theme=light; Path=/",
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.cookieName).toBe("session_id");
    expect(findings[0]?.issues).toHaveLength(2);
  });

  it("detects reflected CORS Origin + Credentials, weak TLS cipher, deprecated X-XSS-Protection, enriches OWASP/CWE tags, and exports them in CSV", async () => {
    const fakeFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("urlscan.io")) {
        return new Response(JSON.stringify({ total: 0, results: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.endsWith("/robots.txt") || url.endsWith("security.txt")) {
        return new Response("Not Found", { status: 404 });
      }
      if (url === "http://owasp-demo.id/") {
        return new Response(null, {
          status: 301,
          headers: { location: "https://owasp-demo.id/" },
        });
      }

      const reqHeaders = new Headers(init?.headers);
      const sentOrigin = reqHeaders.get("origin");
      const headers = new Headers({
        "content-type": "text/html",
        "strict-transport-security": "max-age=31536000; includeSubDomains",
        "content-security-policy": "default-src 'self'",
        "x-frame-options": "DENY",
        "x-content-type-options": "nosniff",
        "referrer-policy": "strict-origin-when-cross-origin",
        "permissions-policy": "camera=()",
        "x-xss-protection": "1; mode=block",
      });

      if (sentOrigin) {
        headers.set("access-control-allow-origin", sentOrigin);
        headers.set("access-control-allow-credentials", "true");
      }

      return new Response("<!doctype html><html><body>OK</body></html>", {
        status: 200,
        headers,
      });
    }) as unknown as typeof fetch;

    const report = await runWebSecurityScan(
      { targetUrl: "https://owasp-demo.id" },
      {
        fetchImpl: fakeFetch,
        dnsLookupImpl: async () => [{ address: "93.184.216.34" }],
        dnsTxtLookupImpl: async () => [],
        dnsCaaLookupImpl: async () => [],
        tlsInspectImpl: async () => ({
          inspected: true,
          protocol: "TLSv1.2",
          cipherName: "AES256-SHA",
          subjectCn: "owasp-demo.id",
          issuer: "Let's Encrypt",
          validFrom: new Date(Date.now() - 10 * 86_400_000).toISOString(),
          validTo: new Date(Date.now() + 80 * 86_400_000).toISOString(),
          daysRemaining: 80,
          isExpired: false,
          authorized: true,
          isSelfSigned: false,
          validStatus: "valid",
        }),
      },
    );

    expect(report.corsAudit.status).toBe("fail");
    expect(report.corsAudit.reflectedArbitraryOrigin).toBe(true);
    expect(report.tlsCipherAudit?.strength).toBe("weak");
    expect(report.deprecatedHeaders?.map((d) => d.header)).toContain("x-xss-protection");

    const findingIds = report.findings.map((f) => f.id);
    expect(findingIds).toEqual(
      expect.arrayContaining([
        "cors-reflected-origin-credentials",
        "tls-weak-cipher",
        "header-csp-directives",
        "header-deprecated-security",
      ]),
    );

    for (const finding of report.findings) {
      expect(finding.owaspTop10).toBeTruthy();
      expect(finding.owaspAsvs).toBeTruthy();
      expect(finding.cweId).toMatch(/^CWE-\d+$/);
      expect(finding.wstgId).toMatch(/^WSTG-/);
    }

    expect(report.owaspCompliance?.pillars).toHaveLength(5);
    expect(report.owaspCompliance?.passiveScopeOutOfScope.length).toBeGreaterThanOrEqual(4);
    expect(report.fixSnippets.nginx).toContain('add_header X-XSS-Protection "0" always;');

    const csv = buildCsvReport({
      scanType: "website",
      targetLabel: report.finalUrl,
      scannedAt: report.scannedAt,
      websiteReport: report,
    });
    expect(csv).toContain('"OWASP Top 10","OWASP ASVS","CWE"');
    expect(csv).toContain("CWE-942");
    expect(csv).toContain("CWE-327");
  });
});
