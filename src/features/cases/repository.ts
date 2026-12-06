import { summarizeScanJob, type ScanSeverity } from "@/features/scan-history/summarize";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import type { Database } from "@/lib/db/database.types";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSimulationCasesRepository } from "./sim-repository";
import { CASE_AUDIT, buildCaseTimeline } from "./timeline";
import {
  ACTIVE_CASE_STATUSES,
  CaseConflictError,
  CaseNotFoundError,
  CaseTransitionError,
  canTransition,
  generateCaseCode,
  isTerminalStatus,
  type CaseRecord,
  type CasesRepository,
} from "./types";

type IncidentRow = Database["public"]["Tables"]["incidents"]["Row"];

const CASE_COLUMNS = "id, code, title, indicator, severity, status, source_module, created_at, updated_at, resolved_at, created_by";
const SEVERITY_ORDER: ScanSeverity[] = ["low", "medium", "high", "critical"];
const UNIQUE_VIOLATION = "23505";
const CODE_RETRIES = 3;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toCase(row: Pick<IncidentRow, "id" | "code" | "title" | "indicator" | "severity" | "status" | "source_module" | "created_at" | "updated_at" | "resolved_at" | "created_by">): CaseRecord {
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    indicator: row.indicator,
    severity: row.severity,
    status: row.status,
    sourceModule: row.source_module,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    resolvedAt: row.resolved_at,
    createdBy: row.created_by,
  };
}

