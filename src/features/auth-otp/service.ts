import {
  OTP_POLICY,
  decideOtpVerification,
  generateOtpCode,
  hashOtpCode,
  normalizeOtpInput,
  resendCooldownSeconds,
  type OtpAttemptSnapshot,
  type OtpPurpose,
  type OtpVerification,
} from "./otp-code";

const STALE_AFTER_MS = 24 * 60 * 60_000;

export interface OtpStore {
  latestIssuedAt(userId: string, purpose: OtpPurpose): Promise<Date | null>;
  /** Retires every live code of this user and purpose, then stores the new one. */
  replaceLiveCode(input: {
    userId: string;
    purpose: OtpPurpose;
    codeHash: string;
    expiresAt: Date;
    ipAddress: string | null;
  }): Promise<void>;
  /** Atomically spends one attempt on the newest live code before any comparison happens. */
  claimAttempt(userId: string, purpose: OtpPurpose, maxAttempts: number): Promise<OtpAttemptSnapshot | null>;
  /** False when another request already used the code. */
  consume(codeId: string): Promise<boolean>;
  purgeStale(expiredBefore: Date): Promise<void>;
}

export interface OtpDeps {
  store: OtpStore;
  pepper: string;
  now?: () => Date;
  generateCode?: () => string;
}

export type IssueOtpResult =
  | { ok: true; code: string; expiresAt: Date; cooldownSeconds: number }
  | { ok: false; reason: "cooldown"; retryAfterSeconds: number };

export async function issueOtp(
  deps: OtpDeps,
  input: { userId: string; purpose: OtpPurpose; ipAddress: string | null },
): Promise<IssueOtpResult> {
  const now = deps.now?.() ?? new Date();

  const wait = resendCooldownSeconds(await deps.store.latestIssuedAt(input.userId, input.purpose), now);
  if (wait > 0) return { ok: false, reason: "cooldown", retryAfterSeconds: wait };

  const code = (deps.generateCode ?? generateOtpCode)();
  const expiresAt = new Date(now.getTime() + OTP_POLICY.ttlMs);
  await deps.store.replaceLiveCode({
    userId: input.userId,
    purpose: input.purpose,
    codeHash: hashOtpCode({ userId: input.userId, purpose: input.purpose, code }, deps.pepper),
    expiresAt,
    ipAddress: input.ipAddress,
  });

  // Housekeeping only: a failed sweep leaves rows that are already unusable, so it must not fail the send.
  await deps.store.purgeStale(new Date(now.getTime() - STALE_AFTER_MS)).catch(() => undefined);

  return { ok: true, code, expiresAt, cooldownSeconds: Math.ceil(OTP_POLICY.resendCooldownMs / 1_000) };
}

export async function verifyOtp(
  deps: OtpDeps,
  input: { userId: string; purpose: OtpPurpose; rawCode: string },
): Promise<OtpVerification | { outcome: "malformed" }> {
  const code = normalizeOtpInput(input.rawCode);
  if (!code) return { outcome: "malformed" };

  const snapshot = await deps.store.claimAttempt(input.userId, input.purpose, OTP_POLICY.maxAttempts);
  const decision = decideOtpVerification({
    snapshot,
    candidateHash: hashOtpCode({ userId: input.userId, purpose: input.purpose, code }, deps.pepper),
  });
  if (decision.outcome !== "valid") return decision;

  return (await deps.store.consume(decision.codeId)) ? decision : { outcome: "not_found" };
}
