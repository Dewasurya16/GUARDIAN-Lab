import { normalizeOtpInput, type OtpVerification } from "@/features/auth-otp/otp-code";
import { issueOtp, verifyOtp, type OtpDeps } from "@/features/auth-otp/service";
import { isStepUpFresh } from "@/lib/auth/assurance";
import type { AnalystRole } from "@/lib/db/database.types";
import type { SecurityAlertKind } from "@/lib/email/security-alert";
import { hashBackupCode, issueBackupCodes, normalizeBackupCode, type BackupCodeDeps } from "./backup-codes";
import { toQrImageSrc } from "./mfa-state";
import { hashCancelToken, newCancelToken, type RecoveryStore } from "./recovery-schedule";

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
  getUser(): Promise<MfaUser | null>;
  getAssurance(): Promise<{ currentLevel: string | null; nextLevel: string | null; totpVerifiedAt?: Date | null }>;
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

export interface MfaUser {
  id: string;
  email: string;
  fullName: string;
  role: AnalystRole;
}

/** The owner hears about a guessing run at this many wrong codes in one hour (spec K3). */
export const FAILURE_ALERT_AT = 5;

/**
 * Wrong TOTP codes, counted apart from attempts. `lockedFor` is the seconds left on the lock, 0 when open.
 * `notifySoc` reaches the SOC chat; it must never throw.
 */
export interface TotpFailureGuard {
  lockedFor(userId: string): Promise<number>;
  record(userId: string): Promise<{ hourlyFailures: number }>;
  notifySoc(user: { fullName: string; email: string }, failures: number): Promise<void>;
}

type RateLimitCheck = (userId: string) => { allowed: boolean; retryAfterSeconds: number } | Promise<{ allowed: boolean; retryAfterSeconds: number }>;

async function recordTotpFailure(port: MfaPort, failures: TotpFailureGuard, user: MfaUser, factorId: string): Promise<void> {
  await port.audit({ action: "mfa_failed", userId: user.id, metadata: { factorId } }).catch(() => undefined);
  const { hourlyFailures } = await failures.record(user.id);
  // Equality, not >=: the alert goes out once per window, at the moment the run becomes suspicious.
  if (hourlyFailures === FAILURE_ALERT_AT) {
    await port.audit({ action: "mfa_failure_alert", userId: user.id, metadata: { failures: String(hourlyFailures) } }).catch(() => undefined);
    await port.securityAlert({ kind: "totp_failures", userId: user.id, email: user.email });
    await failures.notifySoc({ fullName: user.fullName, email: user.email }, hourlyFailures);
  }
  const lockedFor = await failures.lockedFor(user.id);
  if (lockedFor > 0) {
    await port.audit({ action: "mfa_locked", userId: user.id, metadata: { retryAfterSeconds: String(lockedFor) } }).catch(() => undefined);
  }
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
  const assurance = await port.getAssurance();
  if (assurance.currentLevel !== "aal2" || !isStepUpFresh(assurance.totpVerifiedAt, now)) return { ok: false, reason: "step_up_required" };
  return enrollFresh(port, user.id, factors, now);
}

export type ConfirmReplacementResult =
  | { outcome: "replaced" }
  | { outcome: "invalid" }
  | { outcome: "malformed" }
  | { outcome: "no_session" }
  | { outcome: "step_up_required" }
  | { outcome: "no_factor" }
  | { outcome: "rate_limited"; retryAfterSeconds: number }
  | { outcome: "locked"; retryAfterSeconds: number };

/**
 * Removing the old factor with the service role also ends every session of the user (Supabase), this one
 * included, so the caller sends the browser to sign in again with the new phone.
 */
