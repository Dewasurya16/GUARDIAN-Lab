import { afterEach, describe, expect, it, vi } from "vitest";
import { EmailNotConfiguredError, setEmailTransportForTests } from "@/lib/email/client";
import { resetEmailConfigCache } from "@/lib/email/config";
import { buildOtpCodeEmail, sendOtpCodeEmail } from "@/lib/email/otp-code";

const EXPIRES = new Date("2026-12-07T03:10:00Z");

afterEach(() => {
  vi.unstubAllEnvs();
  resetEmailConfigCache();
  setEmailTransportForTests(null);
});

function hiddenPreheader(html: string): string {
  return html.match(/<div style="display:none;[^"]*">([^<]*)<\/div>/)?.[1] ?? "";
}

describe("buildOtpCodeEmail", () => {
  it("shows where the request came from when the caller knows it", () => {
    const email = buildOtpCodeEmail(
      { code: "048213", purpose: "mfa_recovery", expiresAt: EXPIRES, context: { ipAddress: "203.0.113.7", device: "Chrome di Windows" } },
      "https://guardians.my.id",
    );
    expect(email.text).toContain("Alamat IP: 203.0.113.7");
    expect(email.text).toContain("Perangkat: Chrome di Windows");
    expect(buildOtpCodeEmail({ code: "048213", purpose: "mfa_recovery", expiresAt: EXPIRES }, "").text).not.toContain("Alamat IP");
  });

  it("shows the code in the body and the plain-text twin", () => {
    const email = buildOtpCodeEmail({ code: "048213", purpose: "email_verify", expiresAt: EXPIRES }, "https://guardians.my.id");
    expect(email.html).toContain("048213");
    expect(email.text).toContain("048213");
  });

  it("keeps the code out of the subject and the inbox preview, which show on a locked phone", () => {
    for (const purpose of ["email_verify", "mfa_recovery"] as const) {
      const email = buildOtpCodeEmail({ code: "048213", purpose, expiresAt: EXPIRES }, "https://guardians.my.id");
      expect(email.subject).not.toContain("048213");
      expect(hiddenPreheader(email.html)).not.toBe("");
      expect(hiddenPreheader(email.html)).not.toContain("048213");
    }
  });

  it("states the expiry in WIB", () => {
    const email = buildOtpCodeEmail({ code: "048213", purpose: "email_verify", expiresAt: EXPIRES }, "https://guardians.my.id");
    expect(email.text).toContain("10.10 WIB");
  });

  it("words each purpose for what the reader is doing", () => {
    const verify = buildOtpCodeEmail({ code: "048213", purpose: "email_verify", expiresAt: EXPIRES }, "https://guardians.my.id");
    const recover = buildOtpCodeEmail({ code: "048213", purpose: "mfa_recovery", expiresAt: EXPIRES }, "https://guardians.my.id");
    expect(verify.subject).toBe("[GUARDIANS] Kode verifikasi email Anda");
    expect(recover.subject).toBe("[GUARDIANS] Kode pemulihan akses authenticator");
    expect(recover.text).toContain("authenticator lama");
  });

  it("warns never to share the code, and uses no em dash", () => {
    for (const purpose of ["email_verify", "mfa_recovery"] as const) {
      const email = buildOtpCodeEmail({ code: "048213", purpose, expiresAt: EXPIRES }, "https://guardians.my.id");
      expect(email.text).toContain("Jangan berikan kode ini kepada siapa pun");
      expect(email.html + email.text).not.toContain("—");
    }
  });
});

describe("sendOtpCodeEmail", () => {
  it("fails loudly when email is not configured, because the user is waiting for the code", async () => {
    setEmailTransportForTests({ send: vi.fn() });
    await expect(
      sendOtpCodeEmail({ to: "sari@instansi.go.id", code: "048213", purpose: "email_verify", expiresAt: EXPIRES }),
    ).rejects.toBeInstanceOf(EmailNotConfiguredError);
  });

  it("sends to that one address only", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test_123");
    vi.stubEnv("EMAIL_FROM", "GUARDIANS SOC <soc@guardians.my.id>");
    resetEmailConfigCache();
    const send = vi.fn().mockResolvedValue({ id: "em_1" });
    setEmailTransportForTests({ send });

    await sendOtpCodeEmail({ to: "sari@instansi.go.id", code: "048213", purpose: "email_verify", expiresAt: EXPIRES });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![1].to).toEqual(["sari@instansi.go.id"]);
  });
});
