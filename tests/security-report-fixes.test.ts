import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET as healthGet } from "@/app/api/health/route";
import { buildContentSecurityPolicy } from "@/lib/http/csp";
import { config, middleware } from "@/middleware";

describe("public /api/health (security report, finding 1)", () => {
  it("returns only liveness fields, nothing about providers, routing policy or queues", async () => {
    const body = await (await healthGet()).json();
    expect(Object.keys(body).sort()).toEqual(["status", "timestamp"]);
    expect(body.status).toBe("ok");
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
  });
});

describe("dashboard redirect behind a proxy (security report, finding 2)", () => {
  // Next.js standalone builds request.url from its own bind address (https://localhost:3000 in
  // production); the proxy's Host header carries the address the visitor used. A relative Location
  // is not an option: Next.js parses middleware redirects with new URL() and answers 500.
  it("redirects to the public host, never the internal origin", () => {
    const request = new NextRequest("https://localhost:3000/dashboard/kasus", {
      headers: { host: "guardians.my.id", "x-forwarded-proto": "https" },
    });
    const response = middleware(request);
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://guardians.my.id/login?next=%2Fdashboard%2Fkasus",
    );
  });

  it("prefers X-Forwarded-Host when a proxy rewrites Host", () => {
    const request = new NextRequest("https://localhost:3000/dashboard", {
      headers: { host: "localhost:3000", "x-forwarded-host": "guardians.my.id", "x-forwarded-proto": "https" },
    });
    expect(middleware(request).headers.get("location")).toBe(
      "https://guardians.my.id/login?next=%2Fdashboard",
    );
  });

  it("uses the configured public APP_URL over any client-supplied host in production", () => {
    vi.stubEnv("APP_URL", "https://guardians.my.id");
    vi.stubEnv("NODE_ENV", "production");
    try {
      const request = new NextRequest("https://localhost:3000/dashboard", {
        headers: { host: "evil.example", "x-forwarded-host": "evil.example" },
      });
      expect(middleware(request).headers.get("location")).toBe(
        "https://guardians.my.id/login?next=%2Fdashboard",
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("ignores APP_URL outside production, so a local dev server never redirects to the live site", () => {
    vi.stubEnv("APP_URL", "https://guardians.my.id");
    vi.stubEnv("NODE_ENV", "development");
    try {
      const request = new NextRequest("http://localhost:3000/dashboard", { headers: { host: "localhost:3000" } });
      expect(middleware(request).headers.get("location")).toBe("http://localhost:3000/login?next=%2Fdashboard");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("ignores a localhost APP_URL (the dev default) so LAN testing still redirects to the host in use", () => {
    vi.stubEnv("APP_URL", "http://localhost:3000");
    try {
      const request = new NextRequest("http://localhost:3000/dashboard", {
        headers: { host: "192.168.1.20:3000" },
      });
      expect(middleware(request).headers.get("location")).toBe(
        "http://192.168.1.20:3000/login?next=%2Fdashboard",
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("runs on every dashboard path, including ones with a dot in the last segment", () => {
    expect(config.matcher).toContain("/dashboard/:path*");
  });

  it("ignores a malformed host header and falls back to the request URL", () => {
    const request = new NextRequest("http://localhost:3000/dashboard", {
      headers: { host: "evil.example/@x" },
    });
    expect(middleware(request).headers.get("location")).toBe(
      "http://localhost:3000/login?next=%2Fdashboard",
    );
  });
});

describe("Content-Security-Policy (security report, finding 4)", () => {
  it("allows scripts only from self or with the request nonce in production", () => {
    const csp = buildContentSecurityPolicy({ nonce: "abc123", isDev: false });
    const scriptSrc = csp.split("; ").find((d) => d.startsWith("script-src "));
    expect(scriptSrc).toBe("script-src 'self' 'nonce-abc123'");
    expect(csp).not.toContain("unsafe-inline' 'wasm");
    expect(csp).not.toContain("wasm-unsafe-eval");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
  });

  it("adds only unsafe-eval in development, which webpack HMR needs", () => {
    const scriptSrc = buildContentSecurityPolicy({ nonce: "n", isDev: true })
      .split("; ")
      .find((d) => d.startsWith("script-src "));
    expect(scriptSrc).toBe("script-src 'self' 'nonce-n' 'unsafe-eval'");
  });

  it("gives every page request a fresh nonce, in the response header and to the renderer", () => {
    const first = middleware(new NextRequest("http://localhost:3000/login"));
    const second = middleware(new NextRequest("http://localhost:3000/login"));
    const nonceOf = (csp: string | null) => /'nonce-([^']+)'/.exec(csp ?? "")?.[1];
    const a = nonceOf(first.headers.get("content-security-policy"));
    const b = nonceOf(second.headers.get("content-security-policy"));
    expect(a).toBeTruthy();
    expect(a).not.toBe(b);
    expect(first.headers.get("x-middleware-request-x-nonce")).toBe(a);
  });
});
