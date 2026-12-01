import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  INACTIVE_ACCOUNT_MESSAGE,
  LoginRequestSchema,
  SIM_SESSION_COOKIE_NAME,
  createSimulationCookieValue,
} from "@/lib/auth/session";
import { isSimulationModeAllowed, isSupabaseConfigured } from "@/lib/db/connection-mode";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createChildLogger } from "@/lib/logger";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const requestId = `req_${crypto.randomUUID()}`;
  const reqLogger = createChildLogger({ route: "/api/auth/login", requestId });

  try {
    const rawBody: unknown = await request.json();
    const parsed = LoginRequestSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: parsed.error.issues[0]?.message ?? "Data login tidak valid.",
            details: parsed.error.issues.map((issue) => ({
              field: issue.path.join("."),
              issue: issue.message,
            })),
            requestId,
          },
        },
        { status: 422 },
      );
    }

    if (parsed.data.mode === "simulation") {
      if (process.env.NODE_ENV === "production" || !isSimulationModeAllowed()) {
        return NextResponse.json(
          {
            error: {
              code: "SIMULATION_DISABLED",
              message:
                "Mode simulasi lokal tidak diizinkan saat produksi atau ketika Supabase sudah aktif.",
              requestId,
            },
          },
          { status: 403 },
        );
      }

      const cookieValue = createSimulationCookieValue(parsed.data.role);
      const response = NextResponse.json(
        {
          ok: true,
          mode: "simulation",
          role: parsed.data.role,
          requestId,
        },
        { status: 200 },
      );

      response.cookies.set(SIM_SESSION_COOKIE_NAME, cookieValue, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 8,
      });

      return response;
    }

    if (!isSupabaseConfigured()) {
      return NextResponse.json(
        {
          error: {
            code: "SUPABASE_NOT_CONFIGURED",
            message:
              "Kredensial Supabase belum diatur pada .env.local. Gunakan Mode Simulasi Lokal untuk pengujian pengembangan.",
            requestId,
          },
        },
        { status: 503 },
      );
    }

    const supabase = await createSupabaseServerClient();
    const { data: authData, error: signInError } =
      await supabase.auth.signInWithPassword({
        email: parsed.data.email,
        password: parsed.data.password,
      });

    if (signInError || !authData.user) {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_CREDENTIALS",
            message: "Email atau kata sandi tidak cocok. Periksa kembali kredensial Anda.",
            requestId,
          },
        },
        { status: 401 },
      );
    }

    const { data: profile, error: profileError } = await supabase
      .from("user_profiles")
      .select("role, is_active")
      .eq("id", authData.user.id)
      .maybeSingle();

    if (profileError || !profile || !profile.is_active) {
      await supabase.auth.signOut();
      return NextResponse.json(
        {
          error: {
            code: "ACCOUNT_INACTIVE",
            message: INACTIVE_ACCOUNT_MESSAGE,
            requestId,
          },
        },
        { status: 403 },
      );
    }

    return NextResponse.json(
      {
        ok: true,
        mode: "supabase",
        role: profile.role,
        requestId,
      },
      { status: 200 },
    );
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    reqLogger.error({ errorMessage }, "Unexpected error in /api/auth/login");

    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "Gagal memproses permintaan login.",
          requestId,
        },
      },
      { status: 500 },
    );
  }
}
