import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { sanitizeAuditMetadata } from "@/features/soc-workspace/audit-sanitizer";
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

export { ApprovalConflictError, ApprovalNotFoundError, ValidationDomainError };
import type { ApprovalStatus } from "@/lib/schemas/security";

export interface SimScanJobRecord {
  id: string;
  incident_id?: string | null;
  queue_name: string;
  bullmq_job_id: string | null;
  module: string;
  status: string;
  payload?: Record<string, unknown> | null;
  result: Record<string, unknown> | null;
  requested_by?: string | null;
  created_at: string;
  completed_at: string | null;
}

interface SimulationPersistedState {
  version: 1;
  incidents: IncidentRecord[];
  approvals: ApprovalRecord[];
  auditLogs: AuditLogRecord[];
  scanJobs?: SimScanJobRecord[];
}

const DEFAULT_SIM_STORE_PATH = path.resolve(process.cwd(), ".data", "sim-store.json");

function assertNotProduction(): void {
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "Mode simulasi lokal diblokir permanen di lingkungan production. Konfigurasikan Supabase.",
    );
  }
}

function createInitialSeedState(): SimulationPersistedState {
  const now = new Date().toISOString();
  const incidentOneId = "a1000000-0000-4000-8000-000000000001";
  const incidentTwoId = "a1000000-0000-4000-8000-000000000002";
  const incidentThreeId = "a1000000-0000-4000-8000-000000000003";

  return {
    version: 1,
    incidents: [
      {
        id: incidentOneId,
        code: "INC-2026-001",
        title: "[SIMULASI] Domain lookalike menargetkan portal login pegawai",
        description:
          "Email mencurigakan mengarahkan pegawai ke domain mirip instansi dengan SPF dan DMARC gagal.",
        severity: "high",
        status: "awaiting_approval",
        dataClassification: "public_ioc",
        sourceModule: "osint_phishing",
        summary: "Terdeteksi indikasi typosquatting dan ketidaksesuaian Reply-To.",
        createdBy: "00000000-0000-4000-8000-000000000001",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: incidentTwoId,
        code: "INC-2026-002",
        title: "[SIMULASI] Anomali koneksi SSH berulang pada segmen internal 10.20.4.0/24",
        description:
          "Korelasi alert SIEM Wazuh menunjukkan pemindaian port dari workstation internal ke server basis data.",
        severity: "critical",
        status: "investigating",
        dataClassification: "internal_sensitive",
        sourceModule: "network_anomaly",
        summary: "Seluruh payload dikunci ke Ollama lokal karena mengandung IP RFC1918.",
        createdBy: "00000000-0000-4000-8000-000000000001",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: incidentThreeId,
        code: "INC-2026-003",
        title: "[SIMULASI] Audit header keamanan aplikasi publik portal layanan",
        description:
          "Permintaan verifikasi HSTS, CSP, serta pemindaian aktif berizin setelah pembaruan rilis.",
        severity: "medium",
        status: "awaiting_approval",
        dataClassification: "public_ioc",
        sourceModule: "web_security",
        summary: "Menunggu persetujuan analis sebelum active scanner dijalankan.",
        createdBy: "00000000-0000-4000-8000-000000000001",
        createdAt: now,
        updatedAt: now,
      },
    ],
    approvals: [
      {
        id: "b2000000-0000-4000-8000-000000000001",
        incidentId: incidentOneId,
        incidentCode: "INC-2026-001",
        actionType: "block_domain",
        actionSummary:
          "Blokir domain lookalike pada DNS RPZ instansi untuk mencegah akses pegawai.",
        targetResource: "portal-instansi-verify.xyz",
        riskLevel: "high",
        status: "pending",
        requestedBy: "00000000-0000-4000-8000-000000000001",
        decidedBy: null,
        decisionReason: null,
        decidedAt: null,
        createdAt: now,
      },
      {
        id: "b2000000-0000-4000-8000-000000000002",
        incidentId: incidentThreeId,
        incidentCode: "INC-2026-003",
        actionType: "authorized_active_scan",
        actionSummary:
          "Jalankan active web security scanner terisolasi terhadap staging portal layanan.",
        targetResource: "https://staging-layanan.example.org",
        riskLevel: "medium",
        status: "pending",
        requestedBy: "00000000-0000-4000-8000-000000000001",
        decidedBy: null,
        decisionReason: null,
        decidedAt: null,
        createdAt: now,
      },
    ],
    auditLogs: [
      {
        id: "c3000000-0000-4000-8000-000000000001",
        incidentId: incidentTwoId,
        actorId: null,
        actorType: "agent",
        action: "ai_triage_completed",
        resourceType: "incident",
        resourceId: incidentTwoId,
        dataClassification: "internal_sensitive",
        modelProvider: "ollama",
        modelName: "qwen2.5:14b",
        metadata: {
          escalatedFromPublic: false,
          fallbackUsed: false,
          note: "Seed simulasi lokal",
        },
        createdAt: now,
      },
      {
        id: "c3000000-0000-4000-8000-000000000002",
        incidentId: incidentOneId,
        actorId: null,
        actorType: "agent",
        action: "hitl_approval_requested",
        resourceType: "approval",
        resourceId: "b2000000-0000-4000-8000-000000000001",
        dataClassification: "public_ioc",
        modelProvider: "gemini",
        modelName: "gemini-2.0-flash",
        metadata: {
          actionType: "block_domain",
          status: "pending",
        },
        createdAt: now,
      },
    ],
  };
}

