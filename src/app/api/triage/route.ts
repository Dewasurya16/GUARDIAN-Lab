import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { runSecurityTriageWorkflow } from "@/lib/ai/agent-workflow";
import { HybridRouterError } from "@/lib/ai/hybrid-router";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createChildLogger } from "@/lib/logger";
import { TriageRequestSchema } from "@/lib/schemas/security";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const requestId = `req_${crypto.randomUUID()}`;
  const reqLogger = createChildLogger({ route: "/api/triage", requestId });

  try {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        {
          error: {
            code: "UNAUTHENTICATED",
            message: "Sesi analis tidak ditemukan atau sudah berakhir.",
            requestId,
          },
        },
        { status: 401 },
      );
    }

    const { data: profile, error: profileError } = await supabase
      .from("user_profiles")
      .select("role, is_active")
      .eq("id", user.id)
      .single();

    if (profileError || !profile || !profile.is_active) {
      return NextResponse.json(
        {
          error: {
            code: "FORBIDDEN_ROLE",
            message: "Akun tidak memiliki peran analis SOC aktif.",
            requestId,
          },
        },
        { status: 403 },
      );
    }

    const rawBody: unknown = await request.json();
    const parsed = TriageRequestSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Payload triage tidak sesuai skema keamanan.",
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

    const result = await runSecurityTriageWorkflow({
      ...parsed.data,
      actorId: user.id,
    });

    return NextResponse.json(
      {
        requestId,
        data: result,
      },
      { status: 200 },
    );
  } catch (error) {
    if (error instanceof HybridRouterError) {
      reqLogger.error(
        { code: error.code, errorMessage: error.message },
        "Hybrid router could not fulfill triage request",
      );
      return NextResponse.json(
        {
          error: {
            code: error.code,
            message:
              error.code === "LOCAL_MODEL_UNAVAILABLE"
                ? "Model lokal Ollama tidak dapat dihubungi; data sensitif diblokir keluar ke cloud (fail-closed)."
                : "Layanan model AI sedang tidak tersedia.",
            requestId,
          },
        },
        { status: 503 },
      );
    }

    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    reqLogger.error({ errorMessage }, "Unexpected error handling /api/triage");

    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "Terjadi kesalahan internal saat memproses triage.",
          requestId,
        },
      },
      { status: 500 },
    );
  }
}
