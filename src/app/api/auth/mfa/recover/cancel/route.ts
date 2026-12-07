import { z } from "zod";
import { cancelOwnRecovery, cancelRecoveryByToken } from "@/features/auth-mfa/mfa-service";
import { cancelRecoveryResponse } from "@/features/auth-mfa/mfa-responses";
import { createSupabaseMfaPort } from "@/features/auth-mfa/supabase-mfa-port";
import { mfaRecoveryCancelIpRateLimiter } from "@/lib/auth/shared-rate-limiter";
import { mfaError, mfaFailure, mfaJson, openMfaRequest, readJson } from "../../http";
import { createRecoveryPorts } from "../../recovery-deps";

export const runtime = "nodejs";

// With a token: the emailed link, no session needed. Without: the signed-in person cancels their own request.
const CancelSchema = z.object({ token: z.string().max(64).optional() });

export async function POST(request: Request) {
  const context = openMfaRequest(request, "/api/auth/mfa/recover/cancel");
  if (context instanceof Response) return context;

  const limit = await mfaRecoveryCancelIpRateLimiter.check(context.ipAddress ?? "unknown-client");
  if (!limit.allowed) {
    return mfaError(429, "RATE_LIMITED", "Terlalu banyak percobaan. Tunggu beberapa saat lalu coba lagi.", context.requestId, limit.retryAfterSeconds);
  }

  const json = await readJson(request);
  const parsed = json.ok ? CancelSchema.safeParse(json.value) : null;
  if (!parsed?.success) return mfaError(422, "VALIDATION_ERROR", "Permintaan pembatalan tidak valid.", context.requestId);

  try {
    const deps = createRecoveryPorts(await createSupabaseMfaPort(context));
    const result = parsed.data.token ? await cancelRecoveryByToken(deps, parsed.data.token) : await cancelOwnRecovery(deps);
    if (result === "cancelled") context.logger.info("Scheduled recovery cancelled");
    return mfaJson(cancelRecoveryResponse(result), context.requestId);
  } catch (error) {
    return mfaFailure(error, context, "cancelling recovery");
  }
}
