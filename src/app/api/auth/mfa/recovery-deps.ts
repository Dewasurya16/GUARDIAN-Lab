import type { MfaPort, MfaRecoveryDeps } from "@/features/auth-mfa/mfa-service";
import { cancelRecoveryUrl } from "@/features/auth-mfa/recovery-schedule";
import { createSupabaseRecoveryStore } from "@/features/auth-mfa/supabase-recovery-store";
import { getOtpConfig } from "@/features/auth-otp/config";
import { createSupabaseOtpStore } from "@/features/auth-otp/supabase-store";
import { getEmailConfig } from "@/lib/email/config";
import { sendOtpCodeEmail } from "@/lib/email/otp-code";
import type { ClientContext } from "@/lib/http/client-context";

export function createMfaRecoveryDeps(port: MfaPort, context: ClientContext): MfaRecoveryDeps {
  const appUrl = getEmailConfig()?.appUrl;
  const request = { ipAddress: context.ipAddress, device: context.device };
  return {
    port,
    otp: { store: createSupabaseOtpStore(), pepper: getOtpConfig().pepper },
    sendCode: (input) => sendOtpCodeEmail({ ...input, purpose: "mfa_recovery", context: request }),
    recovery: createSupabaseRecoveryStore(),
    cancelUrl: (token) => (appUrl ? cancelRecoveryUrl(appUrl, token) : null),
    context: request,
  };
}

/** For the routes that only read or resolve a request: no OTP pepper needed. */
export function createRecoveryPorts(port: MfaPort) {
  return { port, recovery: createSupabaseRecoveryStore() };
}
