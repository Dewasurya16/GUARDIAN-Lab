import { summarizeScanJob } from "@/features/scan-history/summarize";
import { IncidentStatusSchema } from "@/lib/schemas/security";
import type { CaseTimelineItem } from "./types";

export const CASE_AUDIT = {
  created: "case_created",
  scanAttached: "case_scan_attached",
  statusChanged: "case_status_changed",
} as const;

export interface TimelineAuditRow {
  action: string;
  actorId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface TimelineScanRow {
  id: string;
  module: string;
  payload: unknown;
  result: unknown;
  created_at: string;
  completed_at: string | null;
}

/** Scans and audit entries merged oldest first. A scan already shows its attachment, so attach entries are skipped. */
export function buildCaseTimeline(audit: TimelineAuditRow[], scans: TimelineScanRow[]): CaseTimelineItem[] {
  const items: CaseTimelineItem[] = [];

  for (const row of audit) {
    if (row.action === CASE_AUDIT.created) {
      items.push({ at: row.createdAt, kind: "created", actorId: row.actorId });
    } else if (row.action === CASE_AUDIT.statusChanged) {
      const status = IncidentStatusSchema.safeParse(row.metadata.status);
      const note = typeof row.metadata.note === "string" ? row.metadata.note : undefined;
      items.push({ at: row.createdAt, kind: "status", status: status.success ? status.data : undefined, note, actorId: row.actorId });
    }
  }

  for (const scan of scans) {
    items.push({
      at: scan.completed_at ?? scan.created_at,
      kind: "scan",
      scanJobId: scan.id,
      summary: summarizeScanJob({ module: scan.module, payload: scan.payload, result: scan.result }),
    });
  }

  return items.sort((a, b) => a.at.localeCompare(b.at));
}
