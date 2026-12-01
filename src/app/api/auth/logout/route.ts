import { NextResponse } from "next/server";
import { SIM_SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";

export const runtime = "nodejs";

export async function POST() {
  if (isSupabaseConfigured()) {
    try {
      const supabase = await createSupabaseServerClient();
      await supabase.auth.signOut();
    } catch {
      // Proceed to clear cookies even if remote signOut encountered a transient error.
    }
  }

  const response = NextResponse.json({ ok: true }, { status: 200 });
  response.cookies.set(SIM_SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });

  return response;
}
