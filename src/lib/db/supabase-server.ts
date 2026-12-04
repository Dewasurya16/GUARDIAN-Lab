import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Database } from "@/lib/db/database.types";
import { getPublicEnv } from "@/lib/env";
import { createChildLogger } from "@/lib/logger";

interface CookieToSet {
  name: string;
  value: string;
  options: CookieOptions;
}

export type SupabaseServerClient = ReturnType<typeof createServerClient<Database>>;

/**
 * Creates a request-scoped Supabase client for Server Components and Route Handlers.
 * Always operates under the authenticated analyst's JWT and PostgreSQL RLS policies.
 */
export async function createSupabaseServerClient(): Promise<SupabaseServerClient> {
  const { NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY } = getPublicEnv();
  const cookieStore = await cookies();

  return createServerClient<Database>(
    NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      global: {
        async fetch(input, init) {
          try {
            return await fetch(input, init);
          } catch (error) {
            const cause = error instanceof Error ? error.cause as { code?: unknown; errors?: { code?: unknown }[] } | undefined : undefined;
            const code = (value: unknown) => typeof value === "string" && /^[A-Z_0-9]{1,60}$/.test(value) ? value : undefined;
            createChildLogger({ component: "supabase-transport" }).warn({
              networkCode: code(cause?.code),
              connectionCodes: Array.isArray(cause?.errors) ? cause.errors.map(item => code(item.code)).filter(Boolean) : undefined,
            }, "Supabase network request failed");
            throw error;
          }
        },
      },
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet: CookieToSet[]) {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, options);
            }
          } catch {
            // Ignored when invoked from a read-only Server Component render pass.
          }
        },
      },
    },
  );
}
