import crypto from "node:crypto";
import { summarizeScanJob } from "@/features/scan-history/summarize";
import { sanitizeAuditMetadata } from "@/features/soc-workspace/audit-sanitizer";
import {
  mutateSimulationState,
  readSimulationState,
  type SimulationPersistedState,
} from "@/features/soc-workspace/sim-store";
import { CASE_AUDIT, buildCaseTimeline } from "./timeline";
import {
  ACTIVE_CASE_STATUSES,
  CaseConflictError,
  CaseNotFoundError,
  CaseTransitionError,
  canTransition,
  generateCaseCode,
  higherSeverity,
  isTerminalStatus,
  type CaseRecord,
  type CasesRepository,
} from "./types";

const MAX_SIM_CASES = 200;

function appendCaseAudit(
  state: SimulationPersistedState,
  at: string,
  caseId: string,
  action: string,
  actorId: string | null,
  metadata: Record<string, unknown>,
) {
  state.auditLogs.unshift({
    id: crypto.randomUUID(),
    incidentId: caseId,
    actorId,
    actorType: actorId ? "user" : "system",
    action,
    resourceType: "case",
    resourceId: caseId,
    dataClassification: "internal_sensitive",
    modelProvider: null,
    modelName: null,
    metadata: sanitizeAuditMetadata(metadata),
    createdAt: at,
  });
}

function visibleIn(state: SimulationPersistedState, record: CaseRecord, userId: string): boolean {
  if (record.createdBy === userId) return true;
  return (state.scanJobs ?? []).some((job) => job.incident_id === record.id && job.requested_by === userId);
}

export function createSimulationCasesRepository(
  storeFilePath?: string,
  now: () => Date = () => new Date(),
): CasesRepository {
  const read = () => readSimulationState(storeFilePath);
  const mutate = <T>(change: (state: SimulationPersistedState) => T) => mutateSimulationState(change, storeFilePath);
  const isActive = (record: CaseRecord) => ACTIVE_CASE_STATUSES.includes(record.status);

  return {
    async findActiveByIndicator(indicator) {
      return (read().cases ?? []).find((record) => record.indicator === indicator && isActive(record)) ?? null;
    },

    async create(input) {
      return mutate((state) => {
        const cases = state.cases ?? [];
        if (input.indicator && cases.some((record) => record.indicator === input.indicator && isActive(record))) {
          throw new CaseConflictError(input.indicator);
        }
        const at = now().toISOString();
        const record: CaseRecord = {
          id: crypto.randomUUID(),
          code: generateCaseCode(new Date(at)),
          title: input.title,
          indicator: input.indicator,
          severity: input.severity,
          status: "open",
          sourceModule: input.sourceModule,
          createdAt: at,
          updatedAt: at,
          resolvedAt: null,
          createdBy: input.actorId,
        };
        state.cases = [record, ...cases].slice(0, MAX_SIM_CASES);
        appendCaseAudit(state, at, record.id, CASE_AUDIT.created, input.actorId, { code: record.code, indicator: record.indicator, severity: record.severity });
        return record;
      });
    },

    async attachScan(caseId, scanJobId, actorId) {
      mutate((state) => {
        const scan = (state.scanJobs ?? []).find((job) => job.id === scanJobId);
        if (!scan) return;
        scan.incident_id = caseId;
        appendCaseAudit(state, now().toISOString(), caseId, CASE_AUDIT.scanAttached, actorId, { scanJobId });
      });
    },

    async raiseSeverity(caseId, severity) {
      mutate((state) => {
        const record = (state.cases ?? []).find((item) => item.id === caseId);
        if (!record) return;
        const next = higherSeverity(record.severity, severity);
        if (next === record.severity) return;
        record.severity = next;
        record.updatedAt = now().toISOString();
      });
    },

    async list({ status, limit, visibleTo }) {
      const state = read();
      return (state.cases ?? [])
        .filter((record) => !status || record.status === status)
        .filter((record) => !visibleTo || visibleIn(state, record, visibleTo))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit);
    },

    async isVisibleTo(caseId, userId) {
      const state = read();
      const record = (state.cases ?? []).find((item) => item.id === caseId);
      return record ? visibleIn(state, record, userId) : false;
    },

    async get(id) {
      const state = read();
      const record = (state.cases ?? []).find((item) => item.id === id);
      if (!record) return null;
      const audit = state.auditLogs.filter((log) => log.incidentId === id && log.resourceType === "case");
      const scans = (state.scanJobs ?? [])
        .filter((job) => job.incident_id === id)
        .map((job) => ({ ...job, payload: job.payload ?? null }));
      return { case: record, timeline: buildCaseTimeline(audit, scans) };
    },

    async updateStatus(id, next, note, actorId) {
      return mutate((state) => {
        const record = (state.cases ?? []).find((item) => item.id === id);
        if (!record) throw new CaseNotFoundError(id);
        if (!canTransition(record.status, next)) throw new CaseTransitionError(record.status, next);
        const at = now().toISOString();
        const from = record.status;
        record.status = next;
        record.updatedAt = at;
        record.resolvedAt = isTerminalStatus(next) ? at : null;
        appendCaseAudit(state, at, id, CASE_AUDIT.statusChanged, actorId, { from, status: next, note });
        return { ...record };
      });
    },

    async findScan(scanJobId) {
      const scan = (read().scanJobs ?? []).find((job) => job.id === scanJobId);
      if (!scan) return null;
      return {
        id: scan.id,
        caseId: scan.incident_id ?? null,
        requestedBy: scan.requested_by ?? null,
        summary: summarizeScanJob({ module: scan.module, payload: scan.payload ?? null, result: scan.result }),
      };
    },

    async countActive() {
      const active = (read().cases ?? []).filter(isActive);
      return { active: active.length, critical: active.filter((record) => record.severity === "critical").length };
    },

    async codesByIds(ids) {
      const wanted = new Set(ids);
      return Object.fromEntries((read().cases ?? []).filter((record) => wanted.has(record.id)).map((record) => [record.id, record.code]));
    },
  };
}
