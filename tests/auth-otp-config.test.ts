import { afterEach, describe, expect, it, vi } from "vitest";
import { getOtpConfig, parseOtpConfig, resetOtpConfigCache } from "@/features/auth-otp/config";

afterEach(() => {
  vi.unstubAllEnvs();
  resetOtpConfigCache();
});

describe("parseOtpConfig", () => {
  it("returns the pepper when it is long enough", () => {
    expect(parseOtpConfig({ OTP_PEPPER: "a".repeat(32) })).toEqual({ pepper: "a".repeat(32) });
  });

  it("trims surrounding whitespace", () => {
    expect(parseOtpConfig({ OTP_PEPPER: `  ${"b".repeat(40)}\n` }).pepper).toBe("b".repeat(40));
  });

  it("fails loudly, naming the variable, when it is missing, blank or short", () => {
    expect(() => parseOtpConfig({})).toThrow(/OTP_PEPPER/);
    expect(() => parseOtpConfig({ OTP_PEPPER: "   " })).toThrow(/OTP_PEPPER/);
    expect(() => parseOtpConfig({ OTP_PEPPER: "short" })).toThrow(/32/);
  });

  it("never puts the secret in the error message", () => {
    const secret = "s3cr3t-but-too-short";
    try {
      parseOtpConfig({ OTP_PEPPER: secret });
      expect.unreachable();
    } catch (error) {
      expect(String(error)).not.toContain(secret);
    }
  });
});

describe("getOtpConfig", () => {
  it("reads process.env once and caches the result", () => {
    vi.stubEnv("OTP_PEPPER", "c".repeat(32));
    const first = getOtpConfig();
    vi.stubEnv("OTP_PEPPER", "d".repeat(32));
    expect(getOtpConfig()).toBe(first);
    resetOtpConfigCache();
    expect(getOtpConfig().pepper).toBe("d".repeat(32));
  });
});
