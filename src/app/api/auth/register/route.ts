import crypto from "node:crypto";
import { isIP } from "node:net";
import { NextResponse } from "next/server";
import {
  isDuplicateAuthError,
  registerAnalystAccount,
} from "@/lib/auth/register-analyst";
import { RegisterRequestSchema } from "@/lib/auth/session";
import {
  isSupabaseAdminConfigured,
  isSupabaseConfigured,
} from "@/lib/db/connection-mode";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { isEmailConfigured } from "@/lib/email/config";
import { sendWelcomeEmail } from "@/lib/email/welcome";
import { isSameOrigin } from "@/lib/http/same-origin";
import { createChildLogger } from "@/lib/logger";
import { authRegisterRateLimiter } from "@/lib/tools/web-rate-limiter";

export const runtime = "nodejs";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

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
  const reqLogger = createChildLogger({ route: "/api/auth/register", requestId });

  try {
    if (!isSameOrigin(request)) {
      return NextResponse.json(
        {
          error: {
            code: "FORBIDDEN_ORIGIN",
            message: "Permintaan registrasi lintas origin tidak diizinkan.",
            requestId,
          },
        },
        { status: 403, headers: NO_STORE_HEADERS },
      );
    }

    const clientIp = extractClientIp(request);
    const rateCheck = authRegisterRateLimiter.check(clientIp ?? "unknown-client");
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error: {
            code: "RATE_LIMITED",
            message:
              "Terlalu banyak percobaan pendaftaran dari alamat ini. Tunggu beberapa saat lalu coba kembali.",
            requestId,
          },
        },
        {
          status: 429,
          headers: {
            ...NO_STORE_HEADERS,
            "Retry-After": String(rateCheck.retryAfterSeconds),
          },
        },
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Data registrasi harus berupa JSON yang valid.",
            requestId,
          },
        },
        { status: 422, headers: NO_STORE_HEADERS },
      );
    }

    const parsed = RegisterRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message:
              parsed.error.issues[0]?.message ?? "Data registrasi tidak valid.",
            details: parsed.error.issues.map((issue) => ({
              field: issue.path.join("."),
              issue: issue.message,
            })),
            requestId,
          },
        },
        { status: 422, headers: NO_STORE_HEADERS },
      );
    }

    if (!isSupabaseConfigured()) {
      return NextResponse.json(
        {
          error: {
            code: "SUPABASE_NOT_CONFIGURED",
            message:
              "Kredensial Supabase belum diatur pada .env.local. Lengkapi NEXT_PUBLIC_SUPABASE_URL dan NEXT_PUBLIC_SUPABASE_ANON_KEY terlebih dahulu.",
            requestId,
          },
        },
        { status: 503, headers: NO_STORE_HEADERS },
      );
    }

    if (!isSupabaseAdminConfigured()) {
      return NextResponse.json(
        {
          error: {
            code: "SUPABASE_ADMIN_NOT_CONFIGURED",
            message:
              "SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi pada server (.env.local), sehingga pembuatan akun otomatis tanpa verifikasi email belum aktif.",
            requestId,
          },
        },
        { status: 503, headers: NO_STORE_HEADERS },
      );
    }

    const supabaseAdmin = createSupabaseAdminClient();
    const supabaseServer = await createSupabaseServerClient();

    const outcome = await registerAnalystAccount(
      {
        fullName: parsed.data.fullName,
        department: parsed.data.department,
        email: parsed.data.email,
        password: parsed.data.password,
        ipAddress: clientIp,
      },
      {
        async createAuthUser(input) {
          const { data, error } = await supabaseAdmin.auth.admin.createUser({
            email: input.email,
            password: input.password,
            email_confirm: true,
            user_metadata: {
              full_name: input.fullName,
              department: input.department,
            },
          });

          if (error) {
            reqLogger.warn(
              { authErrorCode: error.code, authStatus: error.status },
              "Supabase admin createUser failed",
            );
            return {
              ok: false,
              kind: isDuplicateAuthError(error)
                ? "duplicate_email"
                : "provider_error",
              reason: error.code,
            };
          }

          if (!data.user?.id) {
            return {
              ok: false,
              kind: "provider_error",
              reason: "missing_user_id",
            };
          }

          return { ok: true, userId: data.user.id };
        },

        async deleteAuthUser(userId) {
          const { error } = await supabaseAdmin.auth.admin.deleteUser(userId);
          if (error) {
            reqLogger.error(
              { userId, authErrorCode: error.code },
              "Compensating rollback deleteUser failed",
            );
          }
        },

        async insertUserProfile(profile) {
          const { error } = await supabaseAdmin.from("user_profiles").insert({
            id: profile.id,
            email: profile.email,
            full_name: profile.fullName,
            department: profile.department,
            role: profile.role,
            is_active: profile.isActive,
          });

          if (error) {
            reqLogger.warn(
              { profileErrorCode: error.code },
              "Supabase user_profiles insert failed",
            );
            return {
              ok: false,
              kind: isDuplicateAuthError(error) ? "duplicate_email" : "db_error",
              reason: error.code,
            };
          }

          return { ok: true };
        },

        async appendAuditLog(entry) {
          const { error } = await supabaseAdmin.from("audit_logs").insert({
            actor_id: entry.actorId,
            actor_type: "user",
            action: "analyst_registered",
            resource_type: "user_profile",
            resource_id: entry.actorId,
            data_classification: "internal_sensitive",
            metadata: {
              department: entry.department,
              registration_mode: "standard_no_email_verification",
            },
            ip_address: entry.ipAddress,
          });

          if (error) {
            reqLogger.warn(
              { auditErrorCode: error.code },
              "Audit log insert after registration failed",
            );
          }
        },

        async signInWithPassword(credentials) {
          const { data, error } = await supabaseServer.auth.signInWithPassword({
            email: credentials.email,
            password: credentials.password,
          });

          if (error || !data.user) {
            reqLogger.warn(
              { authErrorCode: error?.code, authStatus: error?.status },
              "Auto sign-in after registration did not establish session",
            );
            return { ok: false, reason: error?.code ?? "missing_user" };
          }

          return { ok: true };
        },
      },
    );

    if (!outcome.ok) {
      return NextResponse.json(
        {
          error: {
            code: outcome.code,
            message: outcome.message,
            requestId,
          },
        },
        { status: outcome.status, headers: NO_STORE_HEADERS },
      );
    }

    // Not awaited: the account exists either way, and a slow mail service must not delay the sign-up.
    void sendWelcomeEmail({ ...outcome.user, role: outcome.role });

    return NextResponse.json(
      {
        ok: true,
        mode: "supabase",
        role: outcome.role,
        signedIn: outcome.signedIn,
        welcomeEmail: isEmailConfigured(),
        user: outcome.user,
        ...(outcome.message ? { message: outcome.message } : {}),
        requestId,
      },
      { status: 201, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    reqLogger.error({ errorMessage }, "Unexpected error in /api/auth/register");

    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "Gagal memproses permintaan pendaftaran akun.",
          requestId,
        },
      },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
