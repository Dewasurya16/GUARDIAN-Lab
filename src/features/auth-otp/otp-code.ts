import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const OTP_POLICY = {
  length: 6,
  ttlMs: 10 * 60_000,
  maxAttempts: 5,
  resendCooldownMs: 60_000,
} as const;

export const OtpPurposeSchema = z.enum(["email_verify", "mfa_recovery"]);
export type OtpPurpose = z.infer<typeof OtpPurposeSchema>;

const CODE_SPACE = 10 ** OTP_POLICY.length;
const CODE_PATTERN = new RegExp(`^[0-9]{${OTP_POLICY.length}}$`);
const HASH_PATTERN = /^[0-9a-f]{64}$/;

export function generateOtpCode(draw: (max: number) => number = (max) => randomInt(max)): string {
  return String(draw(CODE_SPACE)).padStart(OTP_POLICY.length, "0");
}

/** People paste codes as "123 456" or "123-456"; only ASCII digits count, so look-alike numerals are refused. */
export function normalizeOtpInput(raw: string): string | null {
  const compact = raw.replace(/[\s-]/g, "");
  return CODE_PATTERN.test(compact) ? compact : null;
}

/**
 * HMAC rather than a bare hash: with a million possible codes, an unkeyed hash is reversed by trying them all.
 * The user and purpose are inside the MAC so a stored hash is only ever valid for the code it was issued as.
 */
export function hashOtpCode(input: { userId: string; purpose: OtpPurpose; code: string }, pepper: string): string {
  return createHmac("sha256", pepper).update(`${input.purpose}:${input.userId}:${input.code}`).digest("hex");
}

export function otpHashMatches(candidateHash: string, storedHash: string): boolean {
  if (!HASH_PATTERN.test(candidateHash) || !HASH_PATTERN.test(storedHash)) return false;
  return timingSafeEqual(Buffer.from(candidateHash, "hex"), Buffer.from(storedHash, "hex"));
}

/**
 * What the database returned after trying to claim one attempt on the live code.
 * `status` is decided by the database clock alone, so app and database never disagree about expiry.
 * `attemptCount` already includes the attempt being made when `status` is "claimed".
 */
export interface OtpAttemptSnapshot {
  id: string;
  codeHash: string;
  attemptCount: number;
  status: "claimed" | "expired" | "exhausted";
}

export type OtpVerification =
  | { outcome: "valid"; codeId: string }
  | { outcome: "invalid"; attemptsRemaining: number }
  | { outcome: "expired" }
  | { outcome: "attempts_exceeded" }
  | { outcome: "not_found" };

export function decideOtpVerification(input: {
  snapshot: OtpAttemptSnapshot | null;
  candidateHash: string;
}): OtpVerification {
  const { snapshot, candidateHash } = input;
  if (!snapshot) return { outcome: "not_found" };
  if (snapshot.status === "expired") return { outcome: "expired" };
  if (snapshot.status === "exhausted") return { outcome: "attempts_exceeded" };
  if (otpHashMatches(candidateHash, snapshot.codeHash)) return { outcome: "valid", codeId: snapshot.id };
  return { outcome: "invalid", attemptsRemaining: Math.max(0, OTP_POLICY.maxAttempts - snapshot.attemptCount) };
}

export function resendCooldownSeconds(lastIssuedAt: Date | null, now: Date): number {
  if (!lastIssuedAt) return 0;
  const elapsed = now.getTime() - lastIssuedAt.getTime();
  const remainingMs = Math.min(OTP_POLICY.resendCooldownMs, OTP_POLICY.resendCooldownMs - elapsed);
  return remainingMs > 0 ? Math.ceil(remainingMs / 1_000) : 0;
}
