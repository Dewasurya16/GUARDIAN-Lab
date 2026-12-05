import { z } from "zod";
import type { AnalystRole } from "@/lib/db/database.types";
import {
  DataClassificationSchema,
  IncidentSeveritySchema,
  SecurityModuleSchema,
  type ApprovalStatus,
  type AuditActorType,
  type DataClassification,
  type IncidentSeverity,
  type IncidentStatus,
  type SecurityModule,
} from "@/lib/schemas/security";

export const CreateIncidentInputSchema = z.object({
  title: z
    .string()
    .trim()
    .min(5, "Judul insiden minimal 5 karakter.")
    .max(240, "Judul insiden maksimal 240 karakter."),
  description: z
    .string()
    .trim()
    .min(5, "Deskripsi insiden minimal 5 karakter.")
    .max(5000, "Deskripsi insiden maksimal 5000 karakter."),
  severity: IncidentSeveritySchema.default("medium"),
  dataClassification: DataClassificationSchema.default("internal_sensitive"),
  sourceModule: SecurityModuleSchema.default("osint_phishing"),
});

export const DecideApprovalInputSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  decisionReason: z
    .string()
    .trim()
    .min(5, "Alasan keputusan wajib diisi minimal 5 karakter.")
    .max(1000, "Alasan keputusan maksimal 1000 karakter."),
});

export const CreateApprovalInputSchema = z.object({
  incidentId: z
    .string()
    .trim()
    .uuid("Format Incident ID (UUID) tidak valid.")
    .optional(),
  actionType: z
    .string()
    .trim()
    .min(3, "Jenis aksi minimal 3 karakter.")
    .max(80)
    .default("os_hardening_remediation"),
  actionSummary: z
    .string()
    .trim()
    .min(10, "Ringkasan aksi remediasi minimal 10 karakter.")
    .max(1000),
  targetResource: z
    .string()
    .trim()
    .min(1, "Target aset wajib diisi.")
    .max(255),
  riskLevel: IncidentSeveritySchema.default("high"),
  payload: z.record(z.string(), z.unknown()).optional(),
});

export type CreateIncidentInput = z.input<typeof CreateIncidentInputSchema>;
export type CreateApprovalInput = z.input<typeof CreateApprovalInputSchema>;
export type DecideApprovalInput = z.infer<typeof DecideApprovalInputSchema>;

export interface VerifiedActor {
  userId: string;
  email: string;
  role: AnalystRole;
}

export interface IncidentRecord {
  id: string;
  code: string;
  title: string;
  description: string;
  severity: IncidentSeverity;
  status: IncidentStatus;
  dataClassification: DataClassification;
  sourceModule: SecurityModule;
  summary: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApprovalRecord {
  id: string;
  incidentId: string;
  incidentCode?: string;
  actionType: string;
  actionSummary: string;
  targetResource: string;
  riskLevel: IncidentSeverity;
  status: ApprovalStatus;
  requestedBy: string | null;
  decidedBy: string | null;
  decisionReason: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  incidentId: string | null;
  actorId: string | null;
  actorType: AuditActorType;
  action: string;
  resourceType: string;
  resourceId: string | null;
  dataClassification: DataClassification;
  modelProvider: string | null;
  modelName: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface OverviewMetrics {
  openIncidents: number;
  criticalIncidents: number;
  pendingApprovals: number;
  totalAuditLogs: number;
  isSimulationMode: boolean;
}

/** Statuses the dashboard counts as "Insiden Terbuka" (not yet contained or closed). One definition for every reader. */
export const OPEN_INCIDENT_STATUSES = ["open", "triaging", "investigating", "awaiting_approval"] as const;

export interface IncidentListFilters {
  status?: IncidentStatus;
  classification?: DataClassification;
  search?: string;
}

export interface AuditLogFilters {
  classification?: DataClassification;
  actorType?: AuditActorType;
  search?: string;
}

export interface CustomAuditInput {
  incidentId?: string | null;
  actorId?: string | null;
  actorType: AuditActorType;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  dataClassification: DataClassification;
  modelProvider?: string | null;
  modelName?: string | null;
  metadata?: Record<string, unknown>;
}

export class ApprovalConflictError extends Error {
  public readonly statusCode = 409;

  constructor(message = "Permintaan persetujuan ini sudah diputuskan sebelumnya.") {
    super(message);
    this.name = "ApprovalConflictError";
  }
}

export class ApprovalNotFoundError extends Error {
  public readonly statusCode = 404;

  constructor(message = "Permintaan persetujuan tidak ditemukan.") {
    super(message);
    this.name = "ApprovalNotFoundError";
  }
}

export class ValidationDomainError extends Error {
  public readonly statusCode = 422;

  constructor(message: string) {
    super(message);
    this.name = "ValidationDomainError";
  }
}

export interface SocWorkspaceRepository {
  readonly isSimulationMode: boolean;
  getOverviewMetrics(): Promise<OverviewMetrics>;
  listIncidents(filters?: IncidentListFilters): Promise<IncidentRecord[]>;
  createIncident(
    input: CreateIncidentInput,
    actor: VerifiedActor,
  ): Promise<IncidentRecord>;
  listApprovals(statusFilter?: ApprovalStatus): Promise<ApprovalRecord[]>;
  createApproval(
    input: CreateApprovalInput,
    actor: VerifiedActor,
  ): Promise<ApprovalRecord>;
  decideApproval(
    approvalId: string,
    input: DecideApprovalInput,
    actor: VerifiedActor,
  ): Promise<ApprovalRecord>;
  listAuditLogs(filters?: AuditLogFilters): Promise<AuditLogRecord[]>;
  appendAuditLog(entry: CustomAuditInput): Promise<AuditLogRecord>;
}