export async function confirmTotpReplacement(
  port: MfaPort,
  input: {
    factorId: string;
    rawCode: string;
    rateLimit: RateLimitCheck;
    failures: TotpFailureGuard;
  },
): Promise<ConfirmReplacementResult> {
  const code = normalizeOtpInput(input.rawCode);
  if (!code) return { outcome: "malformed" };

  const user = await port.getUser();
  if (!user) return { outcome: "no_session" };
  if ((await port.getAssurance()).currentLevel !== "aal2") return { outcome: "step_up_required" };

  const lockedFor = await input.failures.lockedFor(user.id);
  if (lockedFor > 0) return { outcome: "locked", retryAfterSeconds: lockedFor };

  const limit = await input.rateLimit(user.id);
  if (!limit.allowed) return { outcome: "rate_limited", retryAfterSeconds: limit.retryAfterSeconds };

  const factors = totpFactors(await port.listFactors());
  const target = factors.find((factor) => factor.id === input.factorId && factor.status !== "verified");
  if (!target) return { outcome: "no_factor" };

  if (!(await port.challengeAndVerify(target.id, code))) {
    await recordTotpFailure(port, input.failures, user, target.id);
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
  | { outcome: "verified"; enrolled: boolean; backupCodes?: string[] }
  | { outcome: "invalid" }
  | { outcome: "malformed" }
  | { outcome: "no_session" }
  | { outcome: "no_factor" }
  | { outcome: "rate_limited"; retryAfterSeconds: number }
  | { outcome: "locked"; retryAfterSeconds: number };

export async function verifyTotpCode(
  port: MfaPort,
  input: {
    /** Set while enrolling (the new, unverified factor); omitted at sign-in (the verified one). */
    factorId?: string;
    rawCode: string;
    rateLimit: RateLimitCheck;
    failures: TotpFailureGuard;
    /** Set by the verify route: a new enrolment comes back with its first set of backup codes. */
    backupCodes?: BackupCodeDeps;
    /** Set by the verify route: a sign-in with the authenticator proves the owner still has it. */
    recovery?: PendingRecoveryCanceller;
  },
): Promise<VerifyTotpResult> {
  const code = normalizeOtpInput(input.rawCode);
  if (!code) return { outcome: "malformed" };

  const user = await port.getUser();
  if (!user) return { outcome: "no_session" };

  const lockedFor = await input.failures.lockedFor(user.id);
  if (lockedFor > 0) return { outcome: "locked", retryAfterSeconds: lockedFor };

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
    await recordTotpFailure(port, input.failures, user, target.id);
    return { outcome: "invalid" };
  }

  const enrolled = target.status !== "verified";
  await port.audit({ action: enrolled ? "mfa_enrolled" : "mfa_verified", userId: user.id, metadata }).catch(() => undefined);
  if (!enrolled) {
    if (input.recovery) await cancelRecoveryBecause(port, input.recovery, user, "totp_verified");
    return { outcome: "verified", enrolled };
  }

  await port.securityAlert({ kind: "authenticator_added", userId: user.id, email: user.email });
  // The authenticator is already active; a storage failure must not undo that. The owner can make a set later.
  const backupCodes = input.backupCodes ? await issueBackupCodes(input.backupCodes, user.id).catch(() => undefined) : undefined;
  if (backupCodes) await port.audit({ action: "mfa_backup_codes_generated", userId: user.id }).catch(() => undefined);
  return backupCodes ? { outcome: "verified", enrolled, backupCodes } : { outcome: "verified", enrolled };
}

export type RegenerateBackupCodesResult =
  | { ok: true; codes: string[] }
  | { ok: false; reason: "no_session" | "not_enrolled" | "step_up_required" }
  | { ok: false; reason: "rate_limited"; retryAfterSeconds: number };

/** A new set replaces the old one entirely, so it needs a fresh authenticator code like any sensitive change. */
export async function regenerateBackupCodes(
  port: MfaPort,
  deps: BackupCodeDeps,
  input: { now: Date; rateLimit: RateLimitCheck },
): Promise<RegenerateBackupCodesResult> {
  const user = await port.getUser();
  if (!user) return { ok: false, reason: "no_session" };
  if (!totpFactors(await port.listFactors()).some((factor) => factor.status === "verified")) return { ok: false, reason: "not_enrolled" };
  const assurance = await port.getAssurance();
  if (assurance.currentLevel !== "aal2" || !isStepUpFresh(assurance.totpVerifiedAt, input.now)) return { ok: false, reason: "step_up_required" };

  const limit = await input.rateLimit(user.id);
  if (!limit.allowed) return { ok: false, reason: "rate_limited", retryAfterSeconds: limit.retryAfterSeconds };

  const codes = await issueBackupCodes(deps, user.id);
  await port.audit({ action: "mfa_backup_codes_generated", userId: user.id }).catch(() => undefined);
  await port.securityAlert({ kind: "backup_codes_generated", userId: user.id, email: user.email });
  return { ok: true, codes };
}

export interface MfaRecoveryDeps {
  port: MfaPort;
  otp: OtpDeps;
  sendCode(input: { to: string; code: string; expiresAt: Date }): Promise<void>;
  recovery: RecoveryStore;
  /** The cancel link for the email, or null when the app URL is not configured. */
  cancelUrl(token: string): string | null;
  context: { ipAddress: string | null; device: string };
}

export type RecoveryRequestResult =
  | { status: "sent"; cooldownSeconds: number }
  | { status: "cooldown"; retryAfterSeconds: number }
  | { status: "no_session" }
  | { status: "not_enrolled" }
  | { status: "admin_blocked" }
  | { status: "send_failed" };

/** The address comes from the session, never from the request, so nobody can aim a recovery at someone else. */
export async function requestMfaRecoveryCode(deps: MfaRecoveryDeps, input: { ipAddress: string | null }): Promise<RecoveryRequestResult> {
  const user = await deps.port.getUser();
  if (!user) return { status: "no_session" };
  // An admin's mailbox must not be one step from the admin console: backup codes or another admin (spec K2).
  if (user.role === "admin") return { status: "admin_blocked" };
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
  | { outcome: "scheduled"; executeAfter: Date }
  | { outcome: "no_session" }
  | { outcome: "admin_blocked" }
  | { outcome: "malformed" }
  | Exclude<OtpVerification, { outcome: "valid" }>;

/**
 * Two proofs (the password behind this aal1 session, and the mailbox) only start a 24-hour clock. The owner
 * gets an email with a cancel link, and any successful authenticator sign-in in the meantime cancels it too.
 */
export async function confirmMfaRecovery(deps: MfaRecoveryDeps, input: { rawCode: string }): Promise<RecoveryConfirmResult> {
  const user = await deps.port.getUser();
  if (!user) return { outcome: "no_session" };
  if (user.role === "admin") return { outcome: "admin_blocked" };

  const result = await verifyOtp(deps.otp, { userId: user.id, purpose: "mfa_recovery", rawCode: input.rawCode });
  if (result.outcome !== "valid") return result;

  const cancel = newCancelToken();
  const { executeAfter } = await deps.recovery.schedule({
    userId: user.id,
    cancelTokenHash: cancel.hash,
    ipAddress: deps.context.ipAddress,
    device: deps.context.device,
  });
  await deps.port.audit({ action: "mfa_recovery_scheduled", userId: user.id }).catch(() => undefined);
  const url = deps.cancelUrl(cancel.token);
  await deps.port.securityAlert({
    kind: "recovery_scheduled",
    userId: user.id,
    email: user.email,
    ...(url ? { action: { label: "Batalkan Pemulihan", url } } : {}),
  });
  return { outcome: "scheduled", executeAfter };
}

type RecoveryPorts = Pick<MfaRecoveryDeps, "port" | "recovery">;

export type RecoveryStatusResult =
  | { state: "none" }
  | { state: "pending"; executeAfter: Date; ready: boolean }
  | { state: "admin_blocked" }
  | { state: "no_session" };

/** For the page only: whether the button is shown. completeMfaRecovery asks the database clock again. */
export async function recoveryStatus(deps: RecoveryPorts, now: Date = new Date()): Promise<RecoveryStatusResult> {
  const user = await deps.port.getUser();
  if (!user) return { state: "no_session" };
  if (user.role === "admin") return { state: "admin_blocked" };
  const status = await deps.recovery.status(user.id);
  if (status.state === "none") return status;
  return { state: "pending", executeAfter: status.executeAfter, ready: status.executeAfter.getTime() <= now.getTime() };
}

export type CompleteRecoveryResult = { outcome: "recovered" | "not_ready" | "none" | "no_session" | "admin_blocked" };

/**
 * The request is marked completed before the factors go, under the database's row lock, so two presses
 * cannot both run it. If Supabase then fails to delete a factor the error reaches the person, and an admin
 * reset is the way forward; that is rarer and safer than letting a request complete twice.
 */
export async function completeMfaRecovery(deps: RecoveryPorts): Promise<CompleteRecoveryResult> {
  const { port } = deps;
  const user = await port.getUser();
  if (!user) return { outcome: "no_session" };
  if (user.role === "admin") return { outcome: "admin_blocked" };

  const completed = await deps.recovery.complete(user.id);
  if (completed !== "completed") return { outcome: completed };

  await port.audit({ action: "mfa_recovery_used", userId: user.id }).catch(() => undefined);
  for (const factor of totpFactors(await port.listFactors())) {
    await port.adminDeleteFactor(user.id, factor.id);
    await port.audit({ action: "mfa_unenrolled", userId: user.id, metadata: { factorId: factor.id, reason: "email_recovery" } }).catch(() => undefined);
  }
  await port.securityAlert({ kind: "authenticator_recovered", userId: user.id, email: user.email });
  return { outcome: "recovered" };
}

/** From the emailed link: no session, so the token alone names the request. Wrong and used tokens look alike. */
export async function cancelRecoveryByToken(deps: RecoveryPorts, rawToken: string): Promise<"cancelled" | "not_found"> {
  const hash = hashCancelToken(rawToken);
  if (!hash) return "not_found";
  const owner = await deps.recovery.cancelByToken(hash);
  if (!owner) return "not_found";
  await deps.port.audit({ action: "mfa_recovery_cancelled", userId: owner.userId, metadata: { reason: "token" } }).catch(() => undefined);
  if (owner.email) await deps.port.securityAlert({ kind: "recovery_cancelled", userId: owner.userId, email: owner.email });
  return "cancelled";
}

export async function cancelOwnRecovery(deps: RecoveryPorts): Promise<"cancelled" | "not_found" | "no_session"> {
  const user = await deps.port.getUser();
  if (!user) return "no_session";
  if (!(await deps.recovery.cancelPending(user.id))) return "not_found";
  await deps.port.audit({ action: "mfa_recovery_cancelled", userId: user.id, metadata: { reason: "user" } }).catch(() => undefined);
  await deps.port.securityAlert({ kind: "recovery_cancelled", userId: user.id, email: user.email });
  return "cancelled";
}

export type PendingRecoveryCanceller = Pick<RecoveryStore, "cancelPending">;

/**
 * Someone who can still sign in with the authenticator or a backup code does not need the email recovery,
 * and a recovery they did not start should not outlive that proof (spec K2). Never fails the sign-in.
 */
async function cancelRecoveryBecause(
  port: MfaPort,
  recovery: PendingRecoveryCanceller,
  user: MfaUser,
  reason: "totp_verified" | "backup_code",
): Promise<void> {
  const cancelled = await recovery.cancelPending(user.id).catch(() => false);
  if (!cancelled) return;
  await port.audit({ action: "mfa_recovery_cancelled", userId: user.id, metadata: { reason } }).catch(() => undefined);
  await port.securityAlert({ kind: "recovery_cancelled", userId: user.id, email: user.email });
}

export type RedeemBackupCodeResult =
  | { outcome: "recovered" | "invalid" | "malformed" | "no_session" | "not_enrolled" }
  | { outcome: "rate_limited"; retryAfterSeconds: number };

/**
 * Supabase raises a session to aal2 only through its own TOTP verify, so a backup code cannot sign in by
 * itself. It works as instant recovery instead: every TOTP factor goes and the next screen is a new
 * enrolment (spec K1). No waiting period, unlike email: only an aal2 session ever saw these codes.
 */
export async function redeemBackupCode(
  deps: BackupCodeDeps & { port: MfaPort; recovery?: PendingRecoveryCanceller },
  input: { rawCode: string; rateLimit: RateLimitCheck },
): Promise<RedeemBackupCodeResult> {
  const code = normalizeBackupCode(input.rawCode);
  if (!code) return { outcome: "malformed" };

  const { port } = deps;
  const user = await port.getUser();
  if (!user) return { outcome: "no_session" };
  const factors = totpFactors(await port.listFactors());
  if (!factors.some((factor) => factor.status === "verified")) return { outcome: "not_enrolled" };

  const limit = await input.rateLimit(user.id);
  if (!limit.allowed) return { outcome: "rate_limited", retryAfterSeconds: limit.retryAfterSeconds };

  if (!(await deps.store.redeem(user.id, hashBackupCode(user.id, code, deps.pepper)))) {
    await port.audit({ action: "mfa_failed", userId: user.id, metadata: { method: "backup_code" } }).catch(() => undefined);
    return { outcome: "invalid" };
  }

  await port.audit({ action: "mfa_backup_code_used", userId: user.id }).catch(() => undefined);
  if (deps.recovery) await cancelRecoveryBecause(port, deps.recovery, user, "backup_code");
  for (const factor of factors) {
    await port.adminDeleteFactor(user.id, factor.id);
    await port.audit({ action: "mfa_unenrolled", userId: user.id, metadata: { factorId: factor.id, reason: "backup_code" } }).catch(() => undefined);
  }
  await port.securityAlert({ kind: "backup_code_used", userId: user.id, email: user.email });
  return { outcome: "recovered" };
}
