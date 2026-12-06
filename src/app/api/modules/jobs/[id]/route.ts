import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCasesRepository } from "@/features/cases/repository";
import { deleteScan } from "@/features/scan-history/delete-scan";
import { summarizeScanJob } from "@/features/scan-history/summarize";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { readSimulationState } from "@/features/soc-workspace/sim-store";
import { accessScope, scopeAllows } from "@/lib/auth/access";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { isSameOrigin } from "@/lib/http/same-origin";
import { createChildLogger } from "@/lib/logger";

export const runtime = "nodejs";

const logger = createChildLogger({ route: "/api/modules/jobs/[id]" });
const IdSchema = z.string().uuid();
const NO_STORE = { "Cache-Control": "no-store" } as const;

type RouteContext = { params: Promise<{ id: string }> };

function errorJson(requestId: string, status: number, code: string, message: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ requestId, error: { code, message, ...extra } }, { status, headers: NO_STORE });
}

interface StoredScanDetail {
  id: string;
  incident_id: string | null;
  queue_name: string;
  bullmq_job_id: string | null;
  module: string;
  status: string;
  payload: unknown;
  result: unknown;
  requested_by: string | null;
  created_at: string;
  completed_at: string | null;
}

async function loadScanById(id: string): Promise<StoredScanDetail | null> {
  if (isSupabaseConfigured()) {
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin
      .from("scan_jobs")
      .select("id, incident_id, queue_name, bullmq_job_id, module, status, payload, result, requested_by, created_at, completed_at")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(`Gagal membaca detail scan: ${error.message}`);
    return data ?? null;
  }
  if (process.env.NODE_ENV === "production") return null;
  const row = (readSimulationState().scanJobs ?? []).find((item) => item.id === id);
  if (!row) return null;
  return {
    id: row.id,
    incident_id: row.incident_id ?? null,
    queue_name: row.queue_name,
    bullmq_job_id: row.bullmq_job_id ?? null,
    module: row.module,
    status: row.status,
    payload: row.payload ?? null,
    result: row.result ?? null,
    requested_by: row.requested_by ?? null,
    created_at: row.created_at,
    completed_at: row.completed_at ?? null,
  };
}

/** Reads one scan record with its stored result: an analyst their own, an admin anyone's. */
export async function GET(_request: Request, context: RouteContext) {
  const requestId = `req_${crypto.randomUUID()}`;
  const check = await getCurrentAnalystSession();
  if (check.status === "unauthenticated") return errorJson(requestId, 401, "UNAUTHENTICATED", "Sesi tidak ditemukan.");
  if (check.status === "inactive") return errorJson(requestId, 403, "ACCOUNT_INACTIVE", check.message);

  const id = IdSchema.safeParse((await context.params).id);
  if (!id.success) return errorJson(requestId, 404, "SCAN_NOT_FOUND", "Riwayat scan tidak ditemukan.");

  try {
    const row = await loadScanById(id.data);
    if (!row || !scopeAllows(accessScope(check.session), row.requested_by)) {
      return errorJson(requestId, 404, "SCAN_NOT_FOUND", "Riwayat scan tidak ditemukan.");
    }

    const caseId = row.incident_id ?? null;
    let caseCode: string | null = null;
    if (caseId) {
      try {
        caseCode = (await getCasesRepository().codesByIds([caseId]))[caseId] ?? null;
      } catch (error) {
        logger.warn({ requestId, err: error instanceof Error ? error.message : String(error) }, "Failed to load case code for scan detail");
      }
    }

    const summary = summarizeScanJob({ module: row.module, payload: row.payload, result: row.result });
    const { requested_by: _owner, ...publicRow } = row;
    void _owner;
    return NextResponse.json(
      { requestId, data: { ...publicRow, caseId, caseCode, summary } },
      { headers: NO_STORE },
    );
  } catch (error) {
    logger.error({ requestId, err: error instanceof Error ? error.message : String(error) }, "Failed to load scan detail");
    return errorJson(requestId, 500, "INTERNAL_ERROR", "Detail riwayat scan gagal dimuat. Coba lagi.");
  }
}

/** Deletes one scan from history: an analyst their own, an admin anyone's. */
export async function DELETE(request: Request, context: RouteContext) {
  const requestId = `req_${crypto.randomUUID()}`;
  if (!isSameOrigin(request)) return errorJson(requestId, 403, "FORBIDDEN_ORIGIN", "Origin tidak sesuai.");

  const check = await getCurrentAnalystSession();
  if (check.status === "unauthenticated") return errorJson(requestId, 401, "UNAUTHENTICATED", "Sesi tidak ditemukan.");
  if (check.status === "inactive") return errorJson(requestId, 403, "ACCOUNT_INACTIVE", check.message);

  const id = IdSchema.safeParse((await context.params).id);
  if (!id.success) return errorJson(requestId, 404, "SCAN_NOT_FOUND", "Riwayat scan tidak ditemukan.");

  try {
    // No `?user=` here: the scope is the caller's own, or everything for an admin.
    const result = await deleteScan(id.data, accessScope(check.session));
    if (!result.ok) {
      return errorJson(requestId, result.status, result.code, result.message, "caseId" in result ? { caseId: result.caseId } : {});
    }

    await getSocWorkspaceRepository()
      .appendAuditLog({
        actorId: check.session.userId, actorType: "user", action: "scan_deleted", resourceType: "scan_job", resourceId: result.scan.id,
        dataClassification: "internal_sensitive",
        metadata: { module: result.scan.module, ownScan: result.scan.requestedBy === check.session.userId },
      })
      .catch((error: unknown) => logger.warn({ requestId, err: error instanceof Error ? error.message : String(error) }, "Audit for scan deletion failed"));

    return NextResponse.json({ requestId, data: { deleted: true, id: result.scan.id } }, { headers: NO_STORE });
  } catch (error) {
    logger.error({ requestId, err: error instanceof Error ? error.message : String(error) }, "Failed to delete scan");
    return errorJson(requestId, 500, "INTERNAL_ERROR", "Riwayat scan gagal dihapus. Coba lagi.");
  }
}