// The admin client is required: scan_jobs updates are revoked from analysts by RLS (0001),
// and auto-filing also runs from the worker, which has no user session.
function createSupabaseCasesRepository(): CasesRepository {
  const admin = createSupabaseAdminClient();
  const audit = (caseId: string, action: string, actorId: string | null, metadata: Record<string, unknown>) =>
    getSocWorkspaceRepository().appendAuditLog({
      incidentId: caseId,
      actorId,
      actorType: actorId ? "user" : "system",
      action,
      resourceType: "case",
      resourceId: caseId,
      dataClassification: "internal_sensitive",
      modelProvider: null,
      modelName: null,
      metadata,
    });

  async function fetchCase(id: string): Promise<CaseRecord | null> {
    const { data, error } = await admin.from("incidents").select(CASE_COLUMNS).eq("id", id).maybeSingle();
    if (error) throw new Error(`Gagal membaca kasus: ${error.message}`);
    return data ? toCase(data) : null;
  }

  return {
    async findActiveByIndicator(indicator) {
      const { data, error } = await admin
        .from("incidents")
        .select(CASE_COLUMNS)
        .eq("indicator", indicator)
        .in("status", [...ACTIVE_CASE_STATUSES])
        .maybeSingle();
      if (error) throw new Error(`Gagal mencari kasus aktif: ${error.message}`);
      return data ? toCase(data) : null;
    },

    async create(input) {
      for (let attempt = 1; ; attempt += 1) {
        const { data, error } = await admin
          .from("incidents")
          .insert({
            code: generateCaseCode(),
            title: input.title.slice(0, 200),
            indicator: input.indicator,
            severity: input.severity,
            status: "open",
            source_module: input.sourceModule,
            data_classification: "internal_sensitive",
            created_by: input.actorId,
          })
          .select(CASE_COLUMNS)
          .single();

        if (data) {
          const record = toCase(data);
          await audit(record.id, CASE_AUDIT.created, input.actorId, { code: record.code, indicator: record.indicator, severity: record.severity });
          return record;
        }
        if (error?.code === UNIQUE_VIOLATION && error.message.includes("uq_incidents_active_indicator") && input.indicator) {
          throw new CaseConflictError(input.indicator);
        }
        // A clash on the random case code is retried with a fresh code.
        if (error?.code === UNIQUE_VIOLATION && attempt < CODE_RETRIES) continue;
        throw new Error(`Gagal membuat kasus: ${error?.message ?? "no row returned"}`);
      }
    },

    async attachScan(caseId, scanJobId, actorId) {
      const { error } = await admin.from("scan_jobs").update({ incident_id: caseId }).eq("id", scanJobId);
      if (error) throw new Error(`Gagal melampirkan scan ke kasus: ${error.message}`);
      await audit(caseId, CASE_AUDIT.scanAttached, actorId, { scanJobId });
    },

    async raiseSeverity(caseId, severity) {
      const lower = SEVERITY_ORDER.slice(0, SEVERITY_ORDER.indexOf(severity));
      if (lower.length === 0) return;
      const { error } = await admin.from("incidents").update({ severity }).eq("id", caseId).in("severity", lower);
      if (error) throw new Error(`Gagal menaikkan severity kasus: ${error.message}`);
    },

    async list({ status, limit, visibleTo }) {
      let query = admin.from("incidents").select(CASE_COLUMNS).order("created_at", { ascending: false }).limit(limit);
      if (status) query = query.eq("status", status);
      if (visibleTo) {
        const { data: scans, error: scanError } = await admin
          .from("scan_jobs")
          .select("incident_id")
          .eq("requested_by", visibleTo)
          .not("incident_id", "is", null)
          .limit(1000);
        if (scanError) throw new Error(`Gagal memuat kasus: ${scanError.message}`);
        // Both values are UUIDs (session user id and incident ids from the database), so the filter
        // string cannot carry PostgREST syntax.
        const ids = [...new Set((scans ?? []).map((row) => row.incident_id).filter((id): id is string => UUID.test(id ?? "")))];
        if (!UUID.test(visibleTo)) return [];
        query = query.or(ids.length ? `created_by.eq.${visibleTo},id.in.(${ids.join(",")})` : `created_by.eq.${visibleTo}`);
      }
      const { data, error } = await query;
      if (error) throw new Error(`Gagal memuat kasus: ${error.message}`);
      return (data ?? []).map(toCase);
    },

    async isVisibleTo(caseId, userId) {
      const record = await fetchCase(caseId);
      if (!record) return false;
      if (record.createdBy === userId) return true;
      const { count, error } = await admin
        .from("scan_jobs")
        .select("id", { count: "exact", head: true })
        .eq("incident_id", caseId)
        .eq("requested_by", userId);
      if (error) throw new Error(`Gagal memeriksa akses kasus: ${error.message}`);
      return (count ?? 0) > 0;
    },

    async get(id) {
      const record = await fetchCase(id);
      if (!record) return null;
      const [auditResult, scanResult] = await Promise.all([
        admin.from("audit_logs").select("action, actor_id, metadata, created_at").eq("incident_id", id).eq("resource_type", "case"),
        admin.from("scan_jobs").select("id, module, payload, result, created_at, completed_at").eq("incident_id", id),
      ]);
      if (auditResult.error) throw new Error(`Gagal memuat timeline kasus: ${auditResult.error.message}`);
      if (scanResult.error) throw new Error(`Gagal memuat scan kasus: ${scanResult.error.message}`);
      const audit = (auditResult.data ?? []).map((row) => ({
        action: row.action,
        actorId: row.actor_id,
        metadata: (row.metadata ?? {}) as Record<string, unknown>,
        createdAt: row.created_at,
      }));
      return { case: record, timeline: buildCaseTimeline(audit, scanResult.data ?? []) };
    },

    async updateStatus(id, next, note, actorId) {
      const current = await fetchCase(id);
      if (!current) throw new CaseNotFoundError(id);
      if (!canTransition(current.status, next)) throw new CaseTransitionError(current.status, next);

      const { data, error } = await admin
        .from("incidents")
        .update({ status: next, resolved_at: isTerminalStatus(next) ? new Date().toISOString() : null })
        .eq("id", id)
        .eq("status", current.status)
        .select(CASE_COLUMNS)
        .maybeSingle();
      if (error) throw new Error(`Gagal mengubah status kasus: ${error.message}`);
      if (!data) {
        // Someone changed the status between the read and the update.
        const fresh = await fetchCase(id);
        if (!fresh) throw new CaseNotFoundError(id);
        throw new CaseTransitionError(fresh.status, next);
      }
      await audit(id, CASE_AUDIT.statusChanged, actorId, { from: current.status, status: next, note });
      return toCase(data);
    },

    async findScan(scanJobId) {
      const { data, error } = await admin
        .from("scan_jobs")
        .select("id, incident_id, requested_by, module, payload, result")
        .eq("id", scanJobId)
        .maybeSingle();
      if (error) throw new Error(`Gagal membaca scan: ${error.message}`);
      if (!data) return null;
      return { id: data.id, caseId: data.incident_id, requestedBy: data.requested_by, summary: summarizeScanJob(data) };
    },

    async countActive() {
      const activeQuery = () => admin.from("incidents").select("id", { count: "exact", head: true }).in("status", [...ACTIVE_CASE_STATUSES]);
      const [active, critical] = await Promise.all([activeQuery(), activeQuery().eq("severity", "critical")]);
      if (active.error || critical.error) throw new Error(`Gagal menghitung kasus: ${(active.error ?? critical.error)?.message}`);
      return { active: active.count ?? 0, critical: critical.count ?? 0 };
    },

    async codesByIds(ids) {
      if (ids.length === 0) return {};
      const { data, error } = await admin.from("incidents").select("id, code").in("id", ids);
      if (error) throw new Error(`Gagal membaca kode kasus: ${error.message}`);
      return Object.fromEntries((data ?? []).map((row) => [row.id, row.code]));
    },
  };
}

export function getCasesRepository(): CasesRepository {
  if (isSupabaseConfigured()) return createSupabaseCasesRepository();
  if (process.env.NODE_ENV === "production") {
    throw new Error("Supabase belum dikonfigurasi pada lingkungan production.");
  }
  return createSimulationCasesRepository();
}
