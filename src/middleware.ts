import { NextResponse, type NextRequest } from "next/server";
import {
  SIM_SESSION_COOKIE_NAME,
  resolveMiddlewareAccess,
} from "@/lib/auth/middleware-guard";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";

export function middleware(request: NextRequest) {
  const cookieNames = request.cookies.getAll().map((cookie) => cookie.name);
  const simCookieValue = request.cookies.get(SIM_SESSION_COOKIE_NAME)?.value;

  const decision = resolveMiddlewareAccess({
    pathname: request.nextUrl.pathname,
    cookieNames,
    simCookieValue,
    nodeEnv: process.env.NODE_ENV,
    supabaseConfigured: isSupabaseConfigured(),
  });

  if (!decision.allowed) {
    const loginUrl = new URL(decision.redirectTo, request.url);
    loginUrl.searchParams.set("next", request.nextUrl.pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*"],
};
