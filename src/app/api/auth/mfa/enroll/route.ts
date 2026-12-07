import { startTotpEnrollment } from "@/features/auth-mfa/mfa-service";
import { enrollResponse } from "@/features/auth-mfa/mfa-responses";
import { createSupabaseMfaPort } from "@/features/auth-mfa/supabase-mfa-port";
import { mfaFailure, mfaJson, openMfaRequest } from "../http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const context = openMfaRequest(request, "/api/auth/mfa/enroll");
  if (context instanceof Response) return context;
  try {
    const port = await createSupabaseMfaPort({ ipAddress: context.ipAddress });
    return mfaJson(enrollResponse(await startTotpEnrollment(port, new Date())), context.requestId);
  } catch (error) {
    return mfaFailure(error, context, "starting TOTP enrolment");
  }
}
