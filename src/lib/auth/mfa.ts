import type { AnalystSession } from "@/lib/auth/session";

/**
 * Multi-factor authentication (review finding T4). Supabase Auth issues `aal1` after a password and `aal2` after
 * a TOTP code. Admin rights and the identity OSINT / Data Breach modules require `aal2`.
 */
export type MfaLevel = "aal1" | "aal2";

export interface MfaState {
  /** Assurance level of the current session. */
  level: MfaLevel;
  /** Whether the account has a verified TOTP factor. */
  enrolled: boolean;
}

export const MFA_PAGE_PATH = "/dashboard/keamanan";
export const MFA_REQUIRED_MESSAGE =
  "Fitur ini wajib MFA. Daftarkan atau verifikasi MFA di halaman Keamanan Akun, lalu coba lagi.";

/** Anything other than an explicit `aal2` counts as `aal1`: an unreadable level never passes as verified. */
export function resolveMfaState(input: { currentLevel: string | null | undefined; verifiedFactors: number }): MfaState {
  return { level: input.currentLevel === "aal2" ? "aal2" : "aal1", enrolled: input.verifiedFactors > 0 };
}

/** Local simulation sessions (no Supabase, blocked in production) have no second factor to check. */
export function mfaSatisfied(session: Pick<AnalystSession, "isSimulation" | "mfa">): boolean {
  return session.isSimulation || session.mfa.level === "aal2";
}
