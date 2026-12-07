import { Login3DShell } from "@/app/login/login-3d-shell";
import { guardMfaPage } from "../mfa-page-guard";
import { MfaEnrollForm } from "./mfa-enroll-form";

export const dynamic = "force-dynamic";

export default async function MfaEnrollPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await guardMfaPage("enroll", (await searchParams).next);
  return (
    <Login3DShell
      kicker="Verifikasi Dua Langkah"
      heading="Hubungkan Aplikasi Authenticator"
      description="Wajib untuk setiap akun GUARDIANS. Cukup sekali per HP."
      wide
    >
      <MfaEnrollForm next={next} />
    </Login3DShell>
  );
}
