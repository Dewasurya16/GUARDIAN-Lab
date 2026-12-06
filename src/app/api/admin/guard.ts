import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth/access";
import { getCurrentAnalystSession, type AnalystSession } from "@/lib/auth/session";
import { isSameOrigin } from "@/lib/http/same-origin";

const NO_STORE = { "Cache-Control": "no-store" } as const;

export function adminError(requestId: string, status: number, code: string, message: string) {
  return NextResponse.json({ requestId, error: { code, message } }, { status, headers: NO_STORE });
}

export function adminJson(requestId: string, data: unknown, status = 200) {
  return NextResponse.json({ requestId, data }, { status, headers: NO_STORE });
}

type AdminGuard =
  | { requestId: string; error: NextResponse; session?: undefined }
  | { requestId: string; error: null; session: AnalystSession };

/** Every /api/admin route starts here: same origin for writes, a live session, and the admin role. */
export async function guardAdminRequest(request: Request, { write }: { write: boolean }): Promise<AdminGuard> {
  const requestId = `req_${crypto.randomUUID()}`;
  if (write && !isSameOrigin(request)) {
    return { requestId, error: adminError(requestId, 403, "FORBIDDEN_ORIGIN", "Origin tidak sesuai.") };
  }
  const check = await getCurrentAnalystSession();
  if (check.status === "unauthenticated") {
    return { requestId, error: adminError(requestId, 401, "UNAUTHENTICATED", "Sesi tidak ditemukan.") };
  }
  if (check.status === "inactive") {
    return { requestId, error: adminError(requestId, 403, "ACCOUNT_INACTIVE", check.message) };
  }
  if (!isAdmin(check.session)) {
    return { requestId, error: adminError(requestId, 403, "ADMIN_ONLY", "Fitur ini hanya untuk Admin SOC.") };
  }
  return { requestId, error: null, session: check.session };
}
