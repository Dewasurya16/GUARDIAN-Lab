import { normalizeOtpInput, type OtpVerification } from "@/features/auth-otp/otp-code";
import { issueOtp, verifyOtp, type OtpDeps } from "@/features/auth-otp/service";
import type { SecurityAlertKind } from "@/lib/email/security-alert";
import { toQrImageSrc } from "./mfa-state";

/** Shown as the account name in Google Authenticator and other apps. */
export const TOTP_ISSUER = "GUARDIANS";

export interface MfaFactor {
  id: string;
  factorType: string;
  status: string;
  createdAt?: string;
}

export type MfaAuditAction =
  | "mfa_enrolled"
  | "mfa_verified"
  | "mfa_failed"
  | "mfa_recovery_used"
  | "mfa_unenrolled"
  | "mfa_recovery_scheduled"
  | "mfa_recovery_cancelled"
  | "mfa_backup_code_used"
  | "mfa_backup_codes_generated"
  | "mfa_failure_alert"
  | "mfa_locked";

export interface MfaPort {
  /** The signed-in, active analyst, or null. */
  getUser(): Promise<{ id: string; email: string } | null>;
  getAssurance(): Promise<{ currentLevel: string | null; nextLevel: string | null }>;
  /** Every factor of the signed-in user, verified or not. */
  listFactors(): Promise<MfaFactor[]>;
  enrollTotp(input: { friendlyName: string; issuer: string }): Promise<{ factorId: string; qrCode: string; secret: string }>;
  /** false for a wrong code; throws for anything else. */
  challengeAndVerify(factorId: string, code: string): Promise<boolean>;
  /** Service role: a user at aal1 may not remove a verified factor through their own session. */
  adminDeleteFactor(userId: string, factorId: string): Promise<void>;
  audit(entry: { action: MfaAuditAction; userId: string; metadata?: Record<string, string> }): Promise<void>;
  /** Emails the owner about a change to their sign-in; never throws. */
  securityAlert(event: { kind: SecurityAlertKind; userId: string; email: string; action?: { label: string; url: string } }): Promise<void>;
}

const totpFactors = (factors: MfaFactor[]) => factors.filter((factor) => factor.factorType === "totp");

export type StartEnrollmentResult =
  | { ok: true; factorId: string; qrSrc: string; secret: string }
  | { ok: false; reason: "no_session" | "already_enrolled" };

export async function startTotpEnrollment(port: MfaPort, now: Date): Promise<StartEnrollmentResult> {
  const user = await port.getUser();
  if (!user) return { ok: false, reason: "no_session" };

  const factors = totpFactors(await port.listFactors());
  if (factors.some((factor) => factor.status === "verified")) return { ok: false, reason: "already_enrolled" };

  return enrollFresh(port, user.id, factors, now);
}

/** A reload or an abandoned scan leaves an unverified factor behind; only the newest QR should work. */
async function enrollFresh(port: MfaPort, userId: string, factors: MfaFactor[], now: Date) {
  for (const stale of factors.filter((factor) => factor.status !== "verified")) await port.adminDeleteFactor(userId, stale.id);
  const enrolled = await port.enrollTotp({ friendlyName: `${TOTP_ISSUER} ${now.toISOString()}`, issuer: TOTP_ISSUER });
  return { ok: true as const, factorId: enrolled.factorId, qrSrc: toQrImageSrc(enrolled.qrCode), secret: enrolled.secret };
}

export type StartReplacementResult =
  | { ok: true; factorId: string; qrSrc: string; secret: string }
  | { ok: false; reason: "no_session" | "step_up_required" | "not_enrolled" };

/**
 * Moving to a new phone from a session that already passed the code step. The new factor is added beside
 * the old one: until the new phone proves itself, the old one keeps working, so a cancelled move locks nobody out.
 */
export async function startTotpReplacement(port: MfaPort, now: Date): Promise<StartReplacementResult> {
  const user = await port.getUser();
  if (!user) return { ok: false, reason: "no_session" };
  const factors = totpFactors(await port.listFactors());
  if (!factors.some((factor) => factor.status === "verified")) return { ok: false, reason: "not_enrolled" };
  if ((await port.getAssurance()).currentLevel !== "aal2") return { ok: false, reason: "step_up_required" };
  return enrollFresh(port, user.id, factors, now);
}

export type ConfirmReplacementResult =
  | { outcome: "replaced" }
  | { outcome: "invalid" }
  | { outcome: "malformed" }
  | { outcome: "no_session" }
  | { outcome: "step_up_required" }
  | { outcome: "no_factor" }
  | { outcome: "rate_limited"; retryAfterSeconds: number };

/**
 * Removing the old factor with the service role also ends every session of the user (Supabase), this one
 * included, so the caller sends the browser to sign in again with the new phone.
 */
