import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { CommandQuerySchema, loadCommandStats } from "@/features/command-center/load-stats";
import { cachedBriefing, freshBriefing } from "@/lib/ai/command-briefing";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { internalErrorResponse, rateLimitedResponse } from "@/lib/http/api-responses";
import { createChildLogger } from "@/lib/logger";
import { SlidingWindowRateLimiter } from "@/lib/tools/web-rate-limiter";

export const runtime = "nodejs";

// Counts only real model calls (cache misses), so reloading the page never trips it.
const modelCalls = new SlidingWindowRateLimiter(5, 60_000);
const logger = createChildLogger({ route: "/api/dashboard/command/briefing" });

function errorJson(requestId: string, status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message, requestId } }, { status });
}

export async function GET(request: Request) {
  const requestId = `req_${crypto.randomUUID()}`;
  const session = await getCurrentAnalystSession();
  if (session.status === "unauthenticated") return errorJson(requestId, 401, "UNAUTHENTICATED", "Sesi tidak ditemukan.");
  if (session.status === "inactive") return errorJson(requestId, 403, "ACCOUNT_INACTIVE", session.message);

  const params = new URL(request.url).searchParams;
  const query = CommandQuerySchema.safeParse({ days: params.get("days") || undefined });
  if (!query.success) {
    return errorJson(requestId, 422, "VALIDATION_ERROR", query.error.issues[0]?.message ?? "Rentang waktu tidak valid.");
  }
  const days = query.data.days;

  let stats: Awaited<ReturnType<typeof loadCommandStats>>;
  try {
    stats = await loadCommandStats(days, "service");
  } catch (error) {
    return internalErrorResponse(requestId, error, { route: "/api/dashboard/command/briefing", publicMessage: "Data ringkasan gagal dimuat. Coba lagi." });
  }
  if (stats.totals.scans === 0 && stats.totals.activeCases === 0) {
    return errorJson(requestId, 409, "NOTHING_TO_ANALYZE", `Belum ada pemeriksaan atau kasus dalam ${days} hari terakhir untuk dianalisis.`);
  }

  const hit = params.get("refresh") === "1" ? null : cachedBriefing(stats);
  if (!hit) {
    const rate = modelCalls.check(session.session.userId);
    if (!rate.allowed) return rateLimitedResponse(requestId, rate, `Analisis AI baru saja dibuat. Coba lagi dalam ${rate.retryAfterSeconds} detik.`);
  }

  try {
    const result = await (hit ?? freshBriefing(stats));
    return NextResponse.json({ requestId, data: { ...result, cached: Boolean(hit) } }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logger.warn({ requestId, err: error instanceof Error ? error.message : String(error) }, "AI briefing unavailable");
    return errorJson(requestId, 503, "AI_UNAVAILABLE", "Analisis AI sedang tidak tersedia. Ringkasan dari data di atas tetap bisa dipakai.");
  }
}
