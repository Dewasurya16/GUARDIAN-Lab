import { redirect } from "next/navigation";
import { Login3DShell } from "@/app/login/login-3d-shell";
import { LoginForm } from "@/app/login/login-form";
import { mfaGatePath } from "@/features/auth-mfa/mfa-state";
import { emailVerificationPolicy } from "@/features/auth-otp/email-verification";
import {
  getRecaptchaConfigStatus,
  getRecaptchaSiteKey,
} from "@/lib/auth/recaptcha";
import {
  INACTIVE_ACCOUNT_MESSAGE,
  getCurrentAnalystSession,
} from "@/lib/auth/session";
import {
  isSimulationModeAllowed,
  isSupabaseAdminConfigured,
  isSupabaseConfigured,
} from "@/lib/db/connection-mode";
import { isEmailConfigured } from "@/lib/email/config";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reason?: string; mode?: string }>;
}) {
  const sessionCheck = await getCurrentAnalystSession();
  const params = await searchParams;
  const safeNext =
    params.next && params.next.startsWith("/dashboard") ? params.next : "/dashboard";

  if (sessionCheck.status === "authenticated") {
    redirect(safeNext);
  }
  // Password already accepted: show the code screen, not the password form again.
  if (sessionCheck.status === "unauthenticated") {
    const gate = mfaGatePath(sessionCheck.reason, safeNext);
    if (gate) redirect(gate);
  }

  const initialMode = params.mode === "register" ? "register" : "login";

  const initialSuccess =
    params.reason === "mfa_replaced" ? "HP baru sudah aktif. Masuk lagi, lalu pakai kode dari HP baru." : undefined;

  const initialNotice =
    sessionCheck.status === "inactive"
      ? sessionCheck.message
      : params.reason === "inactive"
        ? INACTIVE_ACCOUNT_MESSAGE
        : undefined;

  const recaptchaStatus = getRecaptchaConfigStatus();
  const recaptchaSiteKey = recaptchaStatus === "enabled" ? getRecaptchaSiteKey() : null;

  return (
    <Login3DShell>
      <LoginForm
        supabaseReady={isSupabaseConfigured()}
        supabaseAdminReady={isSupabaseAdminConfigured()}
        simulationAllowed={isSimulationModeAllowed()}
        recaptchaSiteKey={recaptchaSiteKey}
        recaptchaMisconfigured={recaptchaStatus === "misconfigured"}
        initialNotice={initialNotice}
        initialSuccess={initialSuccess}
        initialMode={initialMode}
        redirectTarget={safeNext}
        emailVerification={emailVerificationPolicy({ emailConfigured: isEmailConfigured(), nodeEnv: process.env.NODE_ENV })}
      />
    </Login3DShell>
  );
}
