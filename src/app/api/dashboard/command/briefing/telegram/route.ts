import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { plainSummary } from "@/components/command-center/plain-language";
import { loadCommandStats } from "@/features/command-center/load-stats";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { briefingChatText, cachedBriefing, freshBriefing } from "@/lib/ai/command-briefing";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { rateLimitedResponse } from "@/lib/http/api-responses";
import { isSameOrigin } from "@/lib/http/same-origin";
import { createChildLogger } from "@/lib/logger";
import { telegramApi } from "@/lib/telegram/bot";
import { telegramStore } from "@/lib/telegram/store";
import { SlidingWindowRateLimiter } from "@/lib/tools/web-rate-limiter";

export const runtime = "nodejs";

const sends = new SlidingWindowRateLimiter(3, 60_000);
const logger = createChildLogger({ route: "/api/dashboard/command/briefing/telegram" });
const BodySchema = z.object({ days: z.union([z.literal(7), z.literal(14), z.literal(30)]).default(7) });

function errorJson(requestId: string, status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message, requestId } }, { status });
}

/** Sends the summary to the Telegram chat linked to the signed-in analyst, and nowhere else. */
export async function POST(request: Request) {
  const requestId = `req_${crypto.randomUUID()}`;
  if (!isSameOrigin(request)) return errorJson(requestId, 403, "FORBIDDEN_ORIGIN", "Origin tidak sesuai.");
  const session = await getCurrentAnalystSession();
  if (session.status === "unauthenticated") return errorJson(requestId, 401, "UNAUTHENTICATED", "Sesi tidak ditemukan.");
  if (session.status === "inactive") return errorJson(requestId, 403, "ACCOUNT_INACTIVE", session.message);

  const body = BodySchema.safeParse(await request.json().catch(() => ({})));
  if (!body.success) return errorJson(requestId, 422, "VALIDATION_ERROR", "Rentang waktu harus 7, 14, atau 30 hari.");
  const { days } = body.data;
  const userId = session.session.userId;

  const rate = sends.check(userId);
  if (!rate.allowed) return rateLimitedResponse(requestId, rate, `Ringkasan baru saja dikirim. Coba lagi dalam ${rate.retryAfterSeconds} detik.`);

  let chatId: string | null;
  try {
    chatId = await telegramStore.telegramIdFor(userId);
  } catch {
    return errorJson(requestId, 503, "TELEGRAM_STORE_UNAVAILABLE", "Data Telegram sedang tidak bisa dibaca. Coba lagi sebentar.");
  }
  if (!chatId) {
    return errorJson(requestId, 409, "TELEGRAM_NOT_LINKED", "Akun Telegram Anda belum terhubung atau sesinya sudah lewat 24 jam. Hubungkan lagi di halaman Telegram Bot.");
  }

  try {
    const stats = await loadCommandStats(days, "service");
    const summary = plainSummary(stats);
    const hasData = stats.totals.scans > 0 || stats.totals.activeCases > 0;
    const briefing = hasData ? await (cachedBriefing(stats) ?? freshBriefing(stats)).catch(() => null) : null;
    await telegramApi("sendMessage", { chat_id: Number(chatId), text: briefingChatText(summary, days, briefing), protect_content: true });
    try {
      await getSocWorkspaceRepository().appendAuditLog({
        actorId: userId, actorType: "user", action: "summary_sent_telegram", resourceType: "dashboard_summary", resourceId: `rks_${days}d`,
        dataClassification: "internal_sensitive", modelProvider: briefing?.provider ?? null, modelName: briefing?.modelName ?? null,
        metadata: { days, level: summary.level, withAi: Boolean(briefing) },
      });
    } catch { /* audit storage unavailable: the message was still delivered */ }
    return NextResponse.json({ requestId, data: { sent: true, withAi: Boolean(briefing) } });
  } catch (error) {
    logger.warn({ requestId, err: error instanceof Error ? error.message : String(error) }, "Summary to Telegram failed");
    return errorJson(requestId, 502, "TELEGRAM_SEND_FAILED", "Ringkasan gagal dikirim ke Telegram. Pastikan bot sudah dikonfigurasi, lalu coba lagi.");
  }
}
