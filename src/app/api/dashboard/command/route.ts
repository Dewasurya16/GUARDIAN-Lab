import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { CommandQuerySchema, loadCommandStats } from "@/features/command-center/load-stats";
import { isAdmin } from "@/lib/auth/access";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { internalErrorResponse } from "@/lib/http/api-responses";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const requestId = `req_${crypto.randomUUID()}`;
  const session = await getCurrentAnalystSession();
  if (session.status === "unauthenticated") {
    return NextResponse.json({ error: { code: "UNAUTHENTICATED", message: "Sesi tidak ditemukan.", requestId } }, { status: 401 });
  }
  if (session.status === "inactive") {
    return NextResponse.json({ error: { code: "ACCOUNT_INACTIVE", message: session.message, requestId } }, { status: 403 });
  }

  const query = CommandQuerySchema.safeParse({ days: new URL(request.url).searchParams.get("days") || undefined });
  if (!query.success) {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: query.error.issues[0]?.message ?? "Rentang waktu tidak valid.", requestId } },
      { status: 422 },
    );
  }

  try {
    const { session: analyst } = session;
    const data = await loadCommandStats(query.data.days, "service", isAdmin(analyst) ? undefined : analyst.userId);
    return NextResponse.json({ requestId, data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return internalErrorResponse(requestId, error, {
      route: "/api/dashboard/command",
      publicMessage: "Data ringkasan gagal dimuat. Coba lagi.",
    });
  }
}
