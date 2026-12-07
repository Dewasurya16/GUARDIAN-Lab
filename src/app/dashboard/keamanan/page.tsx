import { SecurityClient } from "@/app/dashboard/keamanan/security-client";
import { createSupabaseBackupStore } from "@/features/auth-mfa/supabase-backup-store";
import { createSupabaseMfaPort } from "@/features/auth-mfa/supabase-mfa-port";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { createChildLogger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const logger = createChildLogger({ route: "/dashboard/keamanan" });

/** The dashboard layout has already required an aal2 session; this page only reads the factor list. */
export default async function SecurityPage() {
  const check = await getCurrentAnalystSession();
  const simulation = check.status !== "authenticated" || check.session.isSimulation;
  if (simulation) return <SecurityClient simulation authenticator={null} loadFailed={false} backupCodesRemaining={null} />;

  try {
    const port = await createSupabaseMfaPort({ ipAddress: null });
    const verified = (await port.listFactors()).find((factor) => factor.factorType === "totp" && factor.status === "verified");
    // A missing count only hides the number; making a new set still works.
    const backupCodesRemaining = await createSupabaseBackupStore()
      .remaining(check.session.userId)
      .catch((error: unknown) => {
        logger.warn({ err: error instanceof Error ? error.message : String(error) }, "Could not count backup codes");
        return null;
      });
    return (
      <SecurityClient
        simulation={false}
        authenticator={verified ? { addedAt: verified.createdAt ?? null } : null}
        loadFailed={!verified}
        backupCodesRemaining={backupCodesRemaining}
      />
    );
  } catch (error) {
    logger.warn({ err: error instanceof Error ? error.message : String(error) }, "Could not read MFA factors");
    return <SecurityClient simulation={false} authenticator={null} loadFailed backupCodesRemaining={null} />;
  }
}
