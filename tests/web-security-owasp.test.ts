import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { buildCsvReport } from "@/features/web-security/formatters";
import {
  buildSafeTlsConnectOptions,
  runWebSecurityScan,
  splitCombinedSetCookieHeader,
} from "@/lib/tools/web-security";
import { generateWebRemediationSnippets } from "@/lib/tools/web-remediation-snippets";
import {
  evaluateCookiePrefixScope,
  evaluateCspDirectives,
  evaluateDeprecatedHeaders,
  evaluateTlsCipherStrength,
  getFindingStandardReference,
  isCspFrameAncestorsStrict,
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

    const weakTls13Ccm8 = evaluateTlsCipherStrength("TLSv1.3", "TLS_AES_128_CCM_8_SHA256");
    expect(weakTls13Ccm8.strength).toBe("weak");
  });

  it("evaluates CSP hardening directives per OWASP CSP Cheat Sheet & ASVS V14.4.3 and rejects wildcard bypasses", () => {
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

    const wildcardBypass = evaluateCspDirectives(
      "default-src 'self'; object-src *; base-uri *; frame-ancestors 'self' *; form-action https:",
    );
    expect(wildcardBypass.missingHardeningDirectives).toEqual(
      expect.arrayContaining([
        "object-src 'none'",
        "base-uri 'self'",
        "frame-ancestors 'none'",
        "form-action 'self'",
      ]),
    );
    expect(isCspFrameAncestorsStrict("frame-ancestors 'self' *")).toBe(false);
    expect(isCspFrameAncestorsStrict("frame-ancestors 'none'")).toBe(true);
    expect(isCspFrameAncestorsStrict("frame-ancestors 'self' https://portal.contoh.id")).toBe(true);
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
        "expect-ct": "max-age=86400",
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
    expect(report.deprecatedHeaders?.map((d) => d.header)).toEqual([
      "x-xss-protection",
      "expect-ct",
    ]);

    // Critical finding must cap score <= 59 and prevent Grade A/B/C.
    expect(report.securityScore).toBeLessThanOrEqual(59);
    expect(["D", "F"]).toContain(report.grade);

    const findingIds = report.findings.map((f) => f.id);
    // All finding IDs must be strictly unique (no duplicate React keys for multiple deprecated headers).
    expect(new Set(findingIds).size).toBe(findingIds.length);
    expect(findingIds).toEqual(
      expect.arrayContaining([
        "cors-reflected-origin-credentials",
        "tls-weak-cipher",
        "header-csp-directives",
        "header-deprecated-x-xss-protection",
        "header-deprecated-expect-ct",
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
    expect(csv).toContain('"OWASP Top 10","OWASP ASVS","CWE","OWASP WSTG"');
    expect(csv).toContain("CWE-942");
    expect(csv).toContain("CWE-327");
    expect(csv).toContain("WSTG-CLNT-07");

    // Category scores must reflect weak TLS cipher and deprecated/CSP hardening signals.
    const tlsCategory = report.categoryScores.find((c) => c.id === "tls");
    expect(tlsCategory?.score).toBeLessThan(100);
  });

  it("sends Origin: null probe to catch sandboxed iframe CORS bypass and factors cookie prefix into ASVS V3", async () => {
    const seenOrigins: string[] = [];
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
      if (url === "http://null-cors.id/") {
        return new Response(null, {
          status: 301,
          headers: { location: "https://null-cors.id/" },
        });
      }

      const reqHeaders = new Headers(init?.headers);
      const sentOrigin = reqHeaders.get("origin");
      if (sentOrigin) seenOrigins.push(sentOrigin);

      const headers = new Headers({
        "content-type": "text/html",
        "strict-transport-security": "max-age=31536000; includeSubDomains",
        "content-security-policy":
          "default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
        "x-frame-options": "DENY",
        "x-content-type-options": "nosniff",
        "referrer-policy": "strict-origin-when-cross-origin",
        "permissions-policy": "camera=()",
        "cache-control": "private, no-store",
      });
      headers.append("set-cookie", "session_id=abc; Path=/; Domain=.null-cors.id; Secure; HttpOnly; SameSite=Lax");

      if (sentOrigin === "null") {
        headers.set("access-control-allow-origin", "null");
        headers.set("access-control-allow-credentials", "true");
      }

      return new Response("<!doctype html><html><body>OK</body></html>", {
        status: 200,
        headers,
      });
    }) as unknown as typeof fetch;

    const report = await runWebSecurityScan(
      { targetUrl: "https://null-cors.id" },
      {
        fetchImpl: fakeFetch,
        dnsLookupImpl: async () => [{ address: "93.184.216.34" }],
        dnsTxtLookupImpl: async () => [],
        dnsCaaLookupImpl: async () => [],
        tlsInspectImpl: async () => ({
          inspected: true,
          protocol: "TLSv1.3",
          cipherName: "TLS_AES_256_GCM_SHA384",
          subjectCn: "null-cors.id",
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

    expect(seenOrigins).toContain("null");
    expect(report.corsAudit.allowsNullOrigin).toBe(true);
    expect(report.corsAudit.status).toBe("fail");
    expect(report.corsAudit.missingVaryOrigin).toBe(true);

    const nullCorsFinding = report.findings.find((f) => f.id === "cors-null-origin");
    expect(nullCorsFinding?.severity).toBe("Critical");
    expect(nullCorsFinding?.owaspTop10).toBe("A01:2021 Broken Access Control");
    expect(report.securityScore).toBeLessThanOrEqual(59);
    expect(report.findings.map((f) => f.id)).toContain("cors-missing-vary-origin");
    expect(report.cookiePrefixFindings).toHaveLength(1);

    // ASVS V3 should reflect 2/3 (cookie flags pass, Cache-Control pass, but cookie prefix/domain scope failed).
    const asvsV3 = report.owaspCompliance?.pillars.find((p) => p.id === "asvs_v3_session");
    expect(asvsV3?.total).toBe(3);
    expect(asvsV3?.passed).toBe(2);
  });

  it("catches CSP default-src unsafe-inline fallback, data:/http: script sources, XFO bypass, TLS inspection errors, and client-readable cookies", async () => {
    const fakeFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("urlscan.io")) {
        return new Response(JSON.stringify({ total: 0, results: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.endsWith("/robots.txt")) {
        return new Response("Not Found", { status: 404 });
      }
      if (url.endsWith("/.well-known/security.txt")) {
        return new Response("Contact: mailto:sec@csp-audit.id\nExpires: 2028-01-01T00:00:00Z\n", {
          status: 200,
          headers: { "content-type": "text/plain" },
        });
      }
      if (url === "http://csp-audit.id/") {
        return new Response("Plain HTTP", { status: 200 });
      }

      const headers = new Headers({
        "content-type": "text/html",
        "content-security-policy":
          "default-src 'self' 'unsafe-inline' data: http://cdn.example; frame-ancestors 'self' *",
        "x-content-type-options": "nosniff",
        "referrer-policy": "strict-origin-when-cross-origin",
        "permissions-policy": "camera=()",
      });
      headers.append("set-cookie", "theme=dark; Path=/; Secure; SameSite=Lax");
      headers.append("set-cookie", "XSRF-TOKEN=abc123; Path=/; Secure; SameSite=Strict");
      return new Response("<!doctype html><html><body>Test</body></html>", {
        status: 200,
        headers,
      });
    }) as unknown as typeof fetch;

    const report = await runWebSecurityScan(
      { targetUrl: "https://csp-audit.id" },
      {
        fetchImpl: fakeFetch,
        dnsLookupImpl: async () => [{ address: "93.184.216.34" }],
        dnsTxtLookupImpl: async () => [],
        dnsCaaLookupImpl: async () => [],
        tlsInspectImpl: async () => ({
          inspected: true,
          protocol: null,
          subjectCn: null,
          issuer: null,
          validTo: null,
          daysRemaining: null,
          isExpired: false,
          authorized: false,
          validStatus: "error",
          error: "TLS handshake timeout.",
        }),
      },
    );

    const cspCheck = report.headers.find((h) => h.header === "content-security-policy");
    expect(cspCheck?.status).toBe("warn");
    expect(cspCheck?.qualityNote).toContain("default-src");
    expect(cspCheck?.qualityNote).toContain("data:");
    expect(cspCheck?.qualityNote).toContain("HTTP");

    // frame-ancestors 'self' * must NOT satisfy X-Frame-Options replacement.
    const xfoCheck = report.headers.find((h) => h.header === "x-frame-options");
    expect(xfoCheck?.status).toBe("fail");

    // TLS error must emit finding and lower TLS category score below 100.
    expect(report.findings.map((f) => f.id)).toContain("tls-inspection-error");
    const tlsCategory = report.categoryScores.find((c) => c.id === "tls");
    expect(tlsCategory?.score).toBeLessThan(60);

    // Client-readable non-session cookies with Secure + SameSite must pass without false-positive HttpOnly failure.
    expect(report.cookieAudit.every((c) => c.status === "pass")).toBe(true);

    // Positive security.txt confirmation must not carry a CWE weakness code.
    const secTxtFound = report.findings.find((f) => f.id === "exposure-security-txt-found");
    expect(secTxtFound).toBeTruthy();
    expect(secTxtFound?.cweId).toBeUndefined();

    // HSTS maps to A02:2021 Cryptographic Failures, and SPF/DMARC reference RFC 7208/7489.
    expect(getFindingStandardReference("header-strict-transport-security").owaspTop10).toBe(
      "A02:2021 Cryptographic Failures",
    );
    expect(getFindingStandardReference("email-auth-spf-missing").owaspAsvs).toBe(
      "RFC 7208 (SPF)",
    );
    expect(getFindingStandardReference("email-auth-dmarc-missing").owaspAsvs).toBe(
      "RFC 7489 (DMARC)",
    );

    // Combined Set-Cookie fallback splits cleanly without breaking Expires weekday commas.
    expect(
      splitCombinedSetCookieHeader(
        "a=1; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/, b=2; Secure; HttpOnly",
      ),
    ).toEqual([
      "a=1; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/",
      "b=2; Secure; HttpOnly",
    ]);
  });

  it("ensures generated remediation CSP passes GUARDIANS own OWASP directive validator and aligns Nginx/Apache/Next.js hardening", () => {
    const snippets = generateWebRemediationSnippets({
      hostname: "contoh.id",
      isHttps: true,
      headers: [
        { header: "content-security-policy", status: "fail", present: false },
      ],
      informationLeakHeaders: ["server"],
      tlsWeakCipher: true,
      hasDeprecatedXssHeader: true,
      sensitiveCacheWarning: true,
      missingCrossOriginIsolation: true,
    });

    const cspMatch = snippets.nginx.match(
      /add_header Content-Security-Policy "([^"]+)" always;/,
    );
    expect(cspMatch?.[1]).toBeTruthy();
    const cspEval = evaluateCspDirectives(cspMatch?.[1] ?? null);
    expect(cspEval.missingHardeningDirectives).toEqual([]);

    expect(snippets.nginx).toContain("ssl_ciphers");
    expect(snippets.nginx).toContain("Cross-Origin-Opener-Policy");
    expect(snippets.apache).toContain('Header always set Cache-Control "private, no-store"');
    expect(snippets.apache).toContain("Cross-Origin-Resource-Policy");
    expect(snippets.nextjs).toContain('"X-XSS-Protection"');
    expect(snippets.nextjs).toContain('"Cache-Control"');
    expect(snippets.nextjs).toContain('"Cross-Origin-Opener-Policy"');
    expect(snippets.nextjs).toContain('"Cross-Origin-Resource-Policy"');
  });

  it("pins TLS connect to SSRF-validated IP and omits SNI servername for IP literals (RFC 6066)", () => {
    const domainOpts = buildSafeTlsConnectOptions("example.com", 443, "93.184.216.34");
    expect(domainOpts.host).toBe("93.184.216.34");
    expect(domainOpts.servername).toBe("example.com");

    const ipv4Opts = buildSafeTlsConnectOptions("1.1.1.1", 443, "1.1.1.1");
    expect(ipv4Opts.host).toBe("1.1.1.1");
    expect(ipv4Opts.servername).toBeUndefined();

    const ipv6Opts = buildSafeTlsConnectOptions("[2606:4700:4700::1111]", 443, "2606:4700:4700::1111");
    expect(ipv6Opts.host).toBe("2606:4700:4700::1111");
    expect(ipv6Opts.servername).toBeUndefined();
  });

  it("verifies GUARDIANS own headers include OWASP object-src, COOP, CORP, and X-XSS-Protection: 0", () => {
    const nextConfigSource = fs.readFileSync(
      path.join(process.cwd(), "next.config.ts"),
      "utf8",
    );
    // The CSP moved to a per-request policy (nonce) built in src/lib/http/csp.ts.
    const cspSource = fs.readFileSync(path.join(process.cwd(), "src/lib/http/csp.ts"), "utf8");
    expect(cspSource).toContain("object-src 'none'");
    expect(nextConfigSource).toContain("Cross-Origin-Opener-Policy");
    expect(nextConfigSource).toContain("Cross-Origin-Resource-Policy");
    expect(nextConfigSource).toContain("X-XSS-Protection");
  });
});
