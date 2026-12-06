import { sanitizeAuditMetadata } from "@/features/soc-workspace/audit-sanitizer";
import { createSimulationRepository } from "@/features/soc-workspace/sim-store";
import {
  OVERVIEW_SCAN_WINDOW_MS,
  type AuditLogFilters,
  type AuditLogRecord,
  type CustomAuditInput,
  type OverviewMetrics,
  type SocWorkspaceRepository,
} from "@/features/soc-workspace/types";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import type { Database, Json } from "@/lib/db/database.types";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";

function mapAuditRow(
  row: Database["public"]["Tables"]["audit_logs"]["Row"],
): AuditLogRecord {
  return {
    id: row.id,
    incidentId: row.incident_id,
    actorId: row.actor_id,
    actorType: row.actor_type,
    action: row.action,
    resourceType: row.resource_type,
    resourceId: row.resource_id,
    dataClassification: row.data_classification,
    modelProvider: row.model_provider,
    modelName: row.model_name,
    metadata:
      row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
        ? (row.metadata as Record<string, unknown>)
        : {},
    createdAt: row.created_at,
  };
}

function createSupabaseLiveRepository(getClient: () => Promise<Awaited<ReturnType<typeof createSupabaseServerClient>>> = createSupabaseServerClient): SocWorkspaceRepository {
  return {
    isSimulationMode: false,

    async getOverviewMetrics(): Promise<OverviewMetrics> {
      const supabase = await getClient();
      const since = new Date(Date.now() - OVERVIEW_SCAN_WINDOW_MS).toISOString();

      const [scansRes, auditRes] = await Promise.all([
        supabase
          .from("scan_jobs")
          .select("id", { count: "exact", head: true })
          .gte("created_at", since),
        supabase
          .from("audit_logs")
          .select("id", { count: "exact", head: true }),
      ]);

      return {
        scansLast7Days: scansRes.count ?? 0,
        totalAuditLogs: auditRes.count ?? 0,
        isSimulationMode: false,
      };
    },

    async listAuditLogs(filters: AuditLogFilters = {}): Promise<AuditLogRecord[]> {
      const supabase = await getClient();
      let query = supabase
        .from("audit_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);

      if (filters.classification) {
        query = query.eq("data_classification", filters.classification);
      }
      if (filters.actorType) {
        query = query.eq("actor_type", filters.actorType);
      }
      if (filters.actorId) {
        query = query.eq("actor_id", filters.actorId);
      }

      const { data, error } = await query;
      if (error) {
        throw new Error(`Gagal memuat log audit: ${error.message}`);
      }

      const mapped = (data ?? []).map(mapAuditRow);
      if (!filters.search) return mapped;

      const q = filters.search.toLowerCase();
      return mapped.filter((log) =>
        `${log.action} ${log.resourceType} ${log.modelProvider ?? ""} ${log.modelName ?? ""}`
          .toLowerCase()
          .includes(q),
      );
    },

    async appendAuditLog(entry: CustomAuditInput): Promise<AuditLogRecord> {
      const admin = createSupabaseAdminClient();
      const { data, error } = await admin
        .from("audit_logs")
        .insert({
          incident_id: entry.incidentId ?? null,
          actor_id: entry.actorId ?? null,
          actor_type: entry.actorType,
          action: entry.action,
          resource_type: entry.resourceType,
          resource_id: entry.resourceId ?? null,
          data_classification: entry.dataClassification,
          model_provider: entry.modelProvider ?? null,
          model_name: entry.modelName ?? null,
          metadata: sanitizeAuditMetadata(entry.metadata ?? {}) as Json,
        })
        .select("*")
        .single();

      if (error || !data) {
        throw new Error(`Gagal mencatat audit_logs: ${error?.message ?? "no row"}`);
      }

      return mapAuditRow(data);
    },
  };
}

/**
 * Repository for server-side callers without a browser session (external MCP tokens, Telegram).
 * Reads with the service client; callers must authorize first (MCP policy checks role and token scope).
 */
export function getServiceSocWorkspaceRepository(): SocWorkspaceRepository {
  if (isSupabaseConfigured()) return createSupabaseLiveRepository(async () => createSupabaseAdminClient() as unknown as Awaited<ReturnType<typeof createSupabaseServerClient>>);
  return getSocWorkspaceRepository();
}

export function getSocWorkspaceRepository(): SocWorkspaceRepository {
  if (isSupabaseConfigured()) {
    return createSupabaseLiveRepository();
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "Supabase belum dikonfigurasi pada lingkungan production. Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, dan SUPABASE_SERVICE_ROLE_KEY.",
    );
  }

  return createSimulationRepository();
}
