import { describe, expect, it } from "vitest";
import { classifyMfaError } from "@/features/auth-mfa/mfa-errors";
import { enrollResponse, recoveryConfirmResponse, recoveryRequestResponse, verifyTotpResponse, redeemBackupCodeResponse, regenerateBackupCodesResponse } from "@/features/auth-mfa/mfa-responses";

describe("classifyMfaError", () => {
  it("separates a wrong code from a project setting and from an outage", () => {
    expect(classifyMfaError({ code: "mfa_verification_failed" })).toBe("wrong_code");
    expect(classifyMfaError({ code: "mfa_totp_enroll_not_enabled" })).toBe("not_enabled");
    expect(classifyMfaError({ code: "mfa_totp_verify_not_enabled" })).toBe("not_enabled");
    expect(classifyMfaError({ code: "unexpected_failure" })).toBe("other");
    expect(classifyMfaError({})).toBe("other");
  });
});

describe("enrollResponse", () => {
  it("returns the QR and secret, never as a cacheable success for someone else", () => {
    expect(enrollResponse({ ok: true, factorId: "f1", qrSrc: "data:image/svg+xml;base64,AA==", secret: "S" })).toEqual({
      status: 200,
      body: { ok: true, factorId: "f1", qrSrc: "data:image/svg+xml;base64,AA==", secret: "S" },
    });
  });

  it("maps refusals", () => {
    expect(enrollResponse({ ok: false, reason: "no_session" })).toMatchObject({ status: 401, body: { error: { code: "NO_SESSION" } } });
    expect(enrollResponse({ ok: false, reason: "already_enrolled" })).toMatchObject({ status: 409, body: { error: { code: "MFA_ALREADY_ENROLLED" } } });
  });
});

describe("verifyTotpResponse", () => {
  it("maps every outcome to its own status", () => {
    expect(verifyTotpResponse({ outcome: "verified", enrolled: true })).toEqual({ status: 200, body: { ok: true, enrolled: true } });
    expect(verifyTotpResponse({ outcome: "invalid" })).toMatchObject({ status: 400, body: { error: { code: "MFA_CODE_INVALID" } } });
    expect(verifyTotpResponse({ outcome: "malformed" })).toMatchObject({ status: 422, body: { error: { code: "VALIDATION_ERROR" } } });
    expect(verifyTotpResponse({ outcome: "no_session" })).toMatchObject({ status: 401, body: { error: { code: "NO_SESSION" } } });
    expect(verifyTotpResponse({ outcome: "no_factor" })).toMatchObject({ status: 409, body: { error: { code: "MFA_NOT_ENROLLED" } } });
    expect(verifyTotpResponse({ outcome: "rate_limited", retryAfterSeconds: 30 })).toMatchObject({
      status: 429,
      body: { error: { code: "RATE_LIMITED" } },
      retryAfterSeconds: 30,
    });
  });

  it("answers a locked account with 423, the minutes to wait, and the backup-code way out", () => {
    const locked = verifyTotpResponse({ outcome: "locked", retryAfterSeconds: 610 });
    expect(locked).toMatchObject({ status: 423, body: { error: { code: "MFA_LOCKED" } }, retryAfterSeconds: 610 });
    expect(JSON.stringify(locked)).toContain("11 menit");
    expect(JSON.stringify(locked)).toContain("kode cadangan");
    expect(JSON.stringify(locked)).not.toContain("—");
  });

  it("passes a new enrolment's backup codes through, and adds nothing at sign-in", () => {
    expect(verifyTotpResponse({ outcome: "verified", enrolled: true, backupCodes: ["ABCDE-FGHJK"] })).toEqual({
      status: 200,
      body: { ok: true, enrolled: true, backupCodes: ["ABCDE-FGHJK"] },
    });
    expect(verifyTotpResponse({ outcome: "verified", enrolled: false }).body).toEqual({ ok: true, enrolled: false });
  });

  it("explains a wrong code with the usual cause: the phone clock", () => {
    expect(JSON.stringify(verifyTotpResponse({ outcome: "invalid" }))).toContain("jam");
  });
});

