import { z } from "zod";
import { redeemBackupCode } from "@/features/auth-mfa/mfa-service";
import { redeemBackupCodeResponse } from "@/features/auth-mfa/mfa-responses";
import { createSupabaseMfaPort } from "@/features/auth-mfa/supabase-mfa-port";
import { createSupabaseRecoveryStore } from "@/features/auth-mfa/supabase-recovery-store";
import { mfaBackupRedeemRateLimiter } from "@/lib/auth/shared-rate-limiter";
import { createBackupCodeDeps } from "../../backup-deps";
import { mfaError, mfaFailure, mfaJson, openMfaRequest, readJson } from "../../http";

export const runtime = "nodejs";

// Format is checked by the service, before a rate-limit slot is spent.
const RedeemSchema = z.object({ code: z.string().max(20) });

export async function POST(request: Request) {
  const context = openMfaRequest(request, "/api/auth/mfa/backup/redeem");
  if (context instanceof Response) return context;

  const json = await readJson(request);
  const parsed = json.ok ? RedeemSchema.safeParse(json.value) : null;
  if (!parsed?.success) return mfaError(422, "VALIDATION_ERROR", "Kode cadangan terdiri dari 10 huruf dan angka.", context.requestId);

  try {
    const port = await createSupabaseMfaPort(context);
    const result = await redeemBackupCode(
      { port, ...createBackupCodeDeps(), recovery: createSupabaseRecoveryStore() },
      { rawCode: parsed.data.code, rateLimit: (userId) => mfaBackupRedeemRateLimiter.check(userId) },
    );
    if (result.outcome === "recovered") context.logger.info("Authenticator removed with a backup code");
    return mfaJson(redeemBackupCodeResponse(result), context.requestId);
  } catch (error) {
    return mfaFailure(error, context, "redeeming backup code");
  }
}
