import type { MfaPort, MfaRecoveryDeps } from "@/features/auth-mfa/mfa-service";
import { getOtpConfig } from "@/features/auth-otp/config";
import { createSupabaseOtpStore } from "@/features/auth-otp/supabase-store";
import { sendOtpCodeEmail } from "@/lib/email/otp-code";

export function createMfaRecoveryDeps(port: MfaPort): MfaRecoveryDeps {
  return {
    port,
    otp: { store: createSupabaseOtpStore(), pepper: getOtpConfig().pepper },
    sendCode: (input) => sendOtpCodeEmail({ ...input, purpose: "mfa_recovery" }),
  };
}
