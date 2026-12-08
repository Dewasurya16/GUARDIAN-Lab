import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCasesRepository } from "@/features/cases/repository";
import { listSimulationScanJobs } from "@/features/soc-workspace/sim-store";
import { accessScope } from "@/lib/auth/access";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createChildLogger } from "@/lib/logger";
import { IncidentSeveritySchema, SecurityModuleSchema } from "@/lib/schemas/security";
import { summarizeScanJob, type ScanSeverity } from "@/features/scan-history/summarize";

export const runtime = "nodejs";

const jobsLogger = createChildLogger({ route: "/api/modules/jobs" });

// Identity OSINT lookups are no longer kept as history (2026-12-08). Rows stored before that stay in the table
// but are left out here, so the history, its CSV and Dian never show them.
const UNLISTED_QUEUE = "guardians-identity";

// Severity is derived from each row's result, so with a severity filter the newest
// SEVERITY_WINDOW rows are summarized first and the limit is applied afterwards.
const SEVERITY_WINDOW = 500;

const JobsQuerySchema = z.object({
  module: SecurityModuleSchema.optional(),
  queue: z.string().regex(/^guardians-[a-z-]{1,40}$/, "Nama antrean tidak valid.").optional(),
  severity: IncidentSeveritySchema.optional(),
  limit: z.coerce.number().int().min(1).max(200, "Maksimal 200 baris per permintaan.").default(20),
});

interface ScanJobRow {
  incident_id?: string | null;
  module: string;
  payload?: unknown;
  result: unknown;
}

async function withSummaries<T extends ScanJobRow>(requestId: string, rows: T[], severity: ScanSeverity | undefined, limit: number) {
  const summarized = rows
    .map((row) => ({ ...row, caseId: row.incident_id ?? null, summary: summarizeScanJob({ module: row.module, payload: row.payload ?? null, result: row.result }) }))
    .filter((row) => !severity || row.summary.severity === severity)
    .slice(0, limit);

  const caseIds = [...new Set(summarized.flatMap((row) => (row.caseId ? [row.caseId] : [])))];
  let codes: Record<string, string> = {};
  if (caseIds.length > 0) {
    try {
      codes = await getCasesRepository().codesByIds(caseIds);
    } catch (error) {
      // History stays usable without case codes.
      jobsLogger.warn({ requestId, errorMessage: error instanceof Error ? error.message : String(error) }, "Failed to load case codes");
    }
  }
  return summarized.map((row) => ({ ...row, caseCode: row.caseId ? codes[row.caseId] ?? null : null }));
}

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
    severity: url.searchParams.get("severity") || undefined,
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
  const { module: moduleFilter, queue: queueFilter, severity, limit } = parsedQuery.data;
  const scope = accessScope(sessionCheck.session, url.searchParams.get("user"));
  const requestedBy = scope.kind === "own" ? scope.userId : undefined;
  const fetchLimit = severity ? SEVERITY_WINDOW : limit;

  if (!isSupabaseConfigured()) {
    if (process.env.NODE_ENV === "production") {
      return NextResponse.json({ requestId, data: [] }, { status: 200 });
    }
    const rows = listSimulationScanJobs({
      module: moduleFilter,
      queue: queueFilter,
      limit: fetchLimit,
      requestedBy,
    }).filter((row) => row.queue_name !== UNLISTED_QUEUE);
    return NextResponse.json({ requestId, data: await withSummaries(requestId, rows, severity, limit) }, { status: 200 });
  }

  try {
    const supabase = await createSupabaseServerClient();
    let query = supabase
      .from("scan_jobs")
      .select(
        "id, incident_id, queue_name, bullmq_job_id, module, status, payload, result, created_at, completed_at",
      )
      .neq("queue_name", UNLISTED_QUEUE)
      .order("created_at", { ascending: false })
      .limit(fetchLimit);

    if (moduleFilter) {
      query = query.eq("module", moduleFilter);
    }
    if (queueFilter) {
      query = query.eq("queue_name", queueFilter);
    }
    if (requestedBy) {
      query = query.eq("requested_by", requestedBy);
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

    return NextResponse.json({ requestId, data: await withSummaries(requestId, data ?? [], severity, limit) }, { status: 200 });
  } catch (error) {
    jobsLogger.error(
      { requestId, errorMessage: error instanceof Error ? error.message : String(error) },
      "Failed to load scan history",
    );
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message: "Riwayat scan gagal dimuat. Coba lagi.", requestId } },
      { status: 500 },
    );
  }
}
