import { createHash, randomBytes } from "node:crypto";

/** Email recovery waits this long before the authenticator goes, so the owner can still stop it (spec K2). */
export const RECOVERY_DELAY_SECONDS = 86_400;

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export type RecoveryStatus = { state: "none" } | { state: "pending"; executeAfter: Date };

export interface RecoveryStore {
  /** Cancels any pending request of the user and starts a new one, in one transaction (migration 0010). */
  schedule(input: { userId: string; cancelTokenHash: string; ipAddress: string | null; device: string | null }): Promise<{
    id: string;
    executeAfter: Date;
  }>;
  status(userId: string): Promise<RecoveryStatus>;
  /** Decided by the database clock under a row lock: "completed" at most once per request. */
  complete(userId: string): Promise<"completed" | "not_ready" | "none">;
  /** False when nothing was pending. */
  cancelPending(userId: string): Promise<boolean>;
  /** The owner of the pending request this token belongs to, after cancelling it; null for any other token. */
  cancelByToken(tokenHash: string): Promise<{ userId: string; email: string | null } | null>;
}

/**
 * 32 random bytes as base64url (43 characters). Stored as SHA-256 only: with this much entropy a keyed
 * hash adds nothing, and the token is worth nothing once the request is resolved.
 */
export function newCancelToken(draw: (bytes: number) => Buffer = randomBytes): { token: string; hash: string } {
  const token = draw(32).toString("base64url");
  return { token, hash: hashCancelToken(token)! };
}

export function hashCancelToken(token: string): string | null {
  return TOKEN_PATTERN.test(token) ? createHash("sha256").update(token).digest("hex") : null;
}

/**
 * The token travels in the fragment: browsers never send it to the server or in a Referer, so it stays out of
 * access logs. The page reads it and posts it.
 */
export function cancelRecoveryUrl(appUrl: string, token: string): string {
  return `${appUrl.replace(/\/+$/, "")}/login/otp/batal-pemulihan#token=${token}`;
}
