import { Login3DShell } from "@/app/login/login-3d-shell";
import { CancelRecoveryForm } from "./cancel-recovery-form";

export const dynamic = "force-dynamic";

/** Opened from the "pemulihan dijadwalkan" email, usually without a session: the token in the URL is enough. */
export default function CancelRecoveryPage() {
  return (
    <Login3DShell
      kicker="Pemulihan Akses"
      heading="Batalkan Pemulihan Authenticator"
      description="Hentikan penghapusan authenticator yang dijadwalkan untuk akun Anda."
    >
      <CancelRecoveryForm />
    </Login3DShell>
  );
}
