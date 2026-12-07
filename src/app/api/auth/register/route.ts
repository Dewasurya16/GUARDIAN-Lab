import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  isDuplicateAuthError,
  registerAnalystAccount,
} from "@/lib/auth/register-analyst";
import { emailVerificationPolicy, sendVerificationCodeTo } from "@/features/auth-otp/email-verification";
import { createEmailVerificationDeps } from "@/features/auth-otp/email-verification-adapter";
import { RegisterRequestSchema } from "@/lib/auth/session";
import {
  isSupabaseAdminConfigured,
  isSupabaseConfigured,
} from "@/lib/db/connection-mode";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { isEmailConfigured } from "@/lib/email/config";
import { sendSecurityAlertEmail } from "@/lib/email/security-alert";
import { readClientContext } from "@/lib/http/client-context";
import { extractClientIp } from "@/lib/http/client-ip";
import { isSameOrigin } from "@/lib/http/same-origin";
import { createChildLogger } from "@/lib/logger";
import { authRegisterRateLimiter, emailCodeSendAddressRateLimiter } from "@/lib/auth/shared-rate-limiter";

export const runtime = "nodejs";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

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
    const rateCheck = await authRegisterRateLimiter.check(clientIp ?? "unknown-client");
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

    const verification = emailVerificationPolicy({
      emailConfigured: isEmailConfigured(),
      nodeEnv: process.env.NODE_ENV,
    });
    if (verification === "unavailable") {
      reqLogger.error("Registration refused: email is not configured in production");
      return NextResponse.json(
        {
          error: {
            code: "EMAIL_NOT_CONFIGURED",
            message:
              "Pendaftaran belum dibuka karena layanan email untuk kode verifikasi belum dikonfigurasi. Hubungi Admin SOC.",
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
        verification,
      },
      {
        async createAuthUser(input) {
          const { data, error } = await supabaseAdmin.auth.admin.createUser({
            email: input.email,
            password: input.password,
            email_confirm: input.emailConfirmed,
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
              registration_mode:
                verification === "required" ? "email_code_verification" : "dev_without_email_verification",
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

        async sendVerificationCode(account) {
          return sendVerificationCodeTo(
            createEmailVerificationDeps(),
            { ...account, role: "soc_analyst", emailConfirmed: false },
            clientIp,
          );
        },

        async notifyExistingAccount(email) {
          if (!(await emailCodeSendAddressRateLimiter.check(email)).allowed) return;
          const { data, error } = await supabaseAdmin.from("user_profiles").select("id").eq("email", email).maybeSingle();
          if (error || !data) {
            reqLogger.warn({ profileErrorCode: error?.code }, "Registration attempt on a taken address: owner not found");
            return;
          }
          reqLogger.info({ userId: data.id }, "Registration attempt on a taken address");
          await sendSecurityAlertEmail({ to: email, kind: "registration_attempt", userId: data.id, context: readClientContext(request) });
        },

        newId: () => crypto.randomUUID(),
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

    // No welcome email here: it says the account is active, so verify-email/confirm sends it once the code is
    // entered. Without verification (dev, no email service) there is nothing to send it with.

    return NextResponse.json(
      {
        ok: true,
        mode: "supabase",
        role: outcome.role,
        signedIn: outcome.signedIn,
        nextStep: outcome.nextStep,
        codeSent: outcome.codeSent,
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
