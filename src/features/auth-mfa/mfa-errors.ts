export type MfaErrorKind = "wrong_code" | "not_enabled" | "other";

const NOT_ENABLED = new Set(["mfa_totp_enroll_not_enabled", "mfa_totp_verify_not_enabled"]);

export function classifyMfaError(error: { code?: string | null }): MfaErrorKind {
  if (error.code === "mfa_verification_failed") return "wrong_code";
  if (error.code && NOT_ENABLED.has(error.code)) return "not_enabled";
  return "other";
}

/** TOTP is switched off in the Supabase project; only a dashboard setting fixes it. */
export class MfaNotEnabledError extends Error {
  constructor() {
    super("TOTP MFA is disabled in the Supabase project (Authentication > Multi-Factor)");
    this.name = "MfaNotEnabledError";
  }
}

export const MFA_NOT_ENABLED_MESSAGE =
  "Verifikasi dua langkah belum diaktifkan di Supabase (Authentication, Multi-Factor, TOTP). Hubungi Admin SOC.";
