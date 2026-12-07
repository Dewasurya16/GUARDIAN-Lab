import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requestEmailVerificationCode } from "@/features/auth-otp/email-verification";
import { createEmailVerificationDeps } from "@/features/auth-otp/email-verification-adapter";
import { OTP_POLICY } from "@/features/auth-otp/otp-code";
import { isSupabaseAdminConfigured, isSupabaseConfigured } from "@/lib/db/connection-mode";
import { extractClientIp } from "@/lib/http/client-ip";
import { isSameOrigin } from "@/lib/http/same-origin";
import { createChildLogger } from "@/lib/logger";
import { emailCodeSendAddressRateLimiter, emailCodeSendIpRateLimiter } from "@/lib/auth/shared-rate-limiter";

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store" } as const;

const SendCodeSchema = z.object({
  email: z.string().trim().toLowerCase().email("Format email belum lengkap, contoh: analis@instansi.go.id").max(254),
});

function fail(status: number, code: string, message: string, requestId: string, headers: Record<string, string> = {}) {
  return NextResponse.json({ error: { code, message, requestId } }, { status, headers: { ...NO_STORE, ...headers } });
}

export async function POST(request: Request) {
  const requestId = `req_${crypto.randomUUID()}`;
  const reqLogger = createChildLogger({ route: "/api/auth/verify-email/send", requestId });

  try {
    if (!isSameOrigin(request)) return fail(403, "FORBIDDEN_ORIGIN", "Permintaan lintas origin tidak diizinkan.", requestId);

    const ipAddress = extractClientIp(request);
    const ipCheck = await emailCodeSendIpRateLimiter.check(ipAddress ?? "unknown-client");
    if (!ipCheck.allowed) {
      return fail(429, "RATE_LIMITED", "Terlalu banyak permintaan kode. Tunggu beberapa saat lalu coba lagi.", requestId, {
        "Retry-After": String(ipCheck.retryAfterSeconds),
      });
    }

    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return fail(422, "VALIDATION_ERROR", "Data harus berupa JSON yang valid.", requestId);
    }
    const parsed = SendCodeSchema.safeParse(raw);
    if (!parsed.success) return fail(422, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Email tidak valid.", requestId);

    const addressCheck = await emailCodeSendAddressRateLimiter.check(parsed.data.email);
    if (!addressCheck.allowed) {
      return fail(429, "RATE_LIMITED", "Kode untuk email ini sudah terlalu sering diminta. Coba lagi nanti.", requestId, {
        "Retry-After": String(addressCheck.retryAfterSeconds),
      });
    }

    if (!isSupabaseConfigured() || !isSupabaseAdminConfigured()) {
      return fail(503, "SUPABASE_NOT_CONFIGURED", "Layanan akun belum dikonfigurasi di server.", requestId);
    }

    const result = await requestEmailVerificationCode(createEmailVerificationDeps(), { email: parsed.data.email, ipAddress });
    if (result === "send_failed") {
      reqLogger.warn("Verification code email could not be sent");
      return fail(503, "EMAIL_SEND_FAILED", "Kode belum bisa dikirim karena layanan email sedang bermasalah. Coba lagi dalam 1 menit.", requestId);
    }

    return NextResponse.json(
      {
        ok: true,
        cooldownSeconds: Math.ceil(OTP_POLICY.resendCooldownMs / 1_000),
        expiresInSeconds: Math.ceil(OTP_POLICY.ttlMs / 1_000),
        requestId,
      },
      { status: 202, headers: NO_STORE },
    );
  } catch (error) {
    reqLogger.error({ errorMessage: error instanceof Error ? error.message : "Unknown error" }, "Unexpected error sending verification code");
    return fail(500, "INTERNAL_ERROR", "Gagal memproses permintaan kode verifikasi.", requestId);
  }
}
