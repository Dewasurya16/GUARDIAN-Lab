import { requestMfaRecoveryCode } from "@/features/auth-mfa/mfa-service";
import { recoveryRequestResponse } from "@/features/auth-mfa/mfa-responses";
import { createSupabaseMfaPort } from "@/features/auth-mfa/supabase-mfa-port";
import { mfaRecoverySendRateLimiter } from "@/lib/auth/shared-rate-limiter";
import { mfaError, mfaFailure, mfaJson, openMfaRequest } from "../../http";
import { createMfaRecoveryDeps } from "../../recovery-deps";

export const runtime = "nodejs";

/** No body is read: the code always goes to the signed-in account's own address. */
export async function POST(request: Request) {
  const context = openMfaRequest(request, "/api/auth/mfa/recover/send");
  if (context instanceof Response) return context;
  try {
    const port = await createSupabaseMfaPort({ ipAddress: context.ipAddress });
    const user = await port.getUser();
    if (user) {
      const limit = await mfaRecoverySendRateLimiter.check(user.id);
      if (!limit.allowed) {
        return mfaError(429, "RATE_LIMITED", "Kode pemulihan sudah terlalu sering diminta. Coba lagi nanti.", context.requestId, limit.retryAfterSeconds);
      }
    }
    const result = await requestMfaRecoveryCode(createMfaRecoveryDeps(port), { ipAddress: context.ipAddress });
    if (result.status === "send_failed") context.logger.warn("Recovery code email could not be sent");
    return mfaJson(recoveryRequestResponse(result), context.requestId);
  } catch (error) {
    return mfaFailure(error, context, "sending recovery code");
  }
}
