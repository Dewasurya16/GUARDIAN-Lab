import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  RECAPTCHA_VERIFY_URL,
  getRecaptchaConfigStatus,
  getRecaptchaSiteKey,
  verifyRecaptchaToken,
} from "@/lib/auth/recaptcha";
import { buildContentSecurityPolicy } from "@/lib/http/csp";
import { middleware } from "@/middleware";

describe("Google reCAPTCHA v2 config & verification (src/lib/auth/recaptcha.ts)", () => {
  it("classifies disabled, enabled, and misconfigured states fail-closed", () => {
    expect(getRecaptchaConfigStatus({})).toBe("disabled");
    expect(
      getRecaptchaConfigStatus({
        NEXT_PUBLIC_RECAPTCHA_SITE_KEY: "your-recaptcha-site-key-placeholder",
        RECAPTCHA_SECRET_KEY: "your-recaptcha-secret-key-placeholder",
      }),
    ).toBe("disabled");
    expect(
      getRecaptchaSiteKey({
        NEXT_PUBLIC_RECAPTCHA_SITE_KEY: "your-recaptcha-site-key-placeholder",
      }),
    ).toBeNull();

    // Only one key present => fail-closed misconfigured
    expect(
      getRecaptchaConfigStatus({
        NEXT_PUBLIC_RECAPTCHA_SITE_KEY: "6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI",
      }),
    ).toBe("misconfigured");
    expect(
      getRecaptchaConfigStatus({
        RECAPTCHA_SECRET_KEY: "6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe",
      }),
    ).toBe("misconfigured");

    expect(
      getRecaptchaConfigStatus({
        NEXT_PUBLIC_RECAPTCHA_SITE_KEY: "6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI",
        RECAPTCHA_SECRET_KEY: "6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe",
      }),
    ).toBe("enabled");
  });

  it("rejects empty tokens immediately without calling Google", async () => {
    const fetchMock = vi.fn();
    const res = await verifyRecaptchaToken({
      token: "   ",
      secretKey: "test-secret-key",
      fetchFn: fetchMock,
    });

    expect(res).toMatchObject({
      ok: false,
      status: 400,
      code: "CAPTCHA_REQUIRED",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("verifies valid tokens with form-encoded secret, response, and optional remoteip", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const res = await verifyRecaptchaToken({
      token: "valid-token-abc",
      secretKey: "secret-xyz",
      remoteIp: "203.0.113.10",
      fetchFn: fetchMock,
    });

    expect(res).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(RECAPTCHA_VERIFY_URL);
    expect(init.method).toBe("POST");
    const params = new URLSearchParams(String(init.body));
    expect(params.get("secret")).toBe("secret-xyz");
    expect(params.get("response")).toBe("valid-token-abc");
    expect(params.get("remoteip")).toBe("203.0.113.10");
  });

  it("maps expired, invalid, misconfigured secret, and upstream outages accurately without leaking secret", async () => {
    const expired = await verifyRecaptchaToken({
      token: "old-token",
      secretKey: "super-secret-value",
      fetchFn: vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ success: false, "error-codes": ["timeout-or-duplicate"] }),
          { status: 200 },
        ),
      ),
    });
    expect(expired).toMatchObject({ ok: false, status: 400, code: "CAPTCHA_EXPIRED" });

    const invalid = await verifyRecaptchaToken({
      token: "bad-token",
      secretKey: "super-secret-value",
      fetchFn: vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ success: false, "error-codes": ["invalid-input-response"] }),
          { status: 200 },
        ),
      ),
    });
    expect(invalid).toMatchObject({ ok: false, status: 400, code: "CAPTCHA_INVALID" });

    const badSecret = await verifyRecaptchaToken({
      token: "tok",
      secretKey: "super-secret-value",
      fetchFn: vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ success: false, "error-codes": ["invalid-input-secret"] }),
          { status: 200 },
        ),
      ),
    });
    expect(badSecret).toMatchObject({ ok: false, status: 503, code: "CAPTCHA_MISCONFIGURED" });
    expect(JSON.stringify(badSecret)).not.toContain("super-secret-value");

    const networkErr = await verifyRecaptchaToken({
      token: "tok",
      secretKey: "super-secret-value",
      fetchFn: vi.fn().mockRejectedValue(new Error("connect ETIMEDOUT")),
    });
    expect(networkErr).toMatchObject({ ok: false, status: 503, code: "CAPTCHA_UNAVAILABLE" });
    expect(JSON.stringify(networkErr)).not.toContain("super-secret-value");
  });
});

describe("reCAPTCHA CSP isolation", () => {
  it("keeps Google reCAPTCHA hosts out of default CSP and allows them only when explicitly enabled", () => {
    const strictCsp = buildContentSecurityPolicy({ nonce: "n1", isDev: false });
    expect(strictCsp).not.toContain("google.com/recaptcha");
    expect(strictCsp).not.toContain("gstatic.com/recaptcha");

    const loginCsp = buildContentSecurityPolicy({
      nonce: "n2",
      isDev: false,
      allowRecaptcha: true,
    });
    expect(loginCsp).toContain("https://www.google.com/recaptcha/");
    expect(loginCsp).toContain("https://www.gstatic.com/recaptcha/");
    expect(loginCsp).toContain(
      "frame-src 'self' https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/",
    );
  });

  it("relaxes CSP for Google reCAPTCHA only on /login when site key is configured, never on /", () => {
    const prevSiteKey = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;
    try {
      process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY = "6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI";
      const loginResp = middleware(new NextRequest("http://localhost:3000/login"));
      const homeResp = middleware(new NextRequest("http://localhost:3000/"));

      expect(loginResp.headers.get("content-security-policy")).toContain(
        "https://www.google.com/recaptcha/",
      );
      expect(homeResp.headers.get("content-security-policy")).not.toContain(
        "google.com/recaptcha",
      );
    } finally {
      if (prevSiteKey === undefined) delete process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;
      else process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY = prevSiteKey;
    }
  });
});
