import { z } from "zod";
import { confirmTotpReplacement } from "@/features/auth-mfa/mfa-service";
import { replaceConfirmResponse } from "@/features/auth-mfa/mfa-responses";
import { createSupabaseMfaPort } from "@/features/auth-mfa/supabase-mfa-port";
import { createTotpFailureGuard } from "@/features/auth-mfa/totp-failure-guard";
import { mfaVerifyRateLimiter } from "@/lib/auth/shared-rate-limiter";
import { mfaError, mfaFailure, mfaJson, openMfaRequest, readJson } from "../../http";

export const runtime = "nodejs";

const ConfirmSchema = z.object({
  factorId: z.string().min(1).max(64),
  code: z.string().max(20),
});

export async function POST(request: Request) {
  const context = openMfaRequest(request, "/api/auth/mfa/replace/confirm");
  if (context instanceof Response) return context;

  const json = await readJson(request);
  const parsed = json.ok ? ConfirmSchema.safeParse(json.value) : null;
  if (!parsed?.success) return mfaError(422, "VALIDATION_ERROR", "Kode terdiri dari 6 digit angka.", context.requestId);

  try {
    const port = await createSupabaseMfaPort(context);
    const result = await confirmTotpReplacement(port, {
      factorId: parsed.data.factorId,
      rawCode: parsed.data.code,
      // Shares the sign-in budget: a second route must not double the guesses per user.
      rateLimit: (userId) => mfaVerifyRateLimiter.check(userId),
      failures: createTotpFailureGuard(),
    });
    return mfaJson(replaceConfirmResponse(result), context.requestId);
  } catch (error) {
    return mfaFailure(error, context, "confirming authenticator replacement");
  }
}
