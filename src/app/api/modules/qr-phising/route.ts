import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { MAX_OFFICIAL_DOMAINS } from "@/features/qr-phishing/lookalike";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { rateLimitedResponse, scanErrorResponse } from "@/lib/http/api-responses";
import { readJsonBody } from "@/lib/http/read-json-body";
import { checkQrLink } from "@/lib/tools/qr-link-check";

export const runtime = "nodejs";

const QrInspectBodySchema = z.object({
  url: z
    .string()
    .trim()
    .max(2048, "Tautan terlalu panjang.")
    .regex(/^https?:\/\/\S+$/i, "Hanya tautan http:// atau https:// yang bisa diperiksa."),
  officialDomains: z.array(z.string().max(253)).max(MAX_OFFICIAL_DOMAINS).default([]),
});

export async function POST(request: Request) {
  const requestId = `req_${crypto.randomUUID()}`;
  const sessionCheck = await getCurrentAnalystSession();

  if (sessionCheck.status === "unauthenticated") {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sesi tidak ditemukan.", requestId } },
      { status: 401 },
    );
  }
  if (sessionCheck.status === "inactive") {
    return NextResponse.json(
      { error: { code: "ACCOUNT_INACTIVE", message: sessionCheck.message, requestId } },
      { status: 403 },
    );
  }

  const body = await readJsonBody(request, requestId);
  if (!body.ok) return body.response;
  const parsed = QrInspectBodySchema.safeParse(body.value);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Tautan tidak valid.",
          requestId,
        },
      },
      { status: 422 },
    );
  }

  const userId = sessionCheck.session.userId;
  try {
    // Shared with the Telegram bot: the same per-user limit, scan history and audit entry.
    const result = await checkQrLink({
      url: parsed.data.url,
      userId,
      role: sessionCheck.session.role,
      officialDomains: parsed.data.officialDomains,
    });
    if (result.status === "limited") return rateLimitedResponse(requestId, result.rate);
    const { jobId, persistedToHistory, report } = result;
    return NextResponse.json({ requestId, data: { jobId, persistedToHistory, report } });
  } catch (error) {
    return scanErrorResponse(requestId, error, {
      route: "/api/modules/qr-phising",
      publicMessage: "Gagal memeriksa tautan QR. Coba lagi beberapa saat lagi.",
    });
  }
}