function readPersistedState(filePath: string): SimulationPersistedState {
  assertNotProduction();

  if (!fs.existsSync(filePath)) {
    const seeded = createInitialSeedState();
    writePersistedState(filePath, seeded);
    return seeded;
  }

  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as SimulationPersistedState;
    if (
      parsed &&
      parsed.version === 1 &&
      Array.isArray(parsed.incidents) &&
      Array.isArray(parsed.approvals) &&
      Array.isArray(parsed.auditLogs)
    ) {
      return parsed;
    }
  } catch {
    // Fall through to clean re-seed if local dev file was corrupted mid-edit.
  }

  const seeded = createInitialSeedState();
  writePersistedState(filePath, seeded);
  return seeded;
}

function writePersistedState(
  filePath: string,
  state: SimulationPersistedState,
): void {
  assertNotProduction();

  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });

  const serialized = JSON.stringify(state, null, 2);
  const tmpPath = `${filePath}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmpPath, serialized, "utf8");

  try {
    fs.renameSync(tmpPath, filePath);
  } catch {
    // Windows fallback if destination was momentarily locked by antivirus/watcher.
    fs.writeFileSync(filePath, serialized, "utf8");
    if (fs.existsSync(tmpPath)) {
      fs.rmSync(tmpPath, { force: true });
    }
  }
}

export function createSimulationRepository(
  storeFilePath: string = DEFAULT_SIM_STORE_PATH,
): SocWorkspaceRepository {
  assertNotProduction();

  return {
    isSimulationMode: true,

    async getOverviewMetrics(): Promise<OverviewMetrics> {
      const state = readPersistedState(storeFilePath);
      const openStatuses = new Set([
        "open",
        "triaging",
        "investigating",
        "awaiting_approval",
      ]);

      return {
        openIncidents: state.incidents.filter((i) => openStatuses.has(i.status)).length,
        criticalIncidents: state.incidents.filter(
          (i) => i.severity === "critical" && openStatuses.has(i.status),
        ).length,
        pendingApprovals: state.approvals.filter((a) => a.status === "pending").length,
        totalAuditLogs: state.auditLogs.length,
        isSimulationMode: true,
      };
    },

    async listIncidents(filters: IncidentListFilters = {}): Promise<IncidentRecord[]> {
      const state = readPersistedState(storeFilePath);
      return state.incidents
        .filter((item) => {
          if (filters.status && item.status !== filters.status) return false;
          if (
            filters.classification &&
            item.dataClassification !== filters.classification
          ) {
            return false;
          }
          if (filters.search) {
            const q = filters.search.toLowerCase();
            const haystack = `${item.code} ${item.title} ${item.description}`.toLowerCase();
            if (!haystack.includes(q)) return false;
          }
          return true;
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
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

      const state = readPersistedState(storeFilePath);
      const now = new Date().toISOString();
      const nextSeq = String(state.incidents.length + 1).padStart(3, "0");
      const newIncident: IncidentRecord = {
        id: crypto.randomUUID(),
        code: `INC-${new Date().getUTCFullYear()}-${nextSeq}`,
        title: parsed.data.title,
        description: parsed.data.description,
        severity: parsed.data.severity,
        status: "open",
        dataClassification: parsed.data.dataClassification,
        sourceModule: parsed.data.sourceModule,
        summary: null,
        createdBy: actor.userId,
        createdAt: now,
        updatedAt: now,
      };

      const auditEntry: AuditLogRecord = {
        id: crypto.randomUUID(),
        incidentId: newIncident.id,
        actorId: actor.userId,
        actorType: "user",
        action: "incident_created",
        resourceType: "incident",
        resourceId: newIncident.id,
        dataClassification: newIncident.dataClassification,
        modelProvider: null,
        modelName: null,
        metadata: sanitizeAuditMetadata({
          code: newIncident.code,
          severity: newIncident.severity,
          sourceModule: newIncident.sourceModule,
          actorRole: actor.role,
        }),
        createdAt: now,
      };

      state.incidents.unshift(newIncident);
      state.auditLogs.unshift(auditEntry);
      writePersistedState(storeFilePath, state);

      return newIncident;
    },

    async listApprovals(statusFilter?: ApprovalStatus): Promise<ApprovalRecord[]> {
      const state = readPersistedState(storeFilePath);
      const incidentCodes = new Map(state.incidents.map((i) => [i.id, i.code]));

      return state.approvals
        .filter((item) => (!statusFilter ? true : item.status === statusFilter))
        .map((item) => ({
          ...item,
          incidentCode: item.incidentCode ?? incidentCodes.get(item.incidentId),
        }))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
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

      let incidentId = parsed.data.incidentId;
      let incidentCode: string | undefined;

      if (!incidentId) {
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
        incidentCode = createdIncident.code;
      }

      const state = readPersistedState(storeFilePath);
      const now = new Date().toISOString();
      const linkedIncident = state.incidents.find((item) => item.id === incidentId);
      if (linkedIncident) {
        linkedIncident.status = "awaiting_approval";
        linkedIncident.updatedAt = now;
        incidentCode = linkedIncident.code;
      }

      const newApproval: ApprovalRecord = {
        id: crypto.randomUUID(),
        incidentId,
        incidentCode,
        actionType: parsed.data.actionType,
        actionSummary: parsed.data.actionSummary,
        targetResource: parsed.data.targetResource,
        riskLevel: parsed.data.riskLevel,
        status: "pending",
        requestedBy: actor.userId,
        decidedBy: null,
        decisionReason: null,
        decidedAt: null,
        createdAt: now,
      };

      const auditEntry: AuditLogRecord = {
        id: crypto.randomUUID(),
        incidentId,
        actorId: actor.userId,
        actorType: "user",
        action: "hitl_approval_requested",
        resourceType: "approval",
        resourceId: newApproval.id,
        dataClassification: "internal_sensitive",
        modelProvider: null,
        modelName: null,
        metadata: sanitizeAuditMetadata({
          actionType: newApproval.actionType,
          targetResource: newApproval.targetResource,
          riskLevel: newApproval.riskLevel,
          actorRole: actor.role,
        }),
        createdAt: now,
      };

      state.approvals.unshift(newApproval);
      state.auditLogs.unshift(auditEntry);
      writePersistedState(storeFilePath, state);

      return newApproval;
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

      const state = readPersistedState(storeFilePath);
      const targetIndex = state.approvals.findIndex((item) => item.id === approvalId);
      if (targetIndex === -1) {
        throw new ApprovalNotFoundError();
      }

      const existing = state.approvals[targetIndex];
      if (!existing) {
        throw new ApprovalNotFoundError();
      }

      // Atomic idempotency check: reject non-pending transitions with 409 and write zero audit logs.
      if (existing.status !== "pending") {
        throw new ApprovalConflictError(
          `Permintaan persetujuan sudah berstatus '${existing.status}' dan tidak dapat diubah lagi.`,
        );
      }

      const now = new Date().toISOString();
      const updated: ApprovalRecord = {
        ...existing,
        status: parsed.data.decision,
        decidedBy: actor.userId,
        decisionReason: parsed.data.decisionReason,
        decidedAt: now,
      };

      state.approvals[targetIndex] = updated;

      const linkedIncident = state.incidents.find(
        (inc) => inc.id === existing.incidentId,
      );
      if (linkedIncident) {
        linkedIncident.status =
          parsed.data.decision === "approved" ? "contained" : "investigating";
        linkedIncident.updatedAt = now;
      }

      state.auditLogs.unshift({
        id: crypto.randomUUID(),
        incidentId: existing.incidentId,
        actorId: actor.userId,
        actorType: "user",
        action:
          parsed.data.decision === "approved"
            ? "hitl_approval_approved"
            : "hitl_approval_rejected",
        resourceType: "approval",
        resourceId: existing.id,
        dataClassification: linkedIncident?.dataClassification ?? "internal_sensitive",
        modelProvider: null,
        modelName: null,
        metadata: sanitizeAuditMetadata({
          actionType: existing.actionType,
          targetResource: existing.targetResource,
          decision: parsed.data.decision,
          decisionReason: parsed.data.decisionReason,
          actorRole: actor.role,
        }),
        createdAt: now,
      });

      writePersistedState(storeFilePath, state);
      return updated;
    },

    async listAuditLogs(filters: AuditLogFilters = {}): Promise<AuditLogRecord[]> {
      const state = readPersistedState(storeFilePath);
      return state.auditLogs
        .filter((log) => {
          if (
            filters.classification &&
            log.dataClassification !== filters.classification
          ) {
            return false;
          }
          if (filters.actorType && log.actorType !== filters.actorType) {
            return false;
          }
          if (filters.search) {
            const q = filters.search.toLowerCase();
            const haystack = `${log.action} ${log.resourceType} ${log.modelProvider ?? ""} ${log.modelName ?? ""}`.toLowerCase();
            if (!haystack.includes(q)) return false;
          }
          return true;
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async appendAuditLog(entry: CustomAuditInput): Promise<AuditLogRecord> {
      const state = readPersistedState(storeFilePath);
      const record: AuditLogRecord = {
        id: crypto.randomUUID(),
        incidentId: entry.incidentId ?? null,
        actorId: entry.actorId ?? null,
        actorType: entry.actorType,
        action: entry.action,
        resourceType: entry.resourceType,
        resourceId: entry.resourceId ?? null,
        dataClassification: entry.dataClassification,
        modelProvider: entry.modelProvider ?? null,
        modelName: entry.modelName ?? null,
        metadata: sanitizeAuditMetadata(entry.metadata ?? {}),
        createdAt: new Date().toISOString(),
      };

      state.auditLogs.unshift(record);
      writePersistedState(storeFilePath, state);
      return record;
    },
  };
}

export function appendSimulationScanJob(
  entry: Omit<SimScanJobRecord, "id" | "created_at"> & { created_at?: string },
  storeFilePath: string = DEFAULT_SIM_STORE_PATH,
): SimScanJobRecord {
  assertNotProduction();
  const state = readPersistedState(storeFilePath);
  const record: SimScanJobRecord = {
    id: crypto.randomUUID(),
    incident_id: entry.incident_id ?? null,
    queue_name: entry.queue_name,
    bullmq_job_id: entry.bullmq_job_id ?? null,
    module: entry.module,
    status: entry.status,
    payload: entry.payload ?? null,
    result: entry.result ?? null,
    requested_by: entry.requested_by ?? null,
    created_at: entry.created_at ?? new Date().toISOString(),
    completed_at: entry.completed_at ?? null,
  };
  const existing = Array.isArray(state.scanJobs) ? state.scanJobs : [];
  state.scanJobs = [record, ...existing].slice(0, 50);
  writePersistedState(storeFilePath, state);
  return record;
}

export function listSimulationScanJobs(
  filters: { module?: string; incidentId?: string; queue?: string; limit?: number } = {},
  storeFilePath: string = DEFAULT_SIM_STORE_PATH,
): SimScanJobRecord[] {
  assertNotProduction();
  const state = readPersistedState(storeFilePath);
  const jobs = Array.isArray(state.scanJobs) ? state.scanJobs : [];
  return jobs
    .filter((job) => !filters.module || job.module === filters.module)
    .filter((job) => !filters.incidentId || job.incident_id === filters.incidentId)
    .filter((job) => !filters.queue || job.queue_name === filters.queue)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, filters.limit ?? 20);
}
