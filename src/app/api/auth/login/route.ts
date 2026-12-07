import crypto from "node:crypto";
import { isIP } from "node:net";
import { NextResponse } from "next/server";
import {
  getRecaptchaConfigStatus,
  verifyRecaptchaToken,
} from "@/lib/auth/recaptcha";
import {
  INACTIVE_ACCOUNT_MESSAGE,
  LoginRequestSchema,
  SIM_SESSION_COOKIE_NAME,
  createSimulationCookieValue,
} from "@/lib/auth/session";
import { isSimulationModeAllowed, isSupabaseConfigured } from "@/lib/db/connection-mode";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createChildLogger } from "@/lib/logger";
import { classifyLoginError } from "@/lib/auth/login-error";
import { assuranceLevels, mfaGateReason } from "@/lib/auth/assurance";

const NEXT_STEP = { mfa_required: "verify_mfa", mfa_enrollment_required: "enroll_mfa" } as const;

export const runtime = "nodejs";

function extractClientIp(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-for");
  const candidate =
    forwarded?.split(",", 1)[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "";

  if (!candidate) {
    return null;
  }

  return isIP(candidate) ? candidate : null;
}

export async function POST(request: Request) {
  const requestId = `req_${crypto.randomUUID()}`;
  const reqLogger = createChildLogger({ route: "/api/auth/login", requestId });

  try {
    let rawBody: unknown;
    try { rawBody = await request.json(); }
    catch { return NextResponse.json({error:{code:"VALIDATION_ERROR",message:"Data login harus berupa JSON yang valid.",requestId}},{status:422}); }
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

    const recaptchaStatus = getRecaptchaConfigStatus();
    if (recaptchaStatus === "misconfigured") {
      reqLogger.warn("Google reCAPTCHA configuration is incomplete on server");
      return NextResponse.json(
        {
          error: {
            code: "CAPTCHA_MISCONFIGURED",
            message:
              "Konfigurasi Google reCAPTCHA belum lengkap (pastikan Site Key dan Secret Key terisi di .env.local).",
            requestId,
          },
        },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }

    if (recaptchaStatus === "enabled") {
      const captchaResult = await verifyRecaptchaToken({
        token: parsed.data.recaptchaToken,
        remoteIp: extractClientIp(request),
      });

      if (!captchaResult.ok) {
        reqLogger.warn(
          { captchaErrorCode: captchaResult.code },
          "Login rejected by Google reCAPTCHA verification",
        );
        return NextResponse.json(
          {
            error: {
              code: captchaResult.code,
              message: captchaResult.message,
              requestId,
            },
          },
          { status: captchaResult.status, headers: { "Cache-Control": "no-store" } },
        );
      }
    }

    const supabase = await createSupabaseServerClient();
    const { data: authData, error: signInError } =
      await supabase.auth.signInWithPassword({
        email: parsed.data.email,
        password: parsed.data.password,
      });

    if (signInError) {
      const failure=classifyLoginError(signInError);
      reqLogger.warn({authErrorCode:signInError.code,authStatus:signInError.status,authErrorName:signInError.name},"Supabase sign-in failed");
      return NextResponse.json(
        {
          error: {
            code: failure.code,
            message: failure.message,
            requestId,
          },
        },
        { status: failure.status, headers: { "Cache-Control":"no-store" } },
      );
    }

    if (!authData.user) return NextResponse.json({error:{code:"AUTH_SERVICE_UNAVAILABLE",message:"Respons autentikasi belum lengkap. Coba masuk kembali.",requestId}},{status:503,headers:{"Cache-Control":"no-store"}});

    const { data: profile, error: profileError } = await supabase
      .from("user_profiles")
      .select("role, is_active")
      .eq("id", authData.user.id)
      .maybeSingle();

    if (profileError) {
      await supabase.auth.signOut({scope:"local"});
      reqLogger.warn({profileErrorCode:profileError.code},"Analyst profile lookup failed");
      return NextResponse.json({error:{code:"PROFILE_LOOKUP_FAILED",message:"Sesi terverifikasi, tetapi profil analis belum dapat diperiksa. Coba lagi atau hubungi Admin SOC.",requestId}},{status:503,headers:{"Cache-Control":"no-store"}});
    }

    if (!profile || !profile.is_active) {
      await supabase.auth.signOut({scope:"local"});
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

    // Both come straight from the sign-in response, so they are the auth server's current answer.
    const gate = mfaGateReason(assuranceLevels(authData.session?.access_token ?? "", authData.user.factors));
    return NextResponse.json(
      {
        ok: true,
        mode: "supabase",
        role: profile.role,
        nextStep: gate ? NEXT_STEP[gate] : "dashboard",
        requestId,
      },
      { status: 200, headers: { "Cache-Control":"no-store" } },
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
