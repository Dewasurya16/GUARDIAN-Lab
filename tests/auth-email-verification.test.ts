import { describe, expect, it, vi } from "vitest";
import {
  confirmEmailVerification,
  emailVerificationPolicy,
  requestEmailVerificationCode,
  sendVerificationCodeTo,
  type EmailVerificationPorts,
  type VerificationAccount,
} from "@/features/auth-otp/email-verification";
import { OTP_POLICY } from "@/features/auth-otp/otp-code";
import { memoryOtpStore } from "./helpers/otp-memory-store";

const T0 = new Date("2026-12-07T10:00:00Z");
const PEPPER = "p".repeat(32);

const pending: VerificationAccount = {
  userId: "11111111-1111-4111-8111-111111111111",
  email: "sari@instansi.go.id",
  fullName: "Sari Wulandari",
  department: "Diskominfo",
  role: "soc_analyst",
  emailConfirmed: false,
};

function setup(accounts: VerificationAccount[] = [pending], codes = ["123456", "654321"]) {
  const clock = { now: T0 };
  const { store, rows } = memoryOtpStore(clock);
  const queue = [...codes];
  const directory = new Map(accounts.map((account) => [account.email, { ...account }]));
  const sent: { to: string; code: string; expiresAt: Date }[] = [];
  const ports: EmailVerificationPorts = {
    findAccount: vi.fn(async (email: string) => directory.get(email) ?? null),
    markEmailConfirmed: vi.fn(async (userId: string) => {
      for (const account of directory.values()) if (account.userId === userId) account.emailConfirmed = true;
    }),
    sendCode: vi.fn(async (input) => {
      sent.push(input);
    }),
    audit: vi.fn(async () => {}),
    sendWelcome: vi.fn(async () => {}),
  };
  const deps = {
    otp: { store, pepper: PEPPER, now: () => clock.now, generateCode: () => queue.shift() ?? "999999" },
    ports,
  };
  return { clock, rows, sent, ports, deps };
}

describe("emailVerificationPolicy", () => {
  it("requires verification whenever email can be sent", () => {
    expect(emailVerificationPolicy({ emailConfigured: true, nodeEnv: "production" })).toBe("required");
    expect(emailVerificationPolicy({ emailConfigured: true, nodeEnv: "development" })).toBe("required");
  });

  it("skips it only outside production when email is not set up", () => {
    expect(emailVerificationPolicy({ emailConfigured: false, nodeEnv: "development" })).toBe("skipped_dev");
    expect(emailVerificationPolicy({ emailConfigured: false, nodeEnv: "test" })).toBe("skipped_dev");
    expect(emailVerificationPolicy({ emailConfigured: false, nodeEnv: undefined })).toBe("skipped_dev");
  });

  it("refuses sign-up in production without email instead of creating unverified accounts", () => {
    expect(emailVerificationPolicy({ emailConfigured: false, nodeEnv: "production" })).toBe("unavailable");
  });
});

describe("sendVerificationCodeTo", () => {
  it("emails the plain code, stores only its hash and audits the send", async () => {
    const { rows, sent, ports, deps } = setup();
    expect(await sendVerificationCodeTo(deps, pending, "203.0.113.9")).toBe("sent");

    expect(sent).toEqual([{ to: pending.email, code: "123456", expiresAt: new Date(T0.getTime() + OTP_POLICY.ttlMs) }]);
    expect(JSON.stringify(rows)).not.toContain("123456");
    expect(ports.audit).toHaveBeenCalledWith({ action: "email_verification_sent", userId: pending.userId, ipAddress: "203.0.113.9" });
  });

  it("reports a cooldown without sending", async () => {
    const { sent, deps } = setup();
    await sendVerificationCodeTo(deps, pending, null);
    expect(await sendVerificationCodeTo(deps, pending, null)).toBe("cooldown");
    expect(sent).toHaveLength(1);
  });

  it("reports a failed email without throwing, and does not audit a send that did not happen", async () => {
    const { ports, deps } = setup();
    vi.mocked(ports.sendCode).mockRejectedValueOnce(new Error("resend down"));
    expect(await sendVerificationCodeTo(deps, pending, null)).toBe("send_failed");
    expect(ports.audit).not.toHaveBeenCalled();
  });
});

