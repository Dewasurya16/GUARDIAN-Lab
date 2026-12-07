import { Login3DShell } from "@/app/login/login-3d-shell";
import { maskEmail } from "@/lib/email/layout";
import { guardMfaPage } from "../mfa-page-guard";
import { MfaRecoveryForm } from "./mfa-recovery-form";

export const dynamic = "force-dynamic";

export default async function MfaRecoveryPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next, email } = await guardMfaPage("recover", (await searchParams).next);
  return (
    <Login3DShell kicker="Pemulihan Akses" heading="HP Hilang atau Diganti?" description="Pulihkan akses lewat email akun Anda.">
      <MfaRecoveryForm next={next} maskedEmail={maskEmail(email)} />
    </Login3DShell>
  );
}
