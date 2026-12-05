import { NextResponse } from "next/server";
import { getCurrentAnalystSession, type AnalystSession } from "@/lib/auth/session";
import { isSameOrigin } from "@/lib/http/same-origin";

export const errorResponse = (status: number, code: string, message: string, requestId: string, headers?: HeadersInit) =>
  NextResponse.json({ error: { code, message, requestId } }, { status, headers });

/** Session and same-origin checks shared by the Data Breach routes. */
export async function checkAnalyst(request: Request, requestId: string): Promise<{ session: AnalystSession } | { response: NextResponse }> {
  const check = await getCurrentAnalystSession();
  if (check.status === "unauthenticated") return { response: errorResponse(401, "UNAUTHENTICATED", "Sesi tidak ditemukan.", requestId) };
  if (check.status === "inactive") return { response: errorResponse(403, "ACCOUNT_INACTIVE", check.message, requestId) };
  if (!isSameOrigin(request)) return { response: errorResponse(403, "CROSS_ORIGIN", "Permintaan dari situs lain ditolak.", requestId) };
  return { session: check.session };
}
