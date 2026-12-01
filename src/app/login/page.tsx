import { redirect } from "next/navigation";
import { Login3DShell } from "@/app/login/login-3d-shell";
import { LoginForm } from "@/app/login/login-form";
import {
  INACTIVE_ACCOUNT_MESSAGE,
  getCurrentAnalystSession,
} from "@/lib/auth/session";
import { isSimulationModeAllowed, isSupabaseConfigured } from "@/lib/db/connection-mode";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reason?: string }>;
}) {
  const sessionCheck = await getCurrentAnalystSession();
  const params = await searchParams;
  const safeNext =
    params.next && params.next.startsWith("/dashboard") ? params.next : "/dashboard";

  if (sessionCheck.status === "authenticated") {
    redirect(safeNext);
  }

  const initialNotice =
    sessionCheck.status === "inactive"
      ? sessionCheck.message
      : params.reason === "inactive"
        ? INACTIVE_ACCOUNT_MESSAGE
        : undefined;

  return (
    <Login3DShell>
      <LoginForm
        supabaseReady={isSupabaseConfigured()}
        simulationAllowed={isSimulationModeAllowed()}
        initialNotice={initialNotice}
        redirectTarget={safeNext}
      />
    </Login3DShell>
  );
}
