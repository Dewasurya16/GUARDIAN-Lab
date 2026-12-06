import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth/access";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { isSameOrigin } from "@/lib/http/same-origin";
import { createChildLogger } from "@/lib/logger";

export const casesLogger = createChildLogger({ route: "/api/cases" });

export function errorResponse(requestId: string, status: number, code: string, message: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ requestId, error: { code, message, ...extra } }, { status, headers: { "Cache-Control": "no-store" } });
}

/** Resolves the analyst for a cases request, or the error response to send instead. */
export async function guardCasesRequest(request: Request, { write }: { write: boolean }) {
  const requestId = `req_${crypto.randomUUID()}`;
  if (write && !isSameOrigin(request)) {
    return { requestId, error: errorResponse(requestId, 403, "FORBIDDEN_ORIGIN", "Origin tidak sesuai.") } as const;
  }
  const session = await getCurrentAnalystSession();
  if (session.status === "unauthenticated") {
    return { requestId, error: errorResponse(requestId, 401, "UNAUTHENTICATED", "Sesi tidak ditemukan.") } as const;
  }
  if (session.status === "inactive") {
    return { requestId, error: errorResponse(requestId, 403, "ACCOUNT_INACTIVE", session.message) } as const;
  }
  // Admins see every case; analysts only cases they opened or hold a scan in.
  const visibleTo = isAdmin(session.session) ? undefined : session.session.userId;
  return { requestId, userId: session.session.userId, visibleTo, error: null } as const;
}

export function serverError(requestId: string, error: unknown, message: string) {
  casesLogger.error({ requestId, errorMessage: error instanceof Error ? error.message : String(error) }, message);
  return errorResponse(requestId, 500, "INTERNAL_ERROR", "Data kasus gagal diproses. Coba lagi.");
}
