import { describe, expect, it } from "vitest";
import { auditActionLabel } from "@/features/soc-workspace/audit-action-label";

describe("auditActionLabel", () => {
  it("names the account security events in plain Indonesian", () => {
    expect(auditActionLabel("mfa_enrolled", {})).toBe("Authenticator dipasang");
    expect(auditActionLabel("mfa_verified", {})).toBe("Masuk dengan kode authenticator");
    expect(auditActionLabel("mfa_failed", {})).toBe("Kode authenticator salah");
    expect(auditActionLabel("mfa_recovery_used", {})).toBe("Pemulihan authenticator lewat email");
    expect(auditActionLabel("email_verification_sent", {})).toBe("Kode verifikasi email dikirim");
    expect(auditActionLabel("email_verified", {})).toBe("Email terverifikasi");
    expect(auditActionLabel("user_password_reset_sent", {})).toBe("Tautan reset kata sandi dikirim");
  });

  it("names the hardening events: backup codes, delayed recovery and the failure lock", () => {
    expect(auditActionLabel("mfa_backup_code_used", {})).toBe("Masuk dengan kode cadangan");
    expect(auditActionLabel("mfa_backup_codes_generated", {})).toBe("Kode cadangan dibuat");
    expect(auditActionLabel("mfa_recovery_scheduled", {})).toBe("Pemulihan authenticator dijadwalkan");
    expect(auditActionLabel("mfa_recovery_cancelled", {})).toBe("Pemulihan authenticator dibatalkan");
    expect(auditActionLabel("mfa_failure_alert", {})).toBe("Peringatan: kode authenticator salah berulang");
    expect(auditActionLabel("mfa_locked", {})).toBe("Verifikasi authenticator dikunci sementara");
    expect(auditActionLabel("mfa_unenrolled", { reason: "backup_code" })).toBe("Authenticator dihapus (kode cadangan)");
  });

  it("says why an authenticator was removed when the entry records it", () => {
    expect(auditActionLabel("mfa_unenrolled", { reason: "admin_reset" })).toBe("Authenticator dihapus (reset oleh admin)");
    expect(auditActionLabel("mfa_unenrolled", { reason: "email_recovery" })).toBe("Authenticator dihapus (pemulihan lewat email)");
    expect(auditActionLabel("mfa_unenrolled", { reason: "device_replaced" })).toBe("Authenticator dihapus (ganti HP)");
    expect(auditActionLabel("mfa_unenrolled", {})).toBe("Authenticator dihapus");
  });

  it("returns null for actions it does not know, so the raw code still shows", () => {
    expect(auditActionLabel("osint_phishing_scan_executed", {})).toBeNull();
    expect(auditActionLabel("mfa_unenrolled", { reason: 42 })).toBe("Authenticator dihapus");
  });

  it("says why a recovery was cancelled, and ignores reasons that belong to another action", () => {
    expect(auditActionLabel("mfa_recovery_cancelled", { reason: "totp_verified" })).toBe("Pemulihan authenticator dibatalkan (masuk dengan authenticator)");
    expect(auditActionLabel("mfa_recovery_cancelled", { reason: "token" })).toBe("Pemulihan authenticator dibatalkan (tautan di email)");
    expect(auditActionLabel("mfa_recovery_cancelled", { reason: "device_replaced" })).toBe("Pemulihan authenticator dibatalkan");
    expect(auditActionLabel("mfa_verified", { reason: "admin_reset" })).toBe("Masuk dengan kode authenticator");
  });
});
