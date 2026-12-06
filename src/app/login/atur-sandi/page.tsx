import { Login3DShell } from "@/app/login/login-3d-shell";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import { ResetPasswordForm } from "./reset-password-form";

export const dynamic = "force-dynamic";

export default function ResetPasswordPage() {
  return (
    <Login3DShell
      kicker="Pemulihan Akun"
      heading="Buat Kata Sandi Baru"
      description="Pilih kata sandi baru untuk akun SOC Anda. Setelah disimpan, Anda langsung masuk."
    >
      <ResetPasswordForm supabaseReady={isSupabaseConfigured()} />
    </Login3DShell>
  );
}
