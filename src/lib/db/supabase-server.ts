import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Database } from "@/lib/db/database.types";
import { getPublicEnv } from "@/lib/env";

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