describe("recovery responses", () => {
  it("maps sending", () => {
    expect(recoveryRequestResponse({ status: "sent", cooldownSeconds: 60 })).toEqual({ status: 202, body: { ok: true, cooldownSeconds: 60 } });
    expect(recoveryRequestResponse({ status: "cooldown", retryAfterSeconds: 40 })).toMatchObject({ status: 429, retryAfterSeconds: 40, body: { error: { code: "COOLDOWN_ACTIVE" } } });
    expect(recoveryRequestResponse({ status: "not_enrolled" })).toMatchObject({ status: 409, body: { error: { code: "MFA_NOT_ENROLLED" } } });
    expect(recoveryRequestResponse({ status: "send_failed" })).toMatchObject({ status: 503, body: { error: { code: "EMAIL_SEND_FAILED" } } });
    expect(recoveryRequestResponse({ status: "no_session" })).toMatchObject({ status: 401 });
  });

  it("maps confirming, reusing the email-code messages for code failures", () => {
    expect(recoveryConfirmResponse({ outcome: "scheduled", executeAfter: new Date("2026-12-09T10:00:00Z") })).toEqual({
      status: 202,
      body: { ok: true, next: "scheduled", executeAfter: "2026-12-09T10:00:00.000Z" },
    });
    expect(recoveryConfirmResponse({ outcome: "admin_blocked" })).toMatchObject({ status: 409, body: { error: { code: "ADMIN_RECOVERY_BLOCKED" } } });
    expect(recoveryConfirmResponse({ outcome: "no_session" })).toMatchObject({ status: 401 });
    expect(recoveryConfirmResponse({ outcome: "invalid", attemptsRemaining: 2 })).toMatchObject({ status: 400, body: { error: { code: "OTP_INVALID", attemptsRemaining: 2 } } });
    expect(recoveryConfirmResponse({ outcome: "expired" })).toMatchObject({ status: 410 });
  });

  it("uses no em dash", () => {
    const all = [
      verifyTotpResponse({ outcome: "invalid" }),
      verifyTotpResponse({ outcome: "no_factor" }),
      recoveryRequestResponse({ status: "not_enrolled" }),
      recoveryRequestResponse({ status: "send_failed" }),
      enrollResponse({ ok: false, reason: "already_enrolled" }),
    ];
    expect(JSON.stringify(all)).not.toContain("—");
  });
});

describe("regenerateBackupCodesResponse", () => {
  it("maps each outcome, using the step-up code the dialog listens for", () => {
    expect(regenerateBackupCodesResponse({ ok: true, codes: ["ABCDE-FGHJK"] })).toEqual({ status: 200, body: { ok: true, backupCodes: ["ABCDE-FGHJK"] } });
    expect(regenerateBackupCodesResponse({ ok: false, reason: "step_up_required" })).toMatchObject({ status: 403, body: { error: { code: "MFA_STEP_UP_REQUIRED" } } });
    expect(regenerateBackupCodesResponse({ ok: false, reason: "no_session" })).toMatchObject({ status: 401 });
    expect(regenerateBackupCodesResponse({ ok: false, reason: "not_enrolled" })).toMatchObject({ status: 409 });
    expect(regenerateBackupCodesResponse({ ok: false, reason: "rate_limited", retryAfterSeconds: 60 })).toMatchObject({ status: 429, retryAfterSeconds: 60 });
  });
});

describe("redeemBackupCodeResponse", () => {
  it("sends a recovered account to enrolment and names the code format on a typo", () => {
    expect(redeemBackupCodeResponse({ outcome: "recovered" })).toEqual({ status: 200, body: { ok: true, next: "enroll" } });
    expect(redeemBackupCodeResponse({ outcome: "invalid" })).toMatchObject({ status: 400, body: { error: { code: "BACKUP_CODE_INVALID" } } });
    expect(JSON.stringify(redeemBackupCodeResponse({ outcome: "malformed" }))).toContain("ABCDE-FGHJK");
    expect(redeemBackupCodeResponse({ outcome: "rate_limited", retryAfterSeconds: 300 })).toMatchObject({ status: 429, retryAfterSeconds: 300 });
  });
});
