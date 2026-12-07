import { Login3DShell } from "@/app/login/login-3d-shell";
import { MfaChallengeForm } from "./mfa-challenge-form";
import { guardMfaPage } from "./mfa-page-guard";

export const dynamic = "force-dynamic";

export default async function MfaChallengePage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await guardMfaPage("challenge", (await searchParams).next);
  return (
    <Login3DShell kicker="Verifikasi Dua Langkah" heading="Masukkan Kode Authenticator" description="Langkah kedua sebelum ruang operasi terbuka.">
      <MfaChallengeForm next={next} />
    </Login3DShell>
  );
}
