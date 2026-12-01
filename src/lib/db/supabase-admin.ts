import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/database.types";
import { getServerEnv } from "@/lib/env";

let cachedAdminClient: SupabaseClient<Database> | null = null;

/**
 * Privileged Supabase client using Service Role credentials.
 * Restricted strictly to trusted server orchestrators and isolated BullMQ workers
 * for append-only `audit_logs` writes and `scan_jobs` lifecycle updates.
 */
export function createSupabaseAdminClient(): SupabaseClient<Database> {
  if (typeof window !== "undefined") {
    throw new Error(
      "createSupabaseAdminClient() is restricted to server/worker environments and cannot run in a browser.",
    );
  }

  if (cachedAdminClient) {
    return cachedAdminClient;
  }

  const env = getServerEnv();
  cachedAdminClient = createClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.SUPABASE_SERVICE_ROLE_KEY,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    },
  );

  return cachedAdminClient;
}

export function resetSupabaseAdminClientCache(): void {
  cachedAdminClient = null;
}
