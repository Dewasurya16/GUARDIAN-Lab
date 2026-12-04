import { NextResponse } from "next/server";
import { createChildLogger } from "@/lib/logger";
import { TargetUnreachableError } from "@/lib/tools/target-errors";
import type { RateLimitResult } from "@/lib/tools/web-rate-limiter";

const apiErrorLogger = createChildLogger({ component: "api-error" });

const SSRF_PREFIX = "SSRF Guard:";

/**
 * Raw error text (Supabase/Postgres messages, filesystem paths, provider errors) must
 * never reach the browser. It is logged server-side with the requestId so support can
 * correlate, and the client gets a fixed message.
 */
export function internalErrorResponse(
  requestId: string,
  error: unknown,
  context: { route: string; publicMessage: string },
): NextResponse {
  apiErrorLogger.error(
    {
      requestId,
      route: context.route,
      errorMessage: error instanceof Error ? error.message : String(error),
    },
    "Unhandled API route error",
  );
  return NextResponse.json(
    { error: { code: "INTERNAL_ERROR", message: context.publicMessage, requestId } },
    { status: 500 },
  );
}

/**
 * SSRF Guard and unreachable-target messages are authored by us and are safe to show;
 * anything else is treated as an internal error.
 */
export function scanErrorResponse(
  requestId: string,
  error: unknown,
  context: { route: string; publicMessage: string },
): NextResponse {
  const message = error instanceof Error ? error.message : "";
  if (message.startsWith(SSRF_PREFIX)) {
    return NextResponse.json(
      { error: { code: "SSRF_BLOCKED", message, requestId } },
      { status: 400 },
    );
  }
  if (error instanceof TargetUnreachableError) {
    return NextResponse.json(
      { error: { code: "TARGET_UNREACHABLE", message, requestId } },
      { status: 422 },
    );
  }
  return internalErrorResponse(requestId, error, context);
}

export function rateLimitedResponse(
  requestId: string,
  rate: RateLimitResult,
  message = `Terlalu banyak permintaan. Coba lagi dalam ${rate.retryAfterSeconds} detik.`,
): NextResponse {
  return NextResponse.json(
    { error: { code: "RATE_LIMITED", message, requestId } },
    {
      status: 429,
      headers: {
        "Retry-After": String(rate.retryAfterSeconds),
        "X-RateLimit-Limit": String(rate.limit),
        "X-RateLimit-Remaining": String(rate.remaining),
      },
    },
  );
}
