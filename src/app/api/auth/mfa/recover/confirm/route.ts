import { z } from "zod";
import { confirmMfaRecovery } from "@/features/auth-mfa/mfa-service";
import { recoveryConfirmResponse } from "@/features/auth-mfa/mfa-responses";
import { createSupabaseMfaPort } from "@/features/auth-mfa/supabase-mfa-port";
import { mfaRecoveryConfirmIpRateLimiter } from "@/lib/auth/shared-rate-limiter";
import { mfaError, mfaFailure, mfaJson, openMfaRequest, readJson } from "../../http";
import { createMfaRecoveryDeps } from "../../recovery-deps";

export const runtime = "nodejs";

const ConfirmSchema = z.object({ code: z.string().max(20) });

export async function POST(request: Request) {
  const context = openMfaRequest(request, "/api/auth/mfa/recover/confirm");
  if (context instanceof Response) return context;

  const limit = await mfaRecoveryConfirmIpRateLimiter.check(context.ipAddress ?? "unknown-client");
  if (!limit.allowed) {
    return mfaError(429, "RATE_LIMITED", "Terlalu banyak percobaan kode. Tunggu beberapa saat lalu coba lagi.", context.requestId, limit.retryAfterSeconds);
  }

  const json = await readJson(request);
  const parsed = json.ok ? ConfirmSchema.safeParse(json.value) : null;
  if (!parsed?.success) return mfaError(422, "VALIDATION_ERROR", "Kode terdiri dari 6 digit angka.", context.requestId);

  try {
    const port = await createSupabaseMfaPort({ ipAddress: context.ipAddress });
    const result = await confirmMfaRecovery(createMfaRecoveryDeps(port), { rawCode: parsed.data.code });
    if (result.outcome === "recovered") context.logger.info("Authenticator removed by email recovery");
    return mfaJson(recoveryConfirmResponse(result), context.requestId);
  } catch (error) {
    return mfaFailure(error, context, "confirming recovery code");
  }
}
