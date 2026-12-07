import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import type { BackupCodeStore } from "./backup-codes";

/** Service-role only: RLS gives browser tokens no access to auth_backup_codes (migration 0010). */
export function createSupabaseBackupStore(): BackupCodeStore {
  const admin = createSupabaseAdminClient();
  const table = () => admin.from("auth_backup_codes");

  return {
    async replaceAll(userId, hashes) {
      const { error } = await admin.rpc("replace_auth_backup_codes", { p_user_id: userId, p_hashes: hashes });
      if (error) throw new Error(`Backup code replace failed: ${error.code ?? error.message}`);
    },

    // One conditional UPDATE: two requests with the same code cannot both see used_at as null.
    async redeem(userId, hash) {
      const { data, error } = await table()
        .update({ used_at: new Date().toISOString() })
        .eq("user_id", userId)
        .eq("code_hash", hash)
        .is("used_at", null)
        .select("id");
      if (error) throw new Error(`Backup code redeem failed: ${error.code ?? error.message}`);
      return (data ?? []).length === 1;
    },

    async remaining(userId) {
      const { count, error } = await table().select("id", { count: "exact", head: true }).eq("user_id", userId).is("used_at", null);
      if (error) throw new Error(`Backup code count failed: ${error.code ?? error.message}`);
      return count ?? 0;
    },
  };
}