describe("requestEmailVerificationCode", () => {
  it("sends a code to a pending account", async () => {
    const { sent, deps } = setup();
    expect(await requestEmailVerificationCode(deps, { email: pending.email, ipAddress: null })).toBe("sent");
    expect(sent).toHaveLength(1);
  });

  it("answers the same for an unknown address, a verified one and a cooldown, and sends nothing", async () => {
    const verified = { ...pending, userId: "22222222-2222-4222-8222-222222222222", email: "done@instansi.go.id", emailConfirmed: true };
    const { sent, deps } = setup([pending, verified]);
    await requestEmailVerificationCode(deps, { email: pending.email, ipAddress: null });

    expect(await requestEmailVerificationCode(deps, { email: "nobody@instansi.go.id", ipAddress: null })).toBe("sent");
    expect(await requestEmailVerificationCode(deps, { email: verified.email, ipAddress: null })).toBe("sent");
    expect(await requestEmailVerificationCode(deps, { email: pending.email, ipAddress: null })).toBe("sent");
    expect(sent).toHaveLength(1);
  });

  it("still tells the reader when the email service failed", async () => {
    const { ports, deps } = setup();
    vi.mocked(ports.sendCode).mockRejectedValueOnce(new Error("resend down"));
    expect(await requestEmailVerificationCode(deps, { email: pending.email, ipAddress: null })).toBe("send_failed");
  });
});

describe("confirmEmailVerification", () => {
  it("confirms the email, audits it and sends the welcome email", async () => {
    const { ports, deps } = setup();
    await sendVerificationCodeTo(deps, pending, null);

    expect(await confirmEmailVerification(deps, { email: pending.email, rawCode: "123 456", ipAddress: "203.0.113.9" })).toEqual({ outcome: "verified" });
    expect(ports.markEmailConfirmed).toHaveBeenCalledWith(pending.userId);
    expect(ports.audit).toHaveBeenLastCalledWith({ action: "email_verified", userId: pending.userId, ipAddress: "203.0.113.9" });
    expect(ports.sendWelcome).toHaveBeenCalledWith(expect.objectContaining({ userId: pending.userId, email: pending.email }));
  });

  it("does not let a failed welcome email undo the verification", async () => {
    const { ports, deps } = setup();
    vi.mocked(ports.sendWelcome).mockRejectedValueOnce(new Error("resend down"));
    await sendVerificationCodeTo(deps, pending, null);
    expect(await confirmEmailVerification(deps, { email: pending.email, rawCode: "123456", ipAddress: null })).toEqual({ outcome: "verified" });
  });

  it("passes wrong, expired and malformed codes through without confirming", async () => {
    const { clock, ports, deps } = setup();
    await sendVerificationCodeTo(deps, pending, null);

    expect(await confirmEmailVerification(deps, { email: pending.email, rawCode: "abc", ipAddress: null })).toEqual({ outcome: "malformed" });
    expect(await confirmEmailVerification(deps, { email: pending.email, rawCode: "000000", ipAddress: null })).toEqual({ outcome: "invalid", attemptsRemaining: 4 });
    clock.now = new Date(T0.getTime() + OTP_POLICY.ttlMs);
    expect(await confirmEmailVerification(deps, { email: pending.email, rawCode: "123456", ipAddress: null })).toEqual({ outcome: "expired" });
    expect(ports.markEmailConfirmed).not.toHaveBeenCalled();
  });

  it("treats an unknown address like a missing code", async () => {
    const { deps } = setup();
    expect(await confirmEmailVerification(deps, { email: "nobody@instansi.go.id", rawCode: "123456", ipAddress: null })).toEqual({ outcome: "not_found" });
  });

  it("reports an address that is already verified, so the form can simply sign in", async () => {
    const { deps } = setup([{ ...pending, emailConfirmed: true }]);
    expect(await confirmEmailVerification(deps, { email: pending.email, rawCode: "123456", ipAddress: null })).toEqual({ outcome: "already_verified" });
  });
});
