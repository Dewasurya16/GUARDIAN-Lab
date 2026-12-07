import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { confirmEmailVerification } from "@/features/auth-otp/email-verification";
import { createEmailVerificationDeps } from "@/features/auth-otp/email-verification-adapter";
import { verificationResponse } from "@/features/auth-otp/verification-response";
import { isSupabaseAdminConfigured, isSupabaseConfigured } from "@/lib/db/connection-mode";
import { extractClientIp } from "@/lib/http/client-ip";
import { isSameOrigin } from "@/lib/http/same-origin";
import { createChildLogger } from "@/lib/logger";
import { emailCodeConfirmIpRateLimiter } from "@/lib/auth/shared-rate-limiter";

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store" } as const;

const ConfirmCodeSchema = z.object({
  email: z.string().trim().toLowerCase().email("Format email belum lengkap, contoh: analis@instansi.go.id").max(254),
  // Format is checked by the OTP core so that a malformed code never spends an attempt.
  code: z.string().max(20, "Kode terdiri dari 6 digit angka."),
});

function fail(status: number, code: string, message: string, requestId: string, headers: Record<string, string> = {}) {
  return NextResponse.json({ error: { code, message, requestId } }, { status, headers: { ...NO_STORE, ...headers } });
}

export async function POST(request: Request) {
  const requestId = `req_${crypto.randomUUID()}`;
  const reqLogger = createChildLogger({ route: "/api/auth/verify-email/confirm", requestId });

  try {
    if (!isSameOrigin(request)) return fail(403, "FORBIDDEN_ORIGIN", "Permintaan lintas origin tidak diizinkan.", requestId);

    const ipAddress = extractClientIp(request);
    const ipCheck = await emailCodeConfirmIpRateLimiter.check(ipAddress ?? "unknown-client");
    if (!ipCheck.allowed) {
      return fail(429, "RATE_LIMITED", "Terlalu banyak percobaan kode. Tunggu beberapa saat lalu coba lagi.", requestId, {
        "Retry-After": String(ipCheck.retryAfterSeconds),
      });
    }

    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return fail(422, "VALIDATION_ERROR", "Data harus berupa JSON yang valid.", requestId);
    }
    const parsed = ConfirmCodeSchema.safeParse(raw);
    if (!parsed.success) return fail(422, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Data tidak valid.", requestId);

    if (!isSupabaseConfigured() || !isSupabaseAdminConfigured()) {
      return fail(503, "SUPABASE_NOT_CONFIGURED", "Layanan akun belum dikonfigurasi di server.", requestId);
    }

    const outcome = await confirmEmailVerification(createEmailVerificationDeps(), {
      email: parsed.data.email,
      rawCode: parsed.data.code,
      ipAddress,
    });
    const response = verificationResponse(outcome);
    const body = "error" in response.body ? { error: { ...response.body.error, requestId } } : { ...response.body, requestId };
    return NextResponse.json(body, { status: response.status, headers: NO_STORE });
  } catch (error) {
    reqLogger.error({ errorMessage: error instanceof Error ? error.message : "Unknown error" }, "Unexpected error confirming verification code");
    return fail(500, "INTERNAL_ERROR", "Gagal memeriksa kode verifikasi.", requestId);
  }
}
