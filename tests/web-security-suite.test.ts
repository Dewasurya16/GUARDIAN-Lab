import { describe, expect, it, vi } from "vitest";
import {
  buildCsvReport,
  defangIndicator,
  escapeCsvCell,
} from "@/features/web-security/formatters";
import {
  MAX_WEB_SCAN_TIMEOUT_MS,
  assertSafePublicHost,
  assertSafePublicPort,
  assertSafePublicUrl,
  clampScanTimeoutMs,
  isBlockedIpAddress,
  normalizeWebTargetUrl,
} from "@/lib/tools/ssrf-guard";
import { SlidingWindowRateLimiter } from "@/lib/tools/web-rate-limiter";
import { runWebSecurityScan } from "@/lib/tools/web-security";
import {
  detectIndicatorKind,
  runBulkThreatIntelligenceCheck,
  runThreatIntelligenceCheck,
} from "@/lib/tools/web-threat-intel";

describe("Web Security SSRF Guard", () => {
  it("blocks localhost, loopback, RFC1918, cloud metadata, NAT64, expanded IPv6 mapped, and reserved IPs", () => {
    const blockedIps = [
      "127.0.0.1",
      "127.255.255.1",
      "10.0.0.1",
      "10.255.1.5",
      "192.168.0.1",
      "192.168.100.42",
      "172.16.0.1",
      "172.31.255.254",
      "169.254.169.254",
      "0.0.0.0",
      "100.64.0.1",
      "198.18.0.1",
      "255.255.255.255",
      "::1",
      "::",
      "fc00::1",
      "fd12:3456::1",
      "fe80::1",
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
      "0000:0000:0000:0000:0000:ffff:169.254.169.254",
      "::127.0.0.1",
      "64:ff9b::127.0.0.1",
      "64:ff9b::7f00:1",
    ];

    for (const ip of blockedIps) {
      expect(isBlockedIpAddress(ip), `Expected ${ip} to be blocked`).toBe(true);
    }

    expect(isBlockedIpAddress("93.184.216.34")).toBe(false);
    expect(isBlockedIpAddress("1.1.1.1")).toBe(false);
    expect(isBlockedIpAddress("172.15.255.255")).toBe(false);
    expect(isBlockedIpAddress("172.32.0.1")).toBe(false);
  });

  it("rejects private URLs, non-web sensitive ports, and DNS records resolving to private/metadata IPs", async () => {
    const blockedUrls = [
      "http://localhost:3000/admin",
      "http://127.0.0.1/secret",
      "http://10.10.10.10/internal",
      "http://192.168.1.1/router",
      "http://172.20.10.2/api",
      "http://169.254.169.254/latest/meta-data",
      "http://[::1]:8080/",
      "http://[::ffff:169.254.169.254]/",
      "https://intranet.local/login",
      "https://db.internal/health",
      "http://example.com:6379/",
      "http://example.com:22/",
    ];

    for (const url of blockedUrls) {
      await expect(assertSafePublicUrl(url)).rejects.toThrow(/SSRF Guard/);
    }

    await expect(
      assertSafePublicHost("rebind.attacker.example", async () => [
        { address: "169.254.169.254" },
      ]),
    ).rejects.toThrow(/SSRF Guard/);

    const resolved = await assertSafePublicHost("example.com", async () => [
      { address: "93.184.216.34" },
    ]);
    expect(resolved).toEqual(["93.184.216.34"]);
  });

  it("enforces maximum 8 second timeout budget", () => {
    expect(MAX_WEB_SCAN_TIMEOUT_MS).toBe(8_000);
    expect(clampScanTimeoutMs(undefined)).toBe(8_000);
    expect(clampScanTimeoutMs(15_000)).toBe(8_000);
    expect(clampScanTimeoutMs(4_500)).toBe(4_500);
    expect(clampScanTimeoutMs(100)).toBe(1_000);
  });

  it("normalizes bare host:port targets cleanly while preserving and rejecting dangerous URI schemes", async () => {
    expect(normalizeWebTargetUrl("example.com:8443/app")).toBe(
      "https://example.com:8443/app",
    );
    expect(normalizeWebTargetUrl("example.com")).toBe("https://example.com");
    expect(normalizeWebTargetUrl("ftp://example.com/file")).toBe(
      "ftp://example.com/file",
    );
    expect(normalizeWebTargetUrl("javascript:alert(1)")).toBe(
      "javascript:alert(1)",
    );

    await expect(assertSafePublicUrl("ftp://example.com/file")).rejects.toThrow(
      /SSRF Guard/,
    );
    await expect(assertSafePublicUrl("javascript:alert(1)")).rejects.toThrow(
      /SSRF Guard/,
    );
    expect(() => assertSafePublicPort("6379")).toThrow(/SSRF Guard/);
    expect(() => assertSafePublicPort("8443")).not.toThrow();
  });

  it("enforces sliding-window rate limits per user key and recovers after window expiry", () => {
    const limiter = new SlidingWindowRateLimiter(2, 10_000);
    const t0 = 1_000_000;

    const r1 = limiter.check("user-1", t0);
    expect(r1.allowed).toBe(true);
    expect(r1.remaining).toBe(1);

    const r2 = limiter.check("user-1", t0 + 1_000);
    expect(r2.allowed).toBe(true);
    expect(r2.remaining).toBe(0);

    const r3 = limiter.check("user-1", t0 + 2_000);
    expect(r3.allowed).toBe(false);
    expect(r3.retryAfterSeconds).toBeGreaterThanOrEqual(8);

    // Distinct key is unaffected
    expect(limiter.check("user-2", t0 + 2_000).allowed).toBe(true);

    // Window expiry allows new requests
    const r4 = limiter.check("user-1", t0 + 10_500);
    expect(r4.allowed).toBe(true);

    // Weighted batch cost enforcement
    const batchLimiter = new SlidingWindowRateLimiter(5, 10_000);
    expect(batchLimiter.check("batch-user", t0, 3).allowed).toBe(true);
    const overBudget = batchLimiter.check("batch-user", t0 + 500, 3);
    expect(overBudget.allowed).toBe(false);
    expect(overBudget.remaining).toBe(2);
    expect(batchLimiter.check("batch-user", t0 + 500, 2).allowed).toBe(true);
  });

  it("defangs URLs/IPs safely, preserves hashes, and neutralizes CSV formula injection", () => {
    expect(defangIndicator("https://login.bca-palsu.xyz/otp")).toBe(
      "hxxps://login[.]bca-palsu[.]xyz/otp",
    );
    expect(defangIndicator("1.1.1.1")).toBe("1[.]1[.]1[.]1");
    expect(defangIndicator("44d88612fea8a8f36de82e1278abb02f")).toBe(
      "44d88612fea8a8f36de82e1278abb02f",
    );

    expect(escapeCsvCell("=CMD|' /C calc'!A0")).toBe("\"'=CMD|' /C calc'!A0\"");
    expect(escapeCsvCell("+SUM(A1:A2)")).toBe("\"'\"+SUM(A1:A2)\"".replace("'\"+", "'+"));
    expect(escapeCsvCell('normal "quoted" text')).toBe('"normal ""quoted"" text"');

    const csv = buildCsvReport({
      scanType: "threat",
      targetLabel: "Cek Massal (1 indikator)",
      scannedAt: new Date().toISOString(),
      threatBatch: {
        items: [
          {
            indicator: "https://phish.example.xyz/login",
            status: "blocked",
            errorMessage: "=HYPERLINK(\"http://evil\")",
          },
        ],
        summary: { total: 1, aman: 0, mencurigakan: 0, berbahaya: 0, blockedOrError: 1 },
        scannedAt: new Date().toISOString(),
      },
    });
    expect(csv).toContain("hxxps://phish[.]example[.]xyz/login");
    expect(csv).toContain("\"'=HYPERLINK");
  });
});

