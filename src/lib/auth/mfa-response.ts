import { NextResponse } from "next/server";
import { MFA_PAGE_PATH, MFA_REQUIRED_MESSAGE } from "@/lib/auth/mfa";

/** Same error shape as the other API routes: `{ error: { code, message, requestId } }`. */
export function mfaRequiredResponse(requestId: string): NextResponse {
  return NextResponse.json(
    { error: { code: "MFA_REQUIRED", message: MFA_REQUIRED_MESSAGE, mfaPath: MFA_PAGE_PATH, requestId } },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}
