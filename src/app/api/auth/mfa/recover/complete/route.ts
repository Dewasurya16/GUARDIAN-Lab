import { completeMfaRecovery } from "@/features/auth-mfa/mfa-service";
import { completeRecoveryResponse } from "@/features/auth-mfa/mfa-responses";
import { createSupabaseMfaPort } from "@/features/auth-mfa/supabase-mfa-port";
import { mfaRecoveryConfirmIpRateLimiter } from "@/lib/auth/shared-rate-limiter";
import { mfaError, mfaFailure, mfaJson, openMfaRequest } from "../../http";
import { createRecoveryPorts } from "../../recovery-deps";

export const runtime = "nodejs";

/** No body: the request is the signed-in account's own, and the database decides whether 24 hours have passed. */
export async function POST(request: Request) {
  const context = openMfaRequest(request, "/api/auth/mfa/recover/complete");
  if (context instanceof Response) return context;

  const limit = await mfaRecoveryConfirmIpRateLimiter.check(context.ipAddress ?? "unknown-client");
  if (!limit.allowed) {
    return mfaError(429, "RATE_LIMITED", "Terlalu banyak percobaan. Tunggu beberapa saat lalu coba lagi.", context.requestId, limit.retryAfterSeconds);
  }

  try {
    const port = await createSupabaseMfaPort(context);
    const result = await completeMfaRecovery(createRecoveryPorts(port));
    if (result.outcome === "recovered") context.logger.info("Authenticator removed by scheduled email recovery");
    return mfaJson(completeRecoveryResponse(result), context.requestId);
  } catch (error) {
    return mfaFailure(error, context, "completing recovery");
  }
}
