import { createHash } from "node:crypto";
import { z } from "zod";
import { isSupabaseAdminConfigured } from "@/lib/db/connection-mode";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createChildLogger } from "@/lib/logger";
import { SlidingWindowRateLimiter, type RateLimitResult } from "@/lib/tools/web-rate-limiter";

const logger = createChildLogger({ component: "shared-rate-limiter" });

export interface RateLimitStore {
  /** Counts one hit in the current window of the bucket; returns the window's total so far. */
  hit(bucketKey: string, windowSeconds: number): Promise<{ hits: number; retryAfterSeconds?: number }>;
  /** Reads the current window's total without counting a hit (migration 0010). */
  peek(bucketKey: string, windowSeconds: number): Promise<{ hits: number; retryAfterSeconds: number }>;
}

const RowSchema = z.object({ hit_count: z.number().int().nonnegative(), retry_after_seconds: z.number().int().nonnegative() });

export function parseRateLimitRows(data: unknown, fn = "hit_auth_rate_limit"): { hits: number; retryAfterSeconds: number } {
  const rows = Array.isArray(data) ? data : [];
  if (rows.length !== 1) throw new Error(`${fn} returned ${rows.length} rows, expected 1`);
  const row = RowSchema.parse(rows[0]);
  return { hits: row.hit_count, retryAfterSeconds: row.retry_after_seconds };
}

function supabaseStore(): RateLimitStore | null {
  if (!isSupabaseAdminConfigured()) return null;
  const admin = createSupabaseAdminClient();
  return {
    async hit(bucketKey, windowSeconds) {
      const { data, error } = await admin.rpc("hit_auth_rate_limit", { p_key: bucketKey, p_window_seconds: windowSeconds });
      if (error) throw new Error(`hit_auth_rate_limit failed: ${error.code ?? error.message}`);
      return parseRateLimitRows(data);
    },
    async peek(bucketKey, windowSeconds) {
      const { data, error } = await admin.rpc("peek_auth_rate_limit", { p_key: bucketKey, p_window_seconds: windowSeconds });
      if (error) throw new Error(`peek_auth_rate_limit failed: ${error.code ?? error.message}`);
      return parseRateLimitRows(data, "peek_auth_rate_limit");
    },
  };
}

/**
 * Counts in Postgres (migration 0009) so every server instance shares one count. When the database is
 * unreachable or not configured, the per-process limiter still applies: weaker, but never no limit at all.
 */
export class SharedRateLimiter {
  private readonly fallback: SlidingWindowRateLimiter;
  private readonly windowSeconds: number;

  constructor(
    private readonly name: string,
    private readonly limit: number,
    windowMs: number,
    private readonly resolveStore: () => RateLimitStore | null = supabaseStore,
  ) {
    this.fallback = new SlidingWindowRateLimiter(limit, windowMs);
    this.windowSeconds = Math.ceil(windowMs / 1_000);
  }

  // Hashed: the table must not become a list of who tried to sign in from where.
  private bucket(key: string): string {
    return `${this.name}:${createHash("sha256").update(key).digest("hex")}`;
  }

  async check(key: string): Promise<RateLimitResult> {
    try {
      const store = this.resolveStore();
      if (store) {
        const { hits, retryAfterSeconds } = await store.hit(this.bucket(key), this.windowSeconds);
        const allowed = hits <= this.limit;
        return {
          allowed,
          remaining: Math.max(0, this.limit - hits),
          limit: this.limit,
          retryAfterSeconds: allowed ? 0 : Math.max(1, retryAfterSeconds ?? this.windowSeconds),
        };
      }
    } catch (error) {
      logger.warn({ limiter: this.name, err: error instanceof Error ? error.message : String(error) }, "Shared rate limit unavailable, using per-process limit");
    }
    return this.fallback.check(key);
  }

  /**
   * If the store answers check() but fails here, the per-process count is lower than the shared one, so a
   * lock built on peek can open early during an outage. The per-attempt limiter still bounds guessing then.
   */
  async peek(key: string): Promise<{ hits: number; retryAfterSeconds: number }> {
    try {
      const store = this.resolveStore();
      if (store) return await store.peek(this.bucket(key), this.windowSeconds);
    } catch (error) {
      logger.warn({ limiter: this.name, err: error instanceof Error ? error.message : String(error) }, "Shared rate limit peek unavailable, using per-process count");
    }
    return this.fallback.count(key);
  }

  reset(): void {
    this.fallback.reset();
  }
}

// Spec 2026-12-07 R4 and R5. Same limits as the per-process versions they replace.
export const authRegisterRateLimiter = new SharedRateLimiter("register_ip", 5, 10 * 60_000);
export const emailCodeSendIpRateLimiter = new SharedRateLimiter("email_send_ip", 10, 10 * 60_000);
export const emailCodeSendAddressRateLimiter = new SharedRateLimiter("email_send_address", 5, 60 * 60_000);
export const emailCodeConfirmIpRateLimiter = new SharedRateLimiter("email_confirm_ip", 30, 10 * 60_000);
// Keyed per user: ten tries in ten minutes leaves a 6-digit code out of guessing range.
export const mfaVerifyRateLimiter = new SharedRateLimiter("mfa_verify_user", 10, 10 * 60_000);
export const mfaRecoverySendRateLimiter = new SharedRateLimiter("mfa_recovery_send_user", 5, 60 * 60_000);
export const adminMfaResetRateLimiter = new SharedRateLimiter("admin_mfa_reset", 5, 60_000);

// Spec 2026-12-08 (MFA hardening). Recovery confirm has its own bucket so typos on email
// verification from the same network never block a recovery (R7.1).
export const mfaRecoveryConfirmIpRateLimiter = new SharedRateLimiter("mfa_recovery_confirm_ip", 30, 10 * 60_000);
export const mfaRecoveryCancelIpRateLimiter = new SharedRateLimiter("mfa_recovery_cancel_ip", 20, 10 * 60_000);
// Count wrong TOTP codes only; the lock reads them with peek (spec K3).
export const mfaFailureHourly = new SharedRateLimiter("mfa_fail_hour", 15, 60 * 60_000);
export const mfaFailureDaily = new SharedRateLimiter("mfa_fail_day", 30, 24 * 60 * 60_000);
export const mfaBackupRedeemRateLimiter = new SharedRateLimiter("mfa_backup_user", 5, 10 * 60_000);
export const mfaBackupGenerateRateLimiter = new SharedRateLimiter("mfa_backup_generate_user", 5, 60 * 60_000);
