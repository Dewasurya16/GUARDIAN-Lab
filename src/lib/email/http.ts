import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getCurrentAnalystSession, type AnalystSession } from "@/lib/auth/session";
import { rateLimitedResponse } from "@/lib/http/api-responses";
import { isSameOrigin } from "@/lib/http/same-origin";
import type { Logger } from "pino";
import type { SlidingWindowRateLimiter } from "@/lib/tools/web-rate-limiter";
import { EmailNotConfiguredError } from "./client";
import { isEmailConfigured } from "./config";

export function emailErrorJson(requestId: string, status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message, requestId } }, { status });
}

export type EmailGuardResult =
  | { error: NextResponse; requestId: string }
  | { error: null; requestId: string; session: AnalystSession };

/**
 * Shared front door of every "send to my email" route: same origin, a live analyst session,
 * email switched on, a real mailbox, and a per-analyst rate limit. The recipient is always
 * `session.email` (spec E1).
 */
export async function guardEmailRequest(request: Request, limiter: SlidingWindowRateLimiter, busyMessage: string): Promise<EmailGuardResult> {
  const requestId = `req_${crypto.randomUUID()}`;
  const fail = (status: number, code: string, message: string) => ({ error: emailErrorJson(requestId, status, code, message), requestId });

  if (!isSameOrigin(request)) return fail(403, "FORBIDDEN_ORIGIN", "Origin tidak sesuai.");
  const current = await getCurrentAnalystSession();
  if (current.status === "unauthenticated") return fail(401, "UNAUTHENTICATED", "Sesi tidak ditemukan.");
  if (current.status === "inactive") return fail(403, "ACCOUNT_INACTIVE", current.message);
  const { session } = current;

  if (!isEmailConfigured()) return fail(503, "EMAIL_NOT_CONFIGURED", "Email belum dikonfigurasi oleh admin.");
  if (session.isSimulation) {
    return fail(409, "EMAIL_UNAVAILABLE_IN_SIMULATION", "Mode simulasi tidak punya alamat email sungguhan. Masuk dengan akun Supabase untuk memakai fitur ini.");
  }

  const rate = limiter.check(session.userId);
  if (!rate.allowed) return { error: rateLimitedResponse(requestId, rate, `${busyMessage} Coba lagi dalam ${rate.retryAfterSeconds} detik.`), requestId };

  return { error: null, requestId, session };
}

/** Resend's own error text stays in the log; the browser gets a fixed message. */
export function emailSendFailure(requestId: string, error: unknown, logger: Logger, message: string) {
  if (error instanceof EmailNotConfiguredError) return emailErrorJson(requestId, 503, "EMAIL_NOT_CONFIGURED", "Email belum dikonfigurasi oleh admin.");
  logger.warn({ requestId, err: error instanceof Error ? error.message : String(error) }, "Email send failed");
  return emailErrorJson(requestId, 502, "EMAIL_SEND_FAILED", message);
}
