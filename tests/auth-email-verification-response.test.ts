import { describe, expect, it } from "vitest";
import { verificationResponse } from "@/features/auth-otp/verification-response";

describe("verificationResponse", () => {
  it("answers success for a fresh verification", () => {
    expect(verificationResponse({ outcome: "verified" })).toEqual({ status: 200, body: { ok: true, outcome: "verified" } });
  });

  it("answers an active account exactly like an unknown address, so the form cannot list accounts", () => {
    const active = verificationResponse({ outcome: "already_verified" });
    expect(active).toEqual(verificationResponse({ outcome: "not_found" }));
    expect(active).toMatchObject({ status: 400, body: { error: { code: "OTP_NOT_FOUND" } } });
    expect(JSON.stringify(active.body)).toContain("langsung masuk saja");
  });

  it("says how many tries are left after a wrong code", () => {
    const response = verificationResponse({ outcome: "invalid", attemptsRemaining: 3 });
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ error: { code: "OTP_INVALID", attemptsRemaining: 3 } });
    expect(JSON.stringify(response.body)).toContain("3 percobaan");
  });

  it("tells the reader to ask for a new code when this one cannot be used any more", () => {
    expect(verificationResponse({ outcome: "invalid", attemptsRemaining: 0 }).body).toMatchObject({ error: { code: "OTP_ATTEMPTS_EXCEEDED" } });
    for (const outcome of ["expired", "attempts_exceeded", "not_found"] as const) {
      const response = verificationResponse({ outcome });
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(JSON.stringify(response.body)).toContain("Kirim Ulang Kode");
    }
  });

  it("maps each failure to its own status and code", () => {
    expect(verificationResponse({ outcome: "malformed" })).toMatchObject({ status: 422, body: { error: { code: "VALIDATION_ERROR" } } });
    expect(verificationResponse({ outcome: "expired" })).toMatchObject({ status: 410, body: { error: { code: "OTP_EXPIRED" } } });
    expect(verificationResponse({ outcome: "attempts_exceeded" })).toMatchObject({ status: 429, body: { error: { code: "OTP_ATTEMPTS_EXCEEDED" } } });
    expect(verificationResponse({ outcome: "not_found" })).toMatchObject({ status: 400, body: { error: { code: "OTP_NOT_FOUND" } } });
  });

  it("uses no em dash in any message", () => {
    const outcomes = [
      { outcome: "malformed" },
      { outcome: "invalid", attemptsRemaining: 2 },
      { outcome: "expired" },
      { outcome: "attempts_exceeded" },
      { outcome: "not_found" },
    ] as const;
    for (const outcome of outcomes) expect(JSON.stringify(verificationResponse(outcome))).not.toContain("—");
  });
});