describe("Enhanced Passive Website Vulnerability Scanner", () => {
  it("analyzes headers, Cookie/CORS, SPF/DMARC, redirected robots.txt, security.txt, findings, and tailored fix snippets", async () => {
    const fakeFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("urlscan.io")) {
        return new Response(JSON.stringify({ total: 1, results: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url === "https://contoh.id/robots.txt") {
        return new Response(null, {
          status: 301,
          headers: { location: "https://www.contoh.id/robots.txt" },
        });
      }
      if (url === "https://www.contoh.id/robots.txt") {
        return new Response("User-agent: *\nDisallow: /admin\nDisallow: /backup\n", {
          status: 200,
          headers: { "content-type": "text/plain" },
        });
      }
      if (url.endsWith("/.well-known/security.txt")) {
        return new Response(
          "Contact: mailto:security@contoh.id\nExpires: 2027-01-01T00:00:00Z\n",
          {
            status: 200,
            headers: { "content-type": "text/plain" },
          },
        );
      }
      const headers = new Headers({
        server: "nginx/1.24.0",
        "x-powered-by": "Express",
        "strict-transport-security": "max-age=60",
        "content-security-policy": "default-src * 'unsafe-eval'",
        "x-content-type-options": "nosniff",
        "access-control-allow-origin": "*",
        "access-control-allow-credentials": "true",
      });
      headers.append("set-cookie", "session_id=abc123; Path=/");
      return new Response("<html><body>Halo</body></html>", {
        status: 200,
        headers,
      });
    }) as unknown as typeof fetch;

    const report = await runWebSecurityScan(
      { targetUrl: "contoh.id" },
      {
        fetchImpl: fakeFetch,
        dnsLookupImpl: async () => [{ address: "93.184.216.34" }],
        dnsTxtLookupImpl: async (hostname) => {
          if (hostname === "_dmarc.contoh.id") {
            return [["v=DMARC1; p=none; rua=mailto:dmarc@contoh.id"]];
          }
          return [["v=spf1 +all"]];
        },
        dnsCaaLookupImpl: async () => [],
        tlsInspectImpl: async () => ({
          inspected: true,
          protocol: "TLSv1.2",
          subjectCn: "contoh.id",
          issuer: "Let's Encrypt",
          validFrom: new Date(Date.now() - 30 * 86_400_000).toISOString(),
          validTo: new Date(Date.now() + 10 * 86_400_000).toISOString(),
          daysRemaining: 10,
          isExpired: false,
          authorized: true,
          isSelfSigned: false,
        }),
      },
    );

    expect(report.isHttps).toBe(true);
    expect(report.detectedTechnologies.map((t) => t.sourceHeader)).toEqual(
      expect.arrayContaining(["server", "x-powered-by"]),
    );
    expect(report.publicFiles.robotsTxt.found).toBe(true);
    expect(report.publicFiles.securityTxt.found).toBe(true);

    expect(report.cookieAudit).toHaveLength(1);
    expect(report.cookieAudit[0]?.status).toBe("fail");
    expect(report.corsAudit.status).toBe("fail");
    expect(report.emailAuthPosture.spf.status).toBe("fail");
    expect(report.emailAuthPosture.dmarc.policy).toBe("none");

    expect(report.findings.map((f) => f.id)).toEqual(
      expect.arrayContaining([
        "cookie-security-flags",
        "cors-wildcard-credentials",
        "email-auth-spf-permissive",
      ]),
    );
    expect(report.fixSnippets.nginx).toContain("server_name contoh.id;");
    expect(report.fixSnippets.nginx).toContain("proxy_cookie_flags");
    expect(report.fixSnippets.apache).toContain("Header always set");
    expect(report.fixSnippets.nextjs).toContain("poweredByHeader: false");
  });

  it("blocks open-redirect SSRF attempts to cloud metadata and non-web ports during website scan", async () => {
    const fakeMetadataFetch = vi.fn(async () => {
      return new Response(null, {
        status: 302,
        headers: { location: "http://169.254.169.254/latest/meta-data" },
      });
    }) as unknown as typeof fetch;

    await expect(
      runWebSecurityScan(
        { targetUrl: "https://redirector.example.org" },
        {
          fetchImpl: fakeMetadataFetch,
          dnsLookupImpl: async () => [{ address: "93.184.216.34" }],
        },
      ),
    ).rejects.toThrow(/SSRF Guard/);

    const fakePortFetch = vi.fn(async () => {
      return new Response(null, {
        status: 302,
        headers: { location: "http://93.184.216.34:6379/" },
      });
    }) as unknown as typeof fetch;

    await expect(
      runWebSecurityScan(
        { targetUrl: "https://redirector.example.org" },
        {
          fetchImpl: fakePortFetch,
          dnsLookupImpl: async () => [{ address: "93.184.216.34" }],
        },
      ),
    ).rejects.toThrow(/SSRF Guard/);
  });

  it("audits passive HTML risks (Mixed Content, HTTP form, missing SRI, meta generator), Port-80 HTTP->HTTPS redirect, and 5 category scores", async () => {
    const sampleHtml = [
      "<!doctype html><html><head>",
      '<meta name="generator" content="WordPress 6.5.2" />',
      '<script src="http://cdn.insecure.example/tracker.js"></script>',
      '<script src="https://cdn.thirdparty.example/widget.js"></script>',
      "</head><body>",
      '<form action="http://contoh.id/login" method="POST"></form>',
      "</body></html>",
    ].join("\n");

    const fakeFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url === "http://contoh.id/") {
        return new Response(null, {
          status: 301,
          headers: { location: "https://contoh.id/" },
        });
      }
      if (url.includes("urlscan.io")) {
        return new Response(JSON.stringify({ total: 0, results: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.endsWith("/robots.txt") || url.endsWith("security.txt")) {
        return new Response("Not Found", { status: 404 });
      }
      return new Response(sampleHtml, {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "strict-transport-security": "max-age=31536000; includeSubDomains",
          "content-security-policy": "default-src 'self'",
          "x-frame-options": "DENY",
          "x-content-type-options": "nosniff",
          "referrer-policy": "strict-origin-when-cross-origin",
          "permissions-policy": "geolocation=(), camera=()",
        },
      });
    }) as unknown as typeof fetch;

    const report = await runWebSecurityScan(
      { targetUrl: "https://contoh.id" },
      {
        fetchImpl: fakeFetch,
        dnsLookupImpl: async () => [{ address: "93.184.216.34" }],
        dnsTxtLookupImpl: async () => [],
        dnsCaaLookupImpl: async () => [],
        tlsInspectImpl: async () => ({
          inspected: true,
          protocol: "TLSv1.3",
          subjectCn: "contoh.id",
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

    expect(report.httpToHttpsCheck.status).toBe("enforced");
    expect(report.htmlAudit.inspected).toBe(true);
    expect(report.htmlAudit.mixedContentUrls).toContain(
      "http://cdn.insecure.example/tracker.js",
    );
    expect(report.htmlAudit.insecureFormActions).toContain(
      "http://contoh.id/login",
    );
    expect(report.htmlAudit.externalScriptsWithoutSri).toContain(
      "https://cdn.thirdparty.example/widget.js",
    );
    expect(report.htmlAudit.metaGenerator).toBe("WordPress 6.5.2");
    expect(report.findings.map((f) => f.id)).toEqual(
      expect.arrayContaining([
        "html-mixed-content",
        "html-insecure-form",
        "html-missing-sri",
        "html-meta-generator",
      ]),
    );
    expect(report.categoryScores).toHaveLength(5);
    expect(report.categoryScores.find((c) => c.id === "html")?.score).toBeLessThan(50);
  });

  it("audits Browser Isolation (COOP/CORP), sensitive Cookie Cache-Control, DNS CAA, Reverse Tabnabbing, CSP subdomain wildcard accuracy, and rejects cross-domain Port-80 redirect", async () => {
    const htmlWithTabnabbing = [
      "<!doctype html><html><body>",
      '<a href="https://partner.outside.test/promo" target="_blank">Promo</a>',
      '<a href="https://safe.outside.test/docs" target="_blank" rel="noopener noreferrer">Docs</a>',
      "</body></html>",
    ].join("\n");

    const fakeFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url === "http://contoh.id/") {
        // Cross-domain redirect should NOT be credited as same-domain HTTPS enforcement.
        return new Response(null, {
          status: 302,
          headers: { location: "https://unrelated-evil.example/" },
        });
      }
      if (url.includes("urlscan.io")) {
        return new Response(JSON.stringify({ total: 0, results: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.endsWith("/robots.txt") || url.endsWith("security.txt")) {
        return new Response("Not Found", { status: 404 });
      }
      const headers = new Headers({
        "content-type": "text/html",
        "strict-transport-security": "max-age=31536000; includeSubDomains",
        // Subdomain wildcard https://*.contoh.id must PASS (not false-positive as bare '*')
        "content-security-policy": "default-src 'self' https://*.contoh.id",
        "x-frame-options": "DENY",
        "x-content-type-options": "nosniff",
        "referrer-policy": "strict-origin-when-cross-origin",
        "permissions-policy": "camera=()",
        "cross-origin-opener-policy": "same-origin",
        "cross-origin-resource-policy": "same-origin",
        "cache-control": "public, max-age=3600",
      });
      headers.append("set-cookie", "sid=xyz; Secure; HttpOnly; SameSite=Lax");
      return new Response(htmlWithTabnabbing, { status: 200, headers });
    }) as unknown as typeof fetch;

    const report = await runWebSecurityScan(
      { targetUrl: "https://contoh.id" },
      {
        fetchImpl: fakeFetch,
        dnsLookupImpl: async () => [{ address: "93.184.216.34" }],
        dnsTxtLookupImpl: async () => [],
        dnsCaaLookupImpl: async () => [{ critical: 0, issue: "letsencrypt.org" }],
        tlsInspectImpl: async () => ({
          inspected: true,
          protocol: "TLSv1.3",
          cipherName: "TLS_AES_256_GCM_SHA384",
          subjectCn: "contoh.id",
          subjectAltNames: ["contoh.id", "www.contoh.id"],
          issuer: "Let's Encrypt",
          validFrom: new Date(Date.now() - 5 * 86_400_000).toISOString(),
          validTo: new Date(Date.now() + 85 * 86_400_000).toISOString(),
          daysRemaining: 85,
          isExpired: false,
          authorized: true,
          isSelfSigned: false,
          validStatus: "valid",
        }),
      },
    );

    const cspHeader = report.headers.find((h) => h.header === "content-security-policy");
    expect(cspHeader?.status).toBe("pass");
    expect(report.httpToHttpsCheck.status).toBe("not_enforced");
    expect(report.browserIsolation.isolationScore).toBe(75);
    expect(report.browserIsolation.sensitiveCacheWarning).toBe(true);
    expect(report.caaAudit.present).toBe(true);
    expect(report.caaAudit.issuers).toContain("letsencrypt.org");
    expect(report.htmlAudit.unsafeBlankLinks).toEqual([
      "https://partner.outside.test/promo",
    ]);
    expect(report.findings.map((f) => f.id)).toEqual(
      expect.arrayContaining([
        "html-reverse-tabnabbing",
        "cache-sensitive-cookie-response",
      ]),
    );
    expect(report.fixSnippets.nginx).toContain('add_header Cache-Control "private, no-store" always;');
    expect(report.fixSnippets.nginx).toContain("listen 80;");
  });
});

describe("Threat Intelligence Checker & Redirect Chain Tracer", () => {
  it("classifies URL, domain, IP, MD5, and SHA-256 indicators accurately", () => {
    expect(detectIndicatorKind("https://portal.example.com/login")).toBe("url");
    expect(detectIndicatorKind("example.com")).toBe("domain");
    expect(detectIndicatorKind("8.8.8.8")).toBe("ip");
    expect(detectIndicatorKind("44d88612fea8a8f36de82e1278abb02f")).toBe("md5");
    expect(
      detectIndicatorKind(
        "275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f",
      ),
    ).toBe("sha256");
  });

  it("strips embedded user:pass@ credentials before tracing while flagging '@' phishing indicator", async () => {
    const requestedUrls: string[] = [];
    const fakeFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes("rdap.org")) return new Response("{}", { status: 404 });
      return new Response("ok", { status: 200 });
    }) as unknown as typeof fetch;

    const report = await runThreatIntelligenceCheck(
      { indicator: "https://bca.co.id:secret@verify-login.xyz/signin" },
      {
        fetchImpl: fakeFetch,
        dnsLookupImpl: async () => [{ address: "93.184.216.34" }],
        dnsResolver: {
          resolveA: async () => ["93.184.216.34"],
          resolveAAAA: async () => [],
          resolveMx: async () => [],
          resolveTxt: async () => [],
        },
        virusTotalApiKey: "",
        googleSafeBrowsingApiKey: "",
      },
    );

    expect(requestedUrls.some((u) => u.includes("bca.co.id"))).toBe(false);
    expect(report.indicators.map((i) => i.id)).toContain("heuristic-at-symbol");
    expect(report.reputationStatus).not.toBe("Aman");
  });

  it("traces multi-hop redirects safely, flags phishing heuristics, and runs graceful fallback when API keys are blank", async () => {
    const fakeFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.startsWith("https://bit.ly/cek-hadiah")) {
        return new Response(null, {
          status: 301,
          headers: {
            location: "http://login.verify.akun.bca-hadiah.xyz/klaim-otp",
          },
        });
      }
      if (url.includes("rdap.org")) {
        return new Response(
          JSON.stringify({
            status: ["active"],
            events: [
              {
                eventAction: "registration",
                eventDate: new Date(Date.now() - 5 * 86_400_000).toISOString(),
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("ok", { status: 200 });
    }) as unknown as typeof fetch;

    const report = await runThreatIntelligenceCheck(
      { indicator: "https://bit.ly/cek-hadiah" },
      {
        fetchImpl: fakeFetch,
        dnsLookupImpl: async () => [{ address: "93.184.216.34" }],
        dnsResolver: {
          resolveA: async () => ["93.184.216.34"],
          resolveAAAA: async () => [],
          resolveMx: async () => [],
          resolveTxt: async () => [],
        },
        virusTotalApiKey: "",
        googleSafeBrowsingApiKey: "",
      },
    );

    expect(report.demoFallbackActive).toBe(true);
    expect(report.demoFallbackNotice).toContain("Mode Demo / Heuristik Lokal");
    expect(report.reputationStatus).toBe("Berbahaya");
    expect(report.redirectTrace?.totalHops).toBeGreaterThanOrEqual(2);
    expect(report.redirectTrace?.hasProtocolDowngrade).toBe(true);
    expect(report.redirectTrace?.hasCrossDomainJump).toBe(true);
    expect(report.threatFeeds.every((f) => f.mode === "demo_local_heuristic")).toBe(true);
  });

  it("stops redirect tracer when an open redirect points to a private/metadata IP and supports live VT + Safe Browsing", async () => {
    const ssrfRedirectFetch = vi.fn(async () => {
      return new Response(null, {
        status: 302,
        headers: { location: "http://169.254.169.254/latest/meta-data" },
      });
    }) as unknown as typeof fetch;

    const ssrfReport = await runThreatIntelligenceCheck(
      { indicator: "https://public-hop.example.org/go" },
      {
        fetchImpl: ssrfRedirectFetch,
        dnsLookupImpl: async () => [{ address: "93.184.216.34" }],
        dnsResolver: {
          resolveA: async () => ["93.184.216.34"],
          resolveAAAA: async () => [],
          resolveMx: async () => [],
          resolveTxt: async () => [],
        },
        virusTotalApiKey: "",
        googleSafeBrowsingApiKey: "",
      },
    );
    expect(ssrfReport.redirectTrace?.blockedBySsrf).toBe(true);

    const liveFeedFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("virustotal.com")) {
        return new Response(
          JSON.stringify({
            data: {
              attributes: {
                last_analysis_stats: {
                  malicious: 9,
                  suspicious: 1,
                  harmless: 60,
                  undetected: 10,
                },
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("safebrowsing.googleapis.com")) {
        return new Response(
          JSON.stringify({
            matches: [
              {
                threatType: "SOCIAL_ENGINEERING",
                platformType: "ANY_PLATFORM",
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("rdap.org")) {
        return new Response("{}", { status: 404 });
      }
      return new Response("ok", { status: 200 });
    }) as unknown as typeof fetch;

    const liveReport = await runThreatIntelligenceCheck(
      { indicator: "https://phish-live.example.org/signin" },
      {
        fetchImpl: liveFeedFetch,
        dnsLookupImpl: async () => [{ address: "93.184.216.34" }],
        dnsResolver: {
          resolveA: async () => ["93.184.216.34"],
          resolveAAAA: async () => [],
          resolveMx: async () => [],
          resolveTxt: async () => [],
        },
        virusTotalApiKey: "vt-test-key",
        googleSafeBrowsingApiKey: "gsb-test-key",
      },
    );

    expect(liveReport.demoFallbackActive).toBe(false);
    expect(liveReport.reputationStatus).toBe("Berbahaya");
    expect(liveReport.threatFeeds.every((f) => f.mode === "live_api")).toBe(true);
    expect(liveReport.threatFeeds.every((f) => f.flagged)).toBe(true);

    const hashReport = await runThreatIntelligenceCheck(
      { indicator: "44d88612fea8a8f36de82e1278abb02f" },
      { virusTotalApiKey: "", googleSafeBrowsingApiKey: "" },
    );
    expect(hashReport.indicatorKind).toBe("md5");
    expect(hashReport.reputationStatus).toBe("Berbahaya");
    expect(hashReport.demoFallbackActive).toBe(true);
  });

  it("blocks redirect hops to non-web ports (e.g. Redis 6379) in Threat Intelligence Tracer", async () => {
    const portRedirectFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("rdap.org")) return new Response("{}", { status: 404 });
      return new Response(null, {
        status: 302,
        headers: { location: "http://93.184.216.34:6379/" },
      });
    }) as unknown as typeof fetch;

    const report = await runThreatIntelligenceCheck(
      { indicator: "https://hop-port.example.org/r" },
      {
        fetchImpl: portRedirectFetch,
        dnsLookupImpl: async () => [{ address: "93.184.216.34" }],
        dnsResolver: {
          resolveA: async () => ["93.184.216.34"],
          resolveAAAA: async () => [],
          resolveMx: async () => [],
          resolveTxt: async () => [],
        },
        virusTotalApiKey: "",
        googleSafeBrowsingApiKey: "",
      },
    );

    expect(report.redirectTrace?.blockedBySsrf).toBe(true);
    expect(report.redirectTrace?.blockReason).toMatch(/port non-web/i);
  });

  it("runs bulk multi-indicator threat check with SSRF isolation and deduplication", async () => {
    const batch = await runBulkThreatIntelligenceCheck(
      {
        indicators: [
          "44d88612fea8a8f36de82e1278abb02f",
          "44d88612fea8a8f36de82e1278abb02f",
          "1.1.1.1",
          "169.254.169.254",
        ],
      },
      {
        fetchImpl: (async () => new Response("{}", { status: 404 })) as unknown as typeof fetch,
        virusTotalApiKey: "",
        googleSafeBrowsingApiKey: "",
      },
    );

    expect(batch.summary.total).toBe(3);
    expect(batch.summary.berbahaya).toBe(1);
    expect(batch.summary.aman).toBe(1);
    expect(batch.summary.blockedOrError).toBe(1);

    const blocked = batch.items.find((item) => item.indicator === "169.254.169.254");
    expect(blocked?.status).toBe("blocked");
    expect(blocked?.errorMessage).toMatch(/SSRF Guard/i);
  });

  it("rejects dangerous non-HTTP URI schemes (file://, ftp://) cleanly in Threat Intelligence Checker", async () => {
    await expect(
      runThreatIntelligenceCheck({ indicator: "file:///etc/passwd" }),
    ).rejects.toThrow(/SSRF Guard/);
    await expect(
      runThreatIntelligenceCheck({ indicator: "ftp://example.com/payload.bin" }),
    ).rejects.toThrow(/SSRF Guard/);
  });
});
