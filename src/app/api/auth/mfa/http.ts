import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { MFA_NOT_ENABLED_MESSAGE, MfaNotEnabledError } from "@/features/auth-mfa/mfa-errors";
import type { MfaResponse } from "@/features/auth-mfa/mfa-responses";
import { isSupabaseAdminConfigured, isSupabaseConfigured } from "@/lib/db/connection-mode";
import { readClientContext } from "@/lib/http/client-context";
import { isSameOrigin } from "@/lib/http/same-origin";
import { createChildLogger } from "@/lib/logger";

const NO_STORE = { "Cache-Control": "no-store" } as const;

export interface MfaRequestContext {
  requestId: string;
  ipAddress: string | null;
  device: string;
  logger: ReturnType<typeof createChildLogger>;
}

export function mfaError(status: number, code: string, message: string, requestId: string, retryAfterSeconds?: number) {
  return NextResponse.json(
    { error: { code, message, requestId } },
    { status, headers: { ...NO_STORE, ...(retryAfterSeconds ? { "Retry-After": String(retryAfterSeconds) } : {}) } },
  );
}

/** Same-origin and configuration checks every MFA route shares; a Response means stop here. */
export function openMfaRequest(request: Request, route: string): MfaRequestContext | Response {
  const requestId = `req_${crypto.randomUUID()}`;
  if (!isSameOrigin(request)) return mfaError(403, "FORBIDDEN_ORIGIN", "Permintaan lintas origin tidak diizinkan.", requestId);
  if (!isSupabaseConfigured() || !isSupabaseAdminConfigured()) {
    return mfaError(503, "SUPABASE_NOT_CONFIGURED", "Layanan akun belum dikonfigurasi di server.", requestId);
  }
  return { requestId, ...readClientContext(request), logger: createChildLogger({ route, requestId }) };
}

export async function readJson(request: Request): Promise<{ ok: true; value: unknown } | { ok: false }> {
  try {
    return { ok: true, value: await request.json() };
  } catch {
    return { ok: false };
  }
}

export function mfaJson(response: MfaResponse, requestId: string) {
  const body = "error" in response.body ? { error: { ...response.body.error, requestId } } : { ...response.body, requestId };
  const headers: Record<string, string> = { ...NO_STORE };
  if (response.retryAfterSeconds) headers["Retry-After"] = String(response.retryAfterSeconds);
  return NextResponse.json(body, { status: response.status, headers });
}

export function mfaFailure(error: unknown, context: MfaRequestContext, what: string) {
  if (error instanceof MfaNotEnabledError) {
    context.logger.error("TOTP MFA is disabled in the Supabase project");
    return mfaError(503, "MFA_NOT_ENABLED", MFA_NOT_ENABLED_MESSAGE, context.requestId);
  }
  context.logger.error({ errorMessage: error instanceof Error ? error.message : "Unknown error" }, `Unexpected error: ${what}`);
  return mfaError(500, "INTERNAL_ERROR", "Gagal memproses verifikasi dua langkah. Coba lagi.", context.requestId);
}
