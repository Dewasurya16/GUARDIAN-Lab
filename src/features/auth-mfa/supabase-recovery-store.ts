import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { RECOVERY_DELAY_SECONDS, type RecoveryStore } from "./recovery-schedule";

const ScheduledRowSchema = z.object({ id: z.string().uuid(), execute_after: z.string() });
const CompletedRowSchema = z.object({ status: z.enum(["completed", "not_ready", "none"]) });

function singleRow<T>(data: unknown, schema: z.ZodType<T>, fn: string): T {
  const rows = Array.isArray(data) ? data : [];
  if (rows.length !== 1) throw new Error(`${fn} returned ${rows.length} rows, expected 1`);
  return schema.parse(rows[0]);
}

/** Service-role only: RLS gives browser tokens no access to auth_mfa_recovery_requests (migration 0010). */
export function createSupabaseRecoveryStore(): RecoveryStore {
  const admin = createSupabaseAdminClient();
  const table = () => admin.from("auth_mfa_recovery_requests");
  const resolved = () => ({ status: "cancelled" as const, resolved_at: new Date().toISOString() });

  return {
    async schedule(input) {
      const { data, error } = await admin.rpc("schedule_auth_mfa_recovery", {
        p_user_id: input.userId,
        p_delay_seconds: RECOVERY_DELAY_SECONDS,
        p_cancel_token_hash: input.cancelTokenHash,
        p_ip: input.ipAddress,
        p_user_agent: input.device,
      });
      if (error) throw new Error(`Recovery schedule failed: ${error.code ?? error.message}`);
      const row = singleRow(data, ScheduledRowSchema, "schedule_auth_mfa_recovery");
      return { id: row.id, executeAfter: new Date(row.execute_after) };
    },

    async status(userId) {
      const { data, error } = await table().select("execute_after").eq("user_id", userId).eq("status", "pending").maybeSingle();
      if (error) throw new Error(`Recovery status failed: ${error.code ?? error.message}`);
      return data ? { state: "pending", executeAfter: new Date(data.execute_after) } : { state: "none" };
    },

    async complete(userId) {
      const { data, error } = await admin.rpc("complete_auth_mfa_recovery", { p_user_id: userId });
      if (error) throw new Error(`Recovery complete failed: ${error.code ?? error.message}`);
      return singleRow(data, CompletedRowSchema, "complete_auth_mfa_recovery").status;
    },

    async cancelPending(userId) {
      const { data, error } = await table().update(resolved()).eq("user_id", userId).eq("status", "pending").select("id");
      if (error) throw new Error(`Recovery cancel failed: ${error.code ?? error.message}`);
      return (data ?? []).length > 0;
    },

    async cancelByToken(tokenHash) {
      const { data, error } = await table().update(resolved()).eq("cancel_token_hash", tokenHash).eq("status", "pending").select("user_id");
      if (error) throw new Error(`Recovery cancel failed: ${error.code ?? error.message}`);
      const userId = data?.[0]?.user_id;
      if (!userId) return null;
      const profile = await admin.from("user_profiles").select("email").eq("id", userId).maybeSingle();
      return { userId, email: profile.data?.email ?? null };
    },
  };
}
