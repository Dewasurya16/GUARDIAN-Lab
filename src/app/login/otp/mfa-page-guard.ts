import { redirect } from "next/navigation";
import { mfaPageRedirect, resolveMfaStep, safeNextPath, type MfaPage } from "@/features/auth-mfa/mfa-state";
import { createSupabaseMfaPort } from "@/features/auth-mfa/supabase-mfa-port";
import type { AnalystRole } from "@/lib/db/database.types";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";

/**
 * Runs before any code screen renders. Never call inside try/catch: redirect() works by throwing.
 * Simulation mode has no Supabase session and no TOTP (spec K5), so it goes straight on.
 */
export async function guardMfaPage(
  page: MfaPage,
  rawNext: string | undefined,
): Promise<{ next: string; email: string; userId: string; role: AnalystRole }> {
  const next = safeNextPath(rawNext);
  if (!isSupabaseConfigured()) redirect(next);

  const port = await createSupabaseMfaPort({ ipAddress: null });
  const user = await port.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`);

  const target = mfaPageRedirect(page, resolveMfaStep(await port.getAssurance()), next);
  if (target) redirect(target);
  return { next, email: user.email, userId: user.id, role: user.role };
}
