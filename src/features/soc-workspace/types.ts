import type { AnalystRole } from "@/lib/db/database.types";
import type { AuditActorType, DataClassification } from "@/lib/schemas/security";

export interface VerifiedActor {
  userId: string;
  email: string;
  role: AnalystRole;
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
  scansLast7Days: number;
  totalAuditLogs: number;
  isSimulationMode: boolean;
}

export const OVERVIEW_SCAN_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export interface AuditLogFilters {
  classification?: DataClassification;
  actorType?: AuditActorType;
  search?: string;
  /** Only entries this user performed. Set for every analyst request (role-access spec R2). */
  actorId?: string;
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

export interface SocWorkspaceRepository {
  readonly isSimulationMode: boolean;
  getOverviewMetrics(): Promise<OverviewMetrics>;
  listAuditLogs(filters?: AuditLogFilters): Promise<AuditLogRecord[]>;
  appendAuditLog(entry: CustomAuditInput): Promise<AuditLogRecord>;
}
