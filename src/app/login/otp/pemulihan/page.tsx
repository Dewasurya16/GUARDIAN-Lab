import { Login3DShell } from "@/app/login/login-3d-shell";
import { createSupabaseRecoveryStore } from "@/features/auth-mfa/supabase-recovery-store";
import { maskEmail } from "@/lib/email/layout";
import { createChildLogger } from "@/lib/logger";
import { guardMfaPage } from "../mfa-page-guard";
import { MfaRecoveryForm, type RecoveryView } from "./mfa-recovery-form";

export const dynamic = "force-dynamic";

const logger = createChildLogger({ route: "/login/otp/pemulihan" });

/** Read on the server so the form opens in the right state, without a loading flash. */
async function loadView(userId: string, role: string): Promise<RecoveryView> {
  if (role === "admin") return { state: "admin_blocked" };
  try {
    const status = await createSupabaseRecoveryStore().status(userId);
    if (status.state === "none") return { state: "none" };
    return { state: "pending", executeAfter: status.executeAfter.toISOString(), ready: status.executeAfter.getTime() <= Date.now() };
  } catch (error) {
    logger.warn({ err: error instanceof Error ? error.message : String(error) }, "Could not read recovery status");
    return { state: "unavailable" };
  }
}

export default async function MfaRecoveryPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next, email, userId, role } = await guardMfaPage("recover", (await searchParams).next);
  const view = await loadView(userId, role);
  return (
    <Login3DShell kicker="Pemulihan Akses" heading="HP Hilang atau Diganti?" description="Pakai kode cadangan, atau pulihkan lewat email akun Anda.">
      {/* Keyed by the state: "Periksa Lagi" refreshes the page, and a changed state must start the form afresh. */}
      <MfaRecoveryForm key={JSON.stringify(view)} next={next} maskedEmail={maskEmail(email)} initialView={view} />
    </Login3DShell>
  );
}
