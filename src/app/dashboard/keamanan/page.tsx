import { SecurityClient } from "@/app/dashboard/keamanan/security-client";
import { createSupabaseMfaPort } from "@/features/auth-mfa/supabase-mfa-port";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { createChildLogger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const logger = createChildLogger({ route: "/dashboard/keamanan" });

/** The dashboard layout has already required an aal2 session; this page only reads the factor list. */
export default async function SecurityPage() {
  const check = await getCurrentAnalystSession();
  const simulation = check.status !== "authenticated" || check.session.isSimulation;
  if (simulation) return <SecurityClient simulation authenticator={null} loadFailed={false} />;

  try {
    const port = await createSupabaseMfaPort({ ipAddress: null });
    const verified = (await port.listFactors()).find((factor) => factor.factorType === "totp" && factor.status === "verified");
    return <SecurityClient simulation={false} authenticator={verified ? { addedAt: verified.createdAt ?? null } : null} loadFailed={!verified} />;
  } catch (error) {
    logger.warn({ err: error instanceof Error ? error.message : String(error) }, "Could not read MFA factors");
    return <SecurityClient simulation={false} authenticator={null} loadFailed />;
  }
}
