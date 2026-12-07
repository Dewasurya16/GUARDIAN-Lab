import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { sanitizeAuditMetadata } from "@/features/soc-workspace/audit-sanitizer";
import {
  OVERVIEW_SCAN_WINDOW_MS,
  type AuditLogFilters,
  type AuditLogRecord,
  type CustomAuditInput,
  type OverviewMetrics,
  type SocWorkspaceRepository,
} from "@/features/soc-workspace/types";
import type { CaseRecord } from "@/features/cases/types";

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

export interface SimulationPersistedState {
  version: 1;
  auditLogs: AuditLogRecord[];
  scanJobs?: SimScanJobRecord[];
  cases?: CaseRecord[];
  // Written by builds that still had incidents and approvals; kept as-is so old local data is not lost.
  incidents?: unknown[];
  approvals?: unknown[];
}

const DEFAULT_SIM_STORE_PATH = path.resolve(process.cwd(), ".data", "sim-store.json");
const MAX_SIM_SCAN_JOBS = 500;

function assertNotProduction(): void {
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "Mode simulasi lokal diblokir permanen di lingkungan production. Konfigurasikan Supabase.",
    );
  }
}

function createInitialSeedState(): SimulationPersistedState {
  return { version: 1, auditLogs: [], scanJobs: [] };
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

export function readSimulationState(storeFilePath: string = DEFAULT_SIM_STORE_PATH): SimulationPersistedState {
  return readPersistedState(storeFilePath);
}

/** Read, change and write the store in one synchronous step. */
export function mutateSimulationState<T>(
  change: (state: SimulationPersistedState) => T,
  storeFilePath: string = DEFAULT_SIM_STORE_PATH,
): T {
  const state = readPersistedState(storeFilePath);
  const result = change(state);
  writePersistedState(storeFilePath, state);
  return result;
}

export function createSimulationRepository(
  storeFilePath: string = DEFAULT_SIM_STORE_PATH,
): SocWorkspaceRepository {
  assertNotProduction();

  return {
    isSimulationMode: true,

    async getOverviewMetrics(): Promise<OverviewMetrics> {
      const state = readPersistedState(storeFilePath);
      const since = new Date(Date.now() - OVERVIEW_SCAN_WINDOW_MS).toISOString();
      return {
        scansLast7Days: (state.scanJobs ?? []).filter((job) => job.created_at >= since).length,
        totalAuditLogs: state.auditLogs.length,
        isSimulationMode: true,
      };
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
          if (filters.actorId && log.actorId !== filters.actorId) {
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
  state.scanJobs = [record, ...existing].slice(0, MAX_SIM_SCAN_JOBS);
  writePersistedState(storeFilePath, state);
  return record;
}

/** Removes one scan job row; returns false when it does not exist. */
export function deleteSimulationScanJob(id: string, storeFilePath: string = DEFAULT_SIM_STORE_PATH): boolean {
  assertNotProduction();
  return mutateSimulationState((state) => {
    const jobs = Array.isArray(state.scanJobs) ? state.scanJobs : [];
    const next = jobs.filter((job) => job.id !== id);
    state.scanJobs = next;
    return next.length !== jobs.length;
  }, storeFilePath);
}

/** Removes every scan job row the predicate matches; returns how many were removed. */
export function deleteSimulationScanJobsWhere(
  matches: (job: SimScanJobRecord) => boolean,
  storeFilePath: string = DEFAULT_SIM_STORE_PATH,
): number {
  assertNotProduction();
  return mutateSimulationState((state) => {
    const jobs = Array.isArray(state.scanJobs) ? state.scanJobs : [];
    const next = jobs.filter((job) => !matches(job));
    state.scanJobs = next;
    return jobs.length - next.length;
  }, storeFilePath);
}

export function listSimulationScanJobs(
  filters: { module?: string; queue?: string; limit?: number; requestedBy?: string } = {},
  storeFilePath: string = DEFAULT_SIM_STORE_PATH,
): SimScanJobRecord[] {
  assertNotProduction();
  const state = readPersistedState(storeFilePath);
  const jobs = Array.isArray(state.scanJobs) ? state.scanJobs : [];
  return jobs
    .filter((job) => !filters.module || job.module === filters.module)
    .filter((job) => !filters.queue || job.queue_name === filters.queue)
    .filter((job) => !filters.requestedBy || job.requested_by === filters.requestedBy)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, filters.limit ?? 20);
}
