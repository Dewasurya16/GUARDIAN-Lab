import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import type { OtpAttemptSnapshot } from "./otp-code";
import type { OtpStore } from "./service";

const ClaimRowSchema = z.object({
  id: z.string().uuid(),
  code_hash: z.string().regex(/^[0-9a-f]{64}$/),
  attempt_count: z.number().int().nonnegative(),
  status: z.enum(["claimed", "expired", "exhausted"]),
});

/** An unknown status must never be read as a claim: that would turn a database change into a free guess. */
export function parseClaimRows(data: unknown): OtpAttemptSnapshot | null {
  const rows = Array.isArray(data) ? data : [];
  if (rows.length === 0) return null;
  if (rows.length > 1) throw new Error(`claim_auth_otp_attempt returned ${rows.length} rows, expected at most 1`);

  const parsed = ClaimRowSchema.safeParse(rows[0]);
  if (!parsed.success) {
    throw new Error(`claim_auth_otp_attempt returned an unexpected row: ${parsed.error.issues[0]?.path.join(".")}`);
  }
  return {
    id: parsed.data.id,
    codeHash: parsed.data.code_hash,
    attemptCount: parsed.data.attempt_count,
    status: parsed.data.status,
  };
}

/** Service-role only: RLS gives browser tokens no access to this table (migration 0008). */
export function createSupabaseOtpStore(): OtpStore {
  const admin = createSupabaseAdminClient();
  const table = () => admin.from("auth_otp_codes");

  return {
    async latestIssuedAt(userId, purpose) {
      const { data, error } = await table()
        .select("created_at")
        .eq("user_id", userId)
        .eq("purpose", purpose)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw new Error(`OTP cooldown lookup failed: ${error.code ?? error.message}`);
      return data ? new Date(data.created_at) : null;
    },

    async replaceLiveCode(input) {
      const retired = await table()
        .update({ consumed_at: new Date().toISOString() })
        .eq("user_id", input.userId)
        .eq("purpose", input.purpose)
        .is("consumed_at", null);
      if (retired.error) throw new Error(`OTP retire failed: ${retired.error.code ?? retired.error.message}`);

      const inserted = await table().insert({
        user_id: input.userId,
        purpose: input.purpose,
        code_hash: input.codeHash,
        expires_at: input.expiresAt.toISOString(),
        ip_address: input.ipAddress,
      });
      if (inserted.error) throw new Error(`OTP insert failed: ${inserted.error.code ?? inserted.error.message}`);
    },

    async claimAttempt(userId, purpose, maxAttempts) {
      const { data, error } = await admin.rpc("claim_auth_otp_attempt", {
        p_user_id: userId,
        p_purpose: purpose,
        p_max_attempts: maxAttempts,
      });
      if (error) throw new Error(`OTP claim failed: ${error.code ?? error.message}`);
      return parseClaimRows(data);
    },

    async consume(codeId) {
      const { data, error } = await table()
        .update({ consumed_at: new Date().toISOString() })
        .eq("id", codeId)
        .is("consumed_at", null)
        .select("id");
      if (error) throw new Error(`OTP consume failed: ${error.code ?? error.message}`);
      return (data ?? []).length === 1;
    },

    async purgeStale(expiredBefore) {
      const { error } = await table().delete().lt("expires_at", expiredBefore.toISOString());
      if (error) throw new Error(`OTP purge failed: ${error.code ?? error.message}`);
    },
  };
}
