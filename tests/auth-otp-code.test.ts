import { describe, expect, it } from "vitest";
import {
  OTP_POLICY,
  decideOtpVerification,
  generateOtpCode,
  hashOtpCode,
  normalizeOtpInput,
  otpHashMatches,
  resendCooldownSeconds,
} from "@/features/auth-otp/otp-code";

const PEPPER = "p".repeat(32);
const USER = "11111111-1111-4111-8111-111111111111";

describe("generateOtpCode", () => {
  it("returns exactly six digits and keeps leading zeros", () => {
    expect(generateOtpCode(() => 42)).toBe("000042");
    expect(generateOtpCode(() => 999_999)).toBe("999999");
  });

  it("draws from the full one-million range", () => {
    let seenMax = -1;
    generateOtpCode((max) => {
      seenMax = max;
      return 0;
    });
    expect(seenMax).toBe(1_000_000);
  });

  it("uses a cryptographic source by default", () => {
    const codes = new Set(Array.from({ length: 50 }, () => generateOtpCode()));
    for (const code of codes) expect(code).toMatch(/^\d{6}$/);
    expect(codes.size).toBeGreaterThan(40);
  });
});

describe("normalizeOtpInput", () => {
  it("accepts six digits with the spaces or hyphens people paste", () => {
    expect(normalizeOtpInput("123456")).toBe("123456");
    expect(normalizeOtpInput(" 123 456 ")).toBe("123456");
    expect(normalizeOtpInput("123-456")).toBe("123456");
  });

  it("rejects anything that is not six digits", () => {
    expect(normalizeOtpInput("12345")).toBeNull();
    expect(normalizeOtpInput("1234567")).toBeNull();
    expect(normalizeOtpInput("12a456")).toBeNull();
    expect(normalizeOtpInput("")).toBeNull();
    expect(normalizeOtpInput("١٢٣٤٥٦")).toBeNull();
  });
});

describe("hashOtpCode", () => {
  it("is deterministic and never contains the code itself", () => {
    const a = hashOtpCode({ userId: USER, purpose: "email_verify", code: "123456" }, PEPPER);
    const b = hashOtpCode({ userId: USER, purpose: "email_verify", code: "123456" }, PEPPER);
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toContain("123456");
  });

  it("binds the code to its user, purpose and pepper", () => {
    const base = hashOtpCode({ userId: USER, purpose: "email_verify", code: "123456" }, PEPPER);
    expect(hashOtpCode({ userId: USER, purpose: "mfa_recovery", code: "123456" }, PEPPER)).not.toBe(base);
    expect(hashOtpCode({ userId: "22222222-2222-4222-8222-222222222222", purpose: "email_verify", code: "123456" }, PEPPER)).not.toBe(base);
    expect(hashOtpCode({ userId: USER, purpose: "email_verify", code: "123456" }, "q".repeat(32))).not.toBe(base);
  });
});

describe("otpHashMatches", () => {
  const stored = hashOtpCode({ userId: USER, purpose: "email_verify", code: "123456" }, PEPPER);

  it("matches only the same hash", () => {
    expect(otpHashMatches(stored, stored)).toBe(true);
    expect(otpHashMatches(hashOtpCode({ userId: USER, purpose: "email_verify", code: "654321" }, PEPPER), stored)).toBe(false);
  });

  it("returns false instead of throwing on malformed or different-length input", () => {
    expect(otpHashMatches("abc", stored)).toBe(false);
    expect(otpHashMatches("", stored)).toBe(false);
    expect(otpHashMatches("z".repeat(64), stored)).toBe(false);
  });
});

describe("decideOtpVerification", () => {
  const stored = hashOtpCode({ userId: USER, purpose: "email_verify", code: "123456" }, PEPPER);
  const right = stored;
  const wrong = hashOtpCode({ userId: USER, purpose: "email_verify", code: "000000" }, PEPPER);

  it("reports a missing code", () => {
    expect(decideOtpVerification({ snapshot: null, candidateHash: right })).toEqual({ outcome: "not_found" });
  });

  it("trusts the database's verdict on expiry and exhaustion, before comparing", () => {
    expect(
      decideOtpVerification({ snapshot: { id: "c1", codeHash: stored, attemptCount: 1, status: "expired" }, candidateHash: right }),
    ).toEqual({ outcome: "expired" });
    expect(
      decideOtpVerification({ snapshot: { id: "c1", codeHash: stored, attemptCount: 5, status: "exhausted" }, candidateHash: right }),
    ).toEqual({ outcome: "attempts_exceeded" });
  });

  it("accepts the right code on a claimed attempt", () => {
    expect(
      decideOtpVerification({ snapshot: { id: "c1", codeHash: stored, attemptCount: 1, status: "claimed" }, candidateHash: right }),
    ).toEqual({ outcome: "valid", codeId: "c1" });
  });

  it("counts down the attempts left after a wrong code", () => {
    expect(
      decideOtpVerification({ snapshot: { id: "c1", codeHash: stored, attemptCount: 1, status: "claimed" }, candidateHash: wrong }),
    ).toEqual({ outcome: "invalid", attemptsRemaining: OTP_POLICY.maxAttempts - 1 });
    expect(
      decideOtpVerification({ snapshot: { id: "c1", codeHash: stored, attemptCount: OTP_POLICY.maxAttempts, status: "claimed" }, candidateHash: wrong }),
    ).toEqual({ outcome: "invalid", attemptsRemaining: 0 });
  });
});

describe("resendCooldownSeconds", () => {
  const now = new Date("2026-12-07T10:00:00Z");

  it("is zero when nothing was sent or the cooldown has passed", () => {
    expect(resendCooldownSeconds(null, now)).toBe(0);
    expect(resendCooldownSeconds(new Date(now.getTime() - OTP_POLICY.resendCooldownMs), now)).toBe(0);
  });

  it("rounds the remaining wait up to whole seconds", () => {
    expect(resendCooldownSeconds(new Date(now.getTime() - 1_500), now)).toBe(59);
    expect(resendCooldownSeconds(new Date(now.getTime() - 59_001), now)).toBe(1);
  });

  it("does not exceed the full cooldown when the clock skews backwards", () => {
    expect(resendCooldownSeconds(new Date(now.getTime() + 30_000), now)).toBe(60);
  });
});

describe("OTP_POLICY", () => {
  it("matches the spec: 6 digits, 10 minutes, 5 attempts, 60 s between sends", () => {
    expect(OTP_POLICY).toEqual({ length: 6, ttlMs: 600_000, maxAttempts: 5, resendCooldownMs: 60_000 });
  });
});
