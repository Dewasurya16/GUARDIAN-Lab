import type { ScanSummary } from "@/features/scan-history/summarize";
import { notifyCaseEvent, type CaseNotice, type CaseNotifier } from "./notify";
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

/** Fire and forget: the notifier's own failures never reach the filing (spec E3). */
function announce(notify: CaseNotifier, notice: CaseNotice): void {
  notify(notice).catch(() => undefined);
}

async function attach(repo: CasesRepository, existing: CaseRecord, input: FileFindingInput, notify: CaseNotifier) {
  await repo.attachScan(existing.id, input.scanJobId, input.actorId);
  await repo.raiseSeverity(existing.id, input.summary.severity);
  if (input.summary.severity === "critical" && existing.severity !== "critical") {
    announce(notify, { kind: "escalated", caseId: existing.id, code: existing.code, severity: "critical", sourceModule: existing.sourceModule, ownerId: input.actorId });
  }
  return { caseId: existing.id, created: false };
}

/**
 * Files a scan into the active case for its indicator, or opens a new one (spec R4, R5, R6).
 * Automatic filing only takes high or critical findings with an indicator; manual filing takes any.
 */
export async function fileFinding(
  input: FileFindingInput,
  repo: CasesRepository = getCasesRepository(),
  notify: CaseNotifier = notifyCaseEvent,
): Promise<{ caseId: string; created: boolean } | null> {
  if (!input.manual && !shouldAutoFile(input.summary)) return null;
  const { indicator } = input.summary;

  if (indicator) {
    const existing = await repo.findActiveByIndicator(indicator);
    if (existing) return attach(repo, existing, input, notify);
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
    // Not awaited: the email goes out in the background so a slow mail service never delays the scan response.
    announce(notify, { kind: "created", caseId: created.id, code: created.code, severity: created.severity, sourceModule: created.sourceModule, ownerId: input.actorId });
    return { caseId: created.id, created: true };
  } catch (error) {
    // Another scan for the same indicator created the case first: join it.
    if (!(error instanceof CaseConflictError) || !indicator) throw error;
    const winner = await repo.findActiveByIndicator(indicator);
    if (!winner) throw error;
    return attach(repo, winner, input, notify);
  }
}
