const LABELS: Record<string, string> = {
  analyst_registered: "Akun analis didaftarkan",
  email_verification_sent: "Kode verifikasi email dikirim",
  email_verified: "Email terverifikasi",
  mfa_enrolled: "Authenticator dipasang",
  mfa_verified: "Masuk dengan kode authenticator",
  mfa_failed: "Kode authenticator salah",
  mfa_recovery_used: "Pemulihan authenticator lewat email",
  mfa_unenrolled: "Authenticator dihapus",
  mfa_backup_code_used: "Masuk dengan kode cadangan",
  mfa_backup_codes_generated: "Kode cadangan dibuat",
  mfa_recovery_scheduled: "Pemulihan authenticator dijadwalkan",
  mfa_recovery_cancelled: "Pemulihan authenticator dibatalkan",
  mfa_failure_alert: "Peringatan: kode authenticator salah berulang",
  mfa_locked: "Verifikasi authenticator dikunci sementara",
  user_password_reset_sent: "Tautan reset kata sandi dikirim",
  user_role_changed: "Peran user diubah",
  user_status_changed: "Status user diubah",
};

const REASONS: Record<string, Record<string, string>> = {
  mfa_unenrolled: {
    admin_reset: "reset oleh admin",
    email_recovery: "pemulihan lewat email",
    device_replaced: "ganti HP",
    backup_code: "kode cadangan",
  },
  mfa_recovery_cancelled: {
    token: "tautan di email",
    user: "oleh pemilik akun",
    totp_verified: "masuk dengan authenticator",
    backup_code: "kode cadangan",
    admin_reset: "reset oleh admin",
  },
};

/** A readable name for account and sign-in events; null for the rest, which keep their raw action code. */
export function auditActionLabel(action: string, metadata: Record<string, unknown>): string | null {
  const label = LABELS[action];
  if (!label) return null;
  const reason = typeof metadata.reason === "string" ? REASONS[action]?.[metadata.reason] : undefined;
  return reason ? `${label} (${reason})` : label;
}