export async function confirmTotpReplacement(
  port: MfaPort,
  input: {
    factorId: string;
    rawCode: string;
    rateLimit: (userId: string) => { allowed: boolean; retryAfterSeconds: number } | Promise<{ allowed: boolean; retryAfterSeconds: number }>;
  },
): Promise<ConfirmReplacementResult> {
  const code = normalizeOtpInput(input.rawCode);
  if (!code) return { outcome: "malformed" };

  const user = await port.getUser();
  if (!user) return { outcome: "no_session" };
  if ((await port.getAssurance()).currentLevel !== "aal2") return { outcome: "step_up_required" };

  const limit = await input.rateLimit(user.id);
  if (!limit.allowed) return { outcome: "rate_limited", retryAfterSeconds: limit.retryAfterSeconds };

  const factors = totpFactors(await port.listFactors());
  const target = factors.find((factor) => factor.id === input.factorId && factor.status !== "verified");
  if (!target) return { outcome: "no_factor" };

  if (!(await port.challengeAndVerify(target.id, code))) {
    await port.audit({ action: "mfa_failed", userId: user.id, metadata: { factorId: target.id } }).catch(() => undefined);
    return { outcome: "invalid" };
  }

  await port.audit({ action: "mfa_enrolled", userId: user.id, metadata: { factorId: target.id, reason: "device_replaced" } }).catch(() => undefined);
  for (const old of factors.filter((factor) => factor.id !== target.id)) {
    await port.adminDeleteFactor(user.id, old.id);
    await port.audit({ action: "mfa_unenrolled", userId: user.id, metadata: { factorId: old.id, reason: "device_replaced" } }).catch(() => undefined);
  }
  await port.securityAlert({ kind: "authenticator_replaced", userId: user.id, email: user.email });
  return { outcome: "replaced" };
}

export type VerifyTotpResult =
  | { outcome: "verified"; enrolled: boolean }
  | { outcome: "invalid" }
  | { outcome: "malformed" }
  | { outcome: "no_session" }
  | { outcome: "no_factor" }
  | { outcome: "rate_limited"; retryAfterSeconds: number };

export async function verifyTotpCode(
  port: MfaPort,
  input: {
    /** Set while enrolling (the new, unverified factor); omitted at sign-in (the verified one). */
    factorId?: string;
    rawCode: string;
    rateLimit: (userId: string) => { allowed: boolean; retryAfterSeconds: number } | Promise<{ allowed: boolean; retryAfterSeconds: number }>;
  },
): Promise<VerifyTotpResult> {
  const code = normalizeOtpInput(input.rawCode);
  if (!code) return { outcome: "malformed" };

  const user = await port.getUser();
  if (!user) return { outcome: "no_session" };

  const limit = await input.rateLimit(user.id);
  if (!limit.allowed) return { outcome: "rate_limited", retryAfterSeconds: limit.retryAfterSeconds };

  const factors = totpFactors(await port.listFactors());
  const target = input.factorId
    ? factors.find((factor) => factor.id === input.factorId)
    : factors.find((factor) => factor.status === "verified");
  if (!target) return { outcome: "no_factor" };

  const accepted = await port.challengeAndVerify(target.id, code);
  const metadata = { factorId: target.id };
  if (!accepted) {
    await port.audit({ action: "mfa_failed", userId: user.id, metadata }).catch(() => undefined);
    return { outcome: "invalid" };
  }

  const enrolled = target.status !== "verified";
  await port.audit({ action: enrolled ? "mfa_enrolled" : "mfa_verified", userId: user.id, metadata }).catch(() => undefined);
  if (enrolled) await port.securityAlert({ kind: "authenticator_added", userId: user.id, email: user.email });
  return { outcome: "verified", enrolled };
}

export interface MfaRecoveryDeps {
  port: MfaPort;
  otp: OtpDeps;
  sendCode(input: { to: string; code: string; expiresAt: Date }): Promise<void>;
}

export type RecoveryRequestResult =
  | { status: "sent"; cooldownSeconds: number }
  | { status: "cooldown"; retryAfterSeconds: number }
  | { status: "no_session" }
  | { status: "not_enrolled" }
  | { status: "send_failed" };

/** The address comes from the session, never from the request, so nobody can aim a recovery at someone else. */
export async function requestMfaRecoveryCode(deps: MfaRecoveryDeps, input: { ipAddress: string | null }): Promise<RecoveryRequestResult> {
  const user = await deps.port.getUser();
  if (!user) return { status: "no_session" };
  if (!totpFactors(await deps.port.listFactors()).some((factor) => factor.status === "verified")) return { status: "not_enrolled" };

  const issued = await issueOtp(deps.otp, { userId: user.id, purpose: "mfa_recovery", ipAddress: input.ipAddress });
  if (!issued.ok) return { status: "cooldown", retryAfterSeconds: issued.retryAfterSeconds };

  try {
    await deps.sendCode({ to: user.email, code: issued.code, expiresAt: issued.expiresAt });
  } catch {
    return { status: "send_failed" };
  }
  return { status: "sent", cooldownSeconds: issued.cooldownSeconds };
}

export type RecoveryConfirmResult =
  | { outcome: "recovered" }
  | { outcome: "no_session" }
  | { outcome: "malformed" }
  | Exclude<OtpVerification, { outcome: "valid" }>;

/**
 * Two proofs before an authenticator is removed: the password (this aal1 session) and the mailbox (the code).
 * Every TOTP factor goes, so the next screen is a fresh enrolment and the lost phone stops working.
 */
export async function confirmMfaRecovery(deps: MfaRecoveryDeps, input: { rawCode: string }): Promise<RecoveryConfirmResult> {
  const user = await deps.port.getUser();
  if (!user) return { outcome: "no_session" };

  const result = await verifyOtp(deps.otp, { userId: user.id, purpose: "mfa_recovery", rawCode: input.rawCode });
  if (result.outcome !== "valid") return result;

  await deps.port.audit({ action: "mfa_recovery_used", userId: user.id }).catch(() => undefined);
  for (const factor of totpFactors(await deps.port.listFactors())) {
    await deps.port.adminDeleteFactor(user.id, factor.id);
    await deps.port
      .audit({ action: "mfa_unenrolled", userId: user.id, metadata: { factorId: factor.id, reason: "email_recovery" } })
      .catch(() => undefined);
  }
  await deps.port.securityAlert({ kind: "authenticator_recovered", userId: user.id, email: user.email });
  return { outcome: "recovered" };
}
