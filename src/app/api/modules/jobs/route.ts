import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { listSimulationScanJobs } from "@/features/soc-workspace/sim-store";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { SecurityModuleSchema } from "@/lib/schemas/security";

export const runtime = "nodejs";

const UuidQuerySchema = z.string().trim().uuid("Parameter incidentId harus berupa UUID valid.");

const JobsQuerySchema = z.object({
  module: SecurityModuleSchema.optional(),
  queue: z.string().regex(/^guardians-[a-z-]{1,40}$/, "Nama antrean tidak valid.").optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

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

  const url = new URL(request.url);
  const parsedQuery = JobsQuerySchema.safeParse({
    module: url.searchParams.get("module") || undefined,
    queue: url.searchParams.get("queue") || undefined,
    limit: url.searchParams.get("limit") || undefined,
  });
  if (!parsedQuery.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message:
            parsedQuery.error.issues[0]?.message ?? "Parameter riwayat scan tidak valid.",
          requestId,
        },
      },
      { status: 422 },
    );
  }
  const { module: moduleFilter, queue: queueFilter, limit } = parsedQuery.data;
  const rawIncidentId = url.searchParams.get("incidentId") ?? undefined;

  if (!isSupabaseConfigured()) {
    if (process.env.NODE_ENV === "production") {
      return NextResponse.json({ requestId, data: [] }, { status: 200 });
    }
    const data = listSimulationScanJobs({
      module: moduleFilter,
      incidentId: rawIncidentId || undefined,
      queue: queueFilter,
      limit,
    });
    return NextResponse.json({ requestId, data }, { status: 200 });
  }

  try {
    const url = new URL(request.url);
    const rawModule = url.searchParams.get("module");
    const rawIncidentId = url.searchParams.get("incidentId");

    let validatedIncidentId: string | null = null;
    if (rawIncidentId && rawIncidentId.trim().length > 0) {
      const parsedUuid = UuidQuerySchema.safeParse(rawIncidentId);
      if (!parsedUuid.success) {
        return NextResponse.json(
          {
            error: {
              code: "VALIDATION_ERROR",
              message: parsedUuid.error.issues[0]?.message ?? "incidentId tidak valid.",
              requestId,
            },
          },
          { status: 422 },
        );
      }
      validatedIncidentId = parsedUuid.data;
    }

    const supabase = await createSupabaseServerClient();
    let query = supabase
      .from("scan_jobs")
      .select(
        "id, incident_id, queue_name, bullmq_job_id, module, status, payload, result, created_at, completed_at",
      )
      .order("created_at", { ascending: false })
      .limit(20);

    if (rawModule) {
      const parsedModule = SecurityModuleSchema.safeParse(rawModule);
      if (parsedModule.success) {
        query = query.eq("module", parsedModule.data);
      }
    }

    if (validatedIncidentId) {
      query = query.eq("incident_id", validatedIncidentId);
    }
    if (queueFilter) {
      query = query.eq("queue_name", queueFilter);
    }

    const { data, error } = await query;
    if (error) {
      // Gracefully handle databases where migration 0002 (os_hardening enum) has not yet run.
      if (error.message.toLowerCase().includes("invalid input value for enum")) {
        return NextResponse.json(
          { requestId, data: [], migrationRequired: true },
          { status: 200 },
        );
      }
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
