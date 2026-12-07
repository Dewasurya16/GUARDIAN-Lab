const LABELS: Record<string, string> = {
  analyst_registered: "Akun analis didaftarkan",
  email_verification_sent: "Kode verifikasi email dikirim",
  email_verified: "Email terverifikasi",
  mfa_enrolled: "Authenticator dipasang",
  mfa_verified: "Masuk dengan kode authenticator",
  mfa_failed: "Kode authenticator salah",
  mfa_recovery_used: "Pemulihan authenticator lewat email",
  mfa_unenrolled: "Authenticator dihapus",
  user_password_reset_sent: "Tautan reset kata sandi dikirim",
  user_role_changed: "Peran user diubah",
  user_status_changed: "Status user diubah",
};

const UNENROLL_REASONS: Record<string, string> = {
  admin_reset: "reset oleh admin",
  email_recovery: "pemulihan lewat email",
  device_replaced: "ganti HP",
};

/** A readable name for account and sign-in events; null for the rest, which keep their raw action code. */
export function auditActionLabel(action: string, metadata: Record<string, unknown>): string | null {
  const label = LABELS[action];
  if (!label) return null;
  const reason = typeof metadata.reason === "string" ? UNENROLL_REASONS[metadata.reason] : undefined;
  return action === "mfa_unenrolled" && reason ? `${label} (${reason})` : label;
}
