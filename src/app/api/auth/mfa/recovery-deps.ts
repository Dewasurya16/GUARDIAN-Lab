import type { MfaPort, MfaRecoveryDeps } from "@/features/auth-mfa/mfa-service";
import { getOtpConfig } from "@/features/auth-otp/config";
import { createSupabaseOtpStore } from "@/features/auth-otp/supabase-store";
import { sendOtpCodeEmail } from "@/lib/email/otp-code";
import type { ClientContext } from "@/lib/http/client-context";

export function createMfaRecoveryDeps(port: MfaPort, context: ClientContext): MfaRecoveryDeps {
  return {
    port,
    otp: { store: createSupabaseOtpStore(), pepper: getOtpConfig().pepper },
    sendCode: (input) => sendOtpCodeEmail({ ...input, purpose: "mfa_recovery", context: { ipAddress: context.ipAddress, device: context.device } }),
  };
}
