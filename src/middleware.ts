import { NextResponse, type NextRequest } from "next/server";
import {
  SIM_SESSION_COOKIE_NAME,
  resolveMiddlewareAccess,
} from "@/lib/auth/middleware-guard";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import { checkRequestBodyHeaders } from "@/lib/http/body-limits";
import { buildContentSecurityPolicy, createNonce } from "@/lib/http/csp";
import { publicOrigin } from "@/lib/http/same-origin";

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Oversized or unmeasurable bodies are refused before a route handler reads them (review finding T6).
  const bodyIssue = checkRequestBodyHeaders({
    method: request.method,
    pathname,
    contentLength: request.headers.get("content-length"),
    transferEncoding: request.headers.get("transfer-encoding"),
  });
  if (bodyIssue) {
    return NextResponse.json(
      { error: { code: bodyIssue.code, message: bodyIssue.message } },
      { status: bodyIssue.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (pathname === "/dashboard" || pathname.startsWith("/dashboard/")) {
    const decision = resolveMiddlewareAccess({
      pathname,
      cookieNames: request.cookies.getAll().map((cookie) => cookie.name),
      simCookieValue: request.cookies.get(SIM_SESSION_COOKIE_NAME)?.value,
      nodeEnv: process.env.NODE_ENV,
      supabaseConfigured: isSupabaseConfigured(),
    });

    if (!decision.allowed) {
      // Built from the public host: behind the proxy request.url carries the internal origin.
      // It must stay absolute; Next.js answers 500 to a relative Location from middleware.
      // APP_URL pins production redirects to the public domain (no Host-header steering). Outside
      // production it is ignored: a local .env often holds the live URL, which would send a dev
      // server's visitors to the live site.
      const canonicalUrl = process.env.NODE_ENV === "production" ? process.env.APP_URL : undefined;
      const loginUrl = new URL(decision.redirectTo, publicOrigin(request, canonicalUrl));
      loginUrl.searchParams.set("next", pathname);
      return NextResponse.redirect(loginUrl);
    }
  }

  const nonce = createNonce();
  const csp = buildContentSecurityPolicy({ nonce, isDev: process.env.NODE_ENV !== "production" });
  // Next.js reads the nonce from the request's CSP header and stamps it on its own inline scripts;
  // the root layout reads x-nonce for the theme and loader boot scripts.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    // Every dashboard path, even one whose last segment has a dot, keeps the auth gate and the CSP.
    "/dashboard/:path*",
    // Every other document and API route; static assets and files with an extension need no policy.
    "/((?!_next/static|_next/image|.*\\.[a-zA-Z0-9]+$).*)",
  ],
};
