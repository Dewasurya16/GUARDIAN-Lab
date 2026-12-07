import { recoveryStatus } from "@/features/auth-mfa/mfa-service";
import { recoveryStatusResponse } from "@/features/auth-mfa/mfa-responses";
import { createSupabaseMfaPort } from "@/features/auth-mfa/supabase-mfa-port";
import { mfaFailure, mfaJson, openMfaRequest } from "../../http";
import { createRecoveryPorts } from "../../recovery-deps";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const context = openMfaRequest(request, "/api/auth/mfa/recover/status");
  if (context instanceof Response) return context;
  try {
    const port = await createSupabaseMfaPort(context);
    return mfaJson(recoveryStatusResponse(await recoveryStatus(createRecoveryPorts(port))), context.requestId);
  } catch (error) {
    return mfaFailure(error, context, "reading recovery status");
  }
}
