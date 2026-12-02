import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { SecurityModuleSchema } from "@/lib/schemas/security";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const requestId = `req_${crypto.randomUUID()}`;
  const sessionCheck = await getCurrentAnalystSession();

  if (sessionCheck.status === "unauthenticated") {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sesi tidak ditemukan.", requestId } },
      { status: 401 },
    );
  }
  if (sessionCheck.status === "inactive") {
    return NextResponse.json(
      { error: { code: "ACCOUNT_INACTIVE", message: sessionCheck.message, requestId } },
      { status: 403 },
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json({ requestId, data: [] }, { status: 200 });
  }

  try {
    const url = new URL(request.url);
    const rawModule = url.searchParams.get("module");
    const incidentId = url.searchParams.get("incidentId");

    const supabase = await createSupabaseServerClient();
    let query = supabase
      .from("scan_jobs")
      .select("id, incident_id, queue_name, bullmq_job_id, module, status, result, created_at, completed_at")
      .order("created_at", { ascending: false })
      .limit(20);

    if (rawModule) {
      const parsedModule = SecurityModuleSchema.safeParse(rawModule);
      if (parsedModule.success) {
        query = query.eq("module", parsedModule.data);
      }
    }

    if (incidentId) {
      query = query.eq("incident_id", incidentId);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(error.message);
    }

    return NextResponse.json({ requestId, data: data ?? [] }, { status: 200 });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal memuat riwayat scan_jobs.";
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message, requestId } },
      { status: 500 },
    );
  }
}
