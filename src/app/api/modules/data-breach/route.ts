import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { searchDataBreach } from "@/lib/tools/data-breach-search";
import { checkAnalyst, errorResponse } from "./access";

export const runtime = "nodejs";

/**
 * Lunar returns aggregate exposure counts. OsintCat checks domain scope by role and masks findings
 * before returning them. The audit log keeps counts, never accounts. The search itself
 * (limit, sources, audit) is shared with the Telegram bot.
 */

const RequestSchema = z.object({
  domain: z.string().trim().max(253).default(""),
  demo: z.boolean().default(false),
  mode: z.enum(["osintcat", "lunar"]).default("osintcat"),
});

export async function POST(request: Request) {
  const requestId = `req_${crypto.randomUUID()}`;
  const access = await checkAnalyst(request, requestId);
  if ("response" in access) return access.response;
  const { session } = access;

  try {
    let raw: unknown;
    try { raw = await request.json(); } catch { return errorResponse(422, "VALIDATION_ERROR", "Data harus berupa JSON yang valid.", requestId); }
    const parsed = RequestSchema.safeParse(raw);
    if (!parsed.success) return errorResponse(422, "VALIDATION_ERROR", "Input pencarian tidak valid.", requestId);

    const result = await searchDataBreach({ ...parsed.data, userId: session.userId, role: session.role, requestId });
    if (result.status === "invalid_domain") {
      return errorResponse(422, "VALIDATION_ERROR", "Masukkan domain instansi yang valid, misalnya instansi.go.id (bukan akhiran umum seperti go.id).", requestId);
    }
    if (result.status === "limited") {
      return errorResponse(429, "RATE_LIMITED", "Maksimal tiga pencarian per 10 menit. Coba lagi nanti.", requestId,
        { "Retry-After": String(result.retryAfterSeconds) });
    }
    return NextResponse.json({ requestId, data: result.report }, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch {
    return errorResponse(500, "INTERNAL_ERROR", "Gagal mencari kebocoran data. Coba lagi atau hubungi Admin SOC dengan ID permintaan.", requestId);
  }
}
