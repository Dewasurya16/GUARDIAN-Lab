import crypto from "node:crypto";
import { sanitizeAuditMetadata } from "@/features/soc-workspace/audit-sanitizer";
import { createSimulationRepository } from "@/features/soc-workspace/sim-store";
import {
  ApprovalConflictError,
  ApprovalNotFoundError,
  CreateApprovalInputSchema,
  CreateIncidentInputSchema,
  DecideApprovalInputSchema,
  ValidationDomainError,
  type ApprovalRecord,
  type AuditLogFilters,
  type AuditLogRecord,
  type CreateApprovalInput,
  type CreateIncidentInput,
  type CustomAuditInput,
  type DecideApprovalInput,
  type IncidentListFilters,
  type IncidentRecord,
  type OverviewMetrics,
  type SocWorkspaceRepository,
  type VerifiedActor,
} from "@/features/soc-workspace/types";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import type { Database, Json } from "@/lib/db/database.types";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import type { ApprovalStatus } from "@/lib/schemas/security";

function mapIncidentRow(
  row: Database["public"]["Tables"]["incidents"]["Row"],
): IncidentRecord {
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    description: row.description,
    severity: row.severity,
    status: row.status,
    dataClassification: row.data_classification,
    sourceModule: row.source_module,
    summary: row.summary,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapApprovalRow(
  row: Database["public"]["Tables"]["approvals"]["Row"],
): ApprovalRecord {
  return {
    id: row.id,
    incidentId: row.incident_id,
    actionType: row.action_type,
    actionSummary: row.action_summary,
    targetResource: row.target_resource,
    riskLevel: row.risk_level,
    status: row.status,
    requestedBy: row.requested_by,
    decidedBy: row.decided_by,
    decisionReason: row.decision_reason,
    decidedAt: row.decided_at,
    createdAt: row.created_at,
  };
}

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
      const openStatuses = ["open", "triaging", "investigating", "awaiting_approval"] as const;

      const [openRes, criticalRes, pendingRes, auditRes] = await Promise.all([
        supabase
          .from("incidents")
          .select("id", { count: "exact", head: true })
          .in("status", [...openStatuses]),
        supabase
          .from("incidents")
          .select("id", { count: "exact", head: true })
          .eq("severity", "critical")
          .in("status", [...openStatuses]),
        supabase
          .from("approvals")
          .select("id", { count: "exact", head: true })
          .eq("status", "pending"),
        supabase
          .from("audit_logs")
          .select("id", { count: "exact", head: true }),
      ]);

      return {
        openIncidents: openRes.count ?? 0,
        criticalIncidents: criticalRes.count ?? 0,
        pendingApprovals: pendingRes.count ?? 0,
        totalAuditLogs: auditRes.count ?? 0,
        isSimulationMode: false,
      };
    },

    async listIncidents(filters: IncidentListFilters = {}): Promise<IncidentRecord[]> {
      const supabase = await getClient();
      let query = supabase
        .from("incidents")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);

      if (filters.status) {
        query = query.eq("status", filters.status);
      }
      if (filters.classification) {
        query = query.eq("data_classification", filters.classification);
      }

      const { data, error } = await query;
      if (error) {
        throw new Error(`Gagal memuat daftar insiden: ${error.message}`);
      }

      const mapped = (data ?? []).map(mapIncidentRow);
      if (!filters.search) return mapped;

      const q = filters.search.toLowerCase();
      return mapped.filter((item) =>
        `${item.code} ${item.title} ${item.description}`.toLowerCase().includes(q),
      );
    },

    async createIncident(
      rawInput: CreateIncidentInput,
      actor: VerifiedActor,
    ): Promise<IncidentRecord> {
      const parsed = CreateIncidentInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        throw new ValidationDomainError(
          parsed.error.issues[0]?.message ?? "Data insiden tidak valid.",
        );
      }

      const supabase = await getClient();
      const shortCode = crypto.randomBytes(3).toString("hex").toUpperCase();
      const code = `INC-${new Date().getUTCFullYear()}-${shortCode}`;

      const { data, error } = await supabase
        .from("incidents")
        .insert({
          code,
          title: parsed.data.title,
          description: parsed.data.description,
          severity: parsed.data.severity,
          data_classification: parsed.data.dataClassification,
          source_module: parsed.data.sourceModule,
          created_by: actor.userId,
        })
        .select("*")
        .single();

      if (error || !data) {
        throw new Error(`Gagal menyimpan insiden baru: ${error?.message ?? "no row"}`);
      }

      const admin = createSupabaseAdminClient();
      await admin.from("audit_logs").insert({
        incident_id: data.id,
        actor_id: actor.userId,
        actor_type: "user",
        action: "incident_created",
        resource_type: "incident",
        resource_id: data.id,
        data_classification: data.data_classification,
        metadata: sanitizeAuditMetadata({
          code: data.code,
          severity: data.severity,
          sourceModule: data.source_module,
          actorRole: actor.role,
        }) as Json,
      });

      return mapIncidentRow(data);
    },

    async listApprovals(statusFilter?: ApprovalStatus): Promise<ApprovalRecord[]> {
      const supabase = await getClient();
      let query = supabase
        .from("approvals")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);

      if (statusFilter) {
        query = query.eq("status", statusFilter);
      }

      const { data, error } = await query;
      if (error) {
        throw new Error(`Gagal memuat daftar persetujuan HITL: ${error.message}`);
      }

      return (data ?? []).map(mapApprovalRow);
    },

    async createApproval(
      rawInput: CreateApprovalInput,
      actor: VerifiedActor,
    ): Promise<ApprovalRecord> {
      const parsed = CreateApprovalInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        throw new ValidationDomainError(
          parsed.error.issues[0]?.message ?? "Permintaan persetujuan HITL tidak valid.",
        );
      }

      const supabase = await createSupabaseServerClient();
      let incidentId = parsed.data.incidentId;

      if (!incidentId) {
        try {
          const createdIncident = await this.createIncident(
            {
              title: `Remediasi OS Hardening: ${parsed.data.targetResource}`.slice(0, 240),
              description: parsed.data.actionSummary,
              severity: parsed.data.riskLevel,
              dataClassification: "internal_sensitive",
              sourceModule: "os_hardening",
            },
            actor,
          );
          incidentId = createdIncident.id;
        } catch (incErr) {
          const msg = incErr instanceof Error ? incErr.message : "";
          if (!msg.toLowerCase().includes("invalid input value for enum")) {
            throw incErr;
          }
          const fallbackIncident = await this.createIncident(
            {
              title: `Remediasi OS Hardening: ${parsed.data.targetResource}`.slice(0, 240),
              description: parsed.data.actionSummary,
              severity: parsed.data.riskLevel,
              dataClassification: "internal_sensitive",
              sourceModule: "network_anomaly",
            },
            actor,
          );
          incidentId = fallbackIncident.id;
        }
      }

      const { data, error } = await supabase
        .from("approvals")
        .insert({
          incident_id: incidentId,
          action_type: parsed.data.actionType,
          action_summary: parsed.data.actionSummary,
          target_resource: parsed.data.targetResource,
          risk_level: parsed.data.riskLevel,
          status: "pending",
          requested_by: actor.userId,
          payload: sanitizeAuditMetadata(parsed.data.payload ?? {}) as Json,
        })
        .select("*")
        .single();

      if (error || !data) {
        throw new Error(
          `Gagal membuat permintaan persetujuan HITL: ${error?.message ?? "no row"}`,
        );
      }

      await supabase
        .from("incidents")
        .update({ status: "awaiting_approval" })
        .eq("id", incidentId);

      const admin = createSupabaseAdminClient();
      await admin.from("audit_logs").insert({
        incident_id: incidentId,
        actor_id: actor.userId,
        actor_type: "user",
        action: "hitl_approval_requested",
        resource_type: "approval",
        resource_id: data.id,
        data_classification: "internal_sensitive",
        metadata: sanitizeAuditMetadata({
          actionType: data.action_type,
          targetResource: data.target_resource,
          riskLevel: data.risk_level,
          actorRole: actor.role,
        }) as Json,
      });

      return mapApprovalRow(data);
    },

    async decideApproval(
      approvalId: string,
      rawInput: DecideApprovalInput,
      actor: VerifiedActor,
    ): Promise<ApprovalRecord> {
      const parsed = DecideApprovalInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        throw new ValidationDomainError(
          parsed.error.issues[0]?.message ?? "Alasan keputusan tidak valid.",
        );
      }

      const supabase = await getClient();
      const now = new Date().toISOString();

      // Atomic transition guard: only update if current status is still 'pending'.
      const { data: updatedRow, error: updateError } = await supabase
        .from("approvals")
        .update({
          status: parsed.data.decision,
          decided_by: actor.userId,
          decision_reason: parsed.data.decisionReason,
          decided_at: now,
        })
        .eq("id", approvalId)
        .eq("status", "pending")
        .select("*")
        .maybeSingle();

      if (updateError) {
        throw new Error(`Gagal memperbarui persetujuan: ${updateError.message}`);
      }

      if (!updatedRow) {
        const { data: existing } = await supabase
          .from("approvals")
          .select("id, status")
          .eq("id", approvalId)
          .maybeSingle();

        if (!existing) {
          throw new ApprovalNotFoundError();
        }
        throw new ApprovalConflictError(
          `Permintaan persetujuan sudah berstatus '${existing.status}' dan tidak dapat diubah lagi.`,
        );
      }

      await supabase
        .from("incidents")
        .update({
          status: parsed.data.decision === "approved" ? "contained" : "investigating",
        })
        .eq("id", updatedRow.incident_id);

      const admin = createSupabaseAdminClient();
      await admin.from("audit_logs").insert({
        incident_id: updatedRow.incident_id,
        actor_id: actor.userId,
        actor_type: "user",
        action:
          parsed.data.decision === "approved"
            ? "hitl_approval_approved"
            : "hitl_approval_rejected",
        resource_type: "approval",
        resource_id: updatedRow.id,
        data_classification: "internal_sensitive",
        metadata: sanitizeAuditMetadata({
          actionType: updatedRow.action_type,
          targetResource: updatedRow.target_resource,
          decision: parsed.data.decision,
          decisionReason: parsed.data.decisionReason,
          actorRole: actor.role,
        }) as Json,
      });

      return mapApprovalRow(updatedRow);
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
