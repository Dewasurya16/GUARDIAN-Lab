import { z } from "zod";
import { verifyTotpCode } from "@/features/auth-mfa/mfa-service";
import { verifyTotpResponse } from "@/features/auth-mfa/mfa-responses";
import { createSupabaseMfaPort } from "@/features/auth-mfa/supabase-mfa-port";
import { createSupabaseRecoveryStore } from "@/features/auth-mfa/supabase-recovery-store";
import { createTotpFailureGuard } from "@/features/auth-mfa/totp-failure-guard";
import { mfaVerifyRateLimiter } from "@/lib/auth/shared-rate-limiter";
import { optionalBackupCodeDeps } from "../backup-deps";
import { mfaError, mfaFailure, mfaJson, openMfaRequest, readJson } from "../http";

export const runtime = "nodejs";

const VerifySchema = z.object({
  factorId: z.string().min(1).max(64).optional(),
  // Format is checked by the OTP core, before any rate-limit slot or Supabase call is spent.
  code: z.string().max(20),
});

export async function POST(request: Request) {
  const context = openMfaRequest(request, "/api/auth/mfa/verify");
  if (context instanceof Response) return context;

  const json = await readJson(request);
  const parsed = json.ok ? VerifySchema.safeParse(json.value) : null;
  if (!parsed?.success) return mfaError(422, "VALIDATION_ERROR", "Kode terdiri dari 6 digit angka.", context.requestId);

  try {
    const port = await createSupabaseMfaPort(context);
    const result = await verifyTotpCode(port, {
      factorId: parsed.data.factorId,
      rawCode: parsed.data.code,
      rateLimit: (userId) => mfaVerifyRateLimiter.check(userId),
      failures: createTotpFailureGuard(),
      backupCodes: parsed.data.factorId
        ? optionalBackupCodeDeps((reason) => context.logger.warn({ reason }, "Backup codes unavailable; enrolment continues without them"))
        : undefined,
      recovery: parsed.data.factorId ? undefined : createSupabaseRecoveryStore(),
    });
    return mfaJson(verifyTotpResponse(result), context.requestId);
  } catch (error) {
    return mfaFailure(error, context, "verifying TOTP code");
  }
}
