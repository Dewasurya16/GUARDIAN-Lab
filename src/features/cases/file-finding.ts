import type { ScanSummary } from "@/features/scan-history/summarize";
import { getCasesRepository } from "./repository";
import { CaseConflictError, toCaseSourceModule, type CaseRecord, type CasesRepository } from "./types";

export interface FileFindingInput {
  scanJobId: string;
  summary: ScanSummary;
  actorId: string | null;
  manual: boolean;
}

export function shouldAutoFile(summary: ScanSummary): boolean {
  return Boolean(summary.indicator) && (summary.severity === "high" || summary.severity === "critical");
}

async function attach(repo: CasesRepository, existing: CaseRecord, input: FileFindingInput) {
  await repo.attachScan(existing.id, input.scanJobId, input.actorId);
  await repo.raiseSeverity(existing.id, input.summary.severity);
  return { caseId: existing.id, created: false };
}

/**
 * Files a scan into the active case for its indicator, or opens a new one (spec R4, R5, R6).
 * Automatic filing only takes high or critical findings with an indicator; manual filing takes any.
 */
export async function fileFinding(
  input: FileFindingInput,
  repo: CasesRepository = getCasesRepository(),
): Promise<{ caseId: string; created: boolean } | null> {
  if (!input.manual && !shouldAutoFile(input.summary)) return null;
  const { indicator } = input.summary;

  if (indicator) {
    const existing = await repo.findActiveByIndicator(indicator);
    if (existing) return attach(repo, existing, input);
  }

  try {
    const created = await repo.create({
      title: input.summary.title,
      indicator,
      severity: input.summary.severity,
      sourceModule: toCaseSourceModule(input.summary.module),
      actorId: input.actorId,
    });
    await repo.attachScan(created.id, input.scanJobId, input.actorId);
    return { caseId: created.id, created: true };
  } catch (error) {
    // Another scan for the same indicator created the case first: join it.
    if (!(error instanceof CaseConflictError) || !indicator) throw error;
    const winner = await repo.findActiveByIndicator(indicator);
    if (!winner) throw error;
    return attach(repo, winner, input);
  }
}
