import { regenerateBackupCodes } from "@/features/auth-mfa/mfa-service";
import { regenerateBackupCodesResponse } from "@/features/auth-mfa/mfa-responses";
import { createSupabaseMfaPort } from "@/features/auth-mfa/supabase-mfa-port";
import { mfaBackupGenerateRateLimiter } from "@/lib/auth/shared-rate-limiter";
import { createBackupCodeDeps } from "../backup-deps";
import { mfaFailure, mfaJson, openMfaRequest } from "../http";

export const runtime = "nodejs";

/** No body: the set is always for the signed-in account. Needs a fresh authenticator code (spec K4). */
export async function POST(request: Request) {
  const context = openMfaRequest(request, "/api/auth/mfa/backup-codes");
  if (context instanceof Response) return context;
  try {
    const port = await createSupabaseMfaPort(context);
    const result = await regenerateBackupCodes(port, createBackupCodeDeps(), {
      now: new Date(),
      rateLimit: (userId) => mfaBackupGenerateRateLimiter.check(userId),
    });
    if (result.ok) context.logger.info("Backup codes regenerated");
    return mfaJson(regenerateBackupCodesResponse(result), context.requestId);
  } catch (error) {
    return mfaFailure(error, context, "generating backup codes");
  }
}
