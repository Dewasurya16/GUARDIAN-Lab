import { Login3DShell } from "@/app/login/login-3d-shell";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import { ForgotPasswordForm } from "./forgot-password-form";

export const dynamic = "force-dynamic";

export default function ForgotPasswordPage() {
  return (
    <Login3DShell
      kicker="Pemulihan Akun"
      heading="Lupa Kata Sandi"
      description="Masukkan email akun SOC Anda. Kami kirim tautan untuk membuat kata sandi baru."
    >
      <ForgotPasswordForm supabaseReady={isSupabaseConfigured()} />
    </Login3DShell>
  );
}
