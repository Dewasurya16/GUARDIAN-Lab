import type { BackupCodeDeps } from "@/features/auth-mfa/backup-codes";
import { createSupabaseBackupStore } from "@/features/auth-mfa/supabase-backup-store";
import { getOtpConfig } from "@/features/auth-otp/config";

export function createBackupCodeDeps(): BackupCodeDeps {
  return { store: createSupabaseBackupStore(), pepper: getOtpConfig().pepper };
}

/**
 * For the sign-in and enrolment verify route, which must keep working when OTP_PEPPER or the store is
 * missing: the enrolment then finishes without codes and the owner makes a set from Keamanan Akun later.
 */
export function optionalBackupCodeDeps(onUnavailable: (reason: string) => void): BackupCodeDeps | undefined {
  try {
    return createBackupCodeDeps();
  } catch (error) {
    onUnavailable(error instanceof Error ? error.message : "unknown");
    return undefined;
  }
}
