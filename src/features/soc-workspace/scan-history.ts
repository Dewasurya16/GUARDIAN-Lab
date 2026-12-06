import crypto from "node:crypto";
import { fileFinding, shouldAutoFile } from "@/features/cases/file-finding";
import { summarizeScanJob } from "@/features/scan-history/summarize";
import { appendSimulationScanJob } from "@/features/soc-workspace/sim-store";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import type { Json } from "@/lib/db/database.types";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createChildLogger } from "@/lib/logger";
import type { SecurityModule } from "@/lib/schemas/security";

const historyLogger = createChildLogger({ component: "scan-history" });

export interface CompletedScanJobInput {
  module: SecurityModule;
  queueName: string;
  jobId: string;
  requestedBy: string | null;
  payload: Record<string, unknown>;
  result: Record<string, unknown>;
  startedAt?: string;
  completedAt?: string;
  /** Defaults to true; set false for demo runs or lookups that should only be filed manually. */
  autoFile?: boolean;
}

/**
 * scan_jobs.bullmq_job_id is globally UNIQUE, but BullMQ's default ids are per-queue
 * counters ("1", "2", ...) that repeat across queues and after a Redis flush. Bare
 * numeric ids are therefore namespaced with their queue; custom ids pass through.
 */
export function toHistoryJobId(queueName: string, jobId: string | number | undefined): string {
  const raw = jobId === undefined ? "" : String(jobId);
  if (raw === "") return `${queueName}:${crypto.randomUUID()}`;
  return /^\d+$/.test(raw) ? `${queueName}:${raw}` : raw;
}

async function saveHistoryRow(input: CompletedScanJobInput): Promise<{ id: string } | null> {
  const completedAt = input.completedAt ?? new Date().toISOString();
  const startedAt = input.startedAt ?? completedAt;

  try {
    if (isSupabaseConfigured()) {
      const admin = createSupabaseAdminClient();
      const { data, error } = await admin.from("scan_jobs").insert({
        incident_id: null,
        module: input.module,
        queue_name: input.queueName,
        bullmq_job_id: input.jobId,
        status: "completed",
        payload: input.payload as unknown as Json,
        result: input.result as unknown as Json,
        requested_by: input.requestedBy,
        started_at: startedAt,
        completed_at: completedAt,
      }).select("id").single();
      if (error || !data) {
        historyLogger.warn(
          { module: input.module, jobId: input.jobId, errorMessage: error?.message ?? "no row returned" },
          "Failed to persist scan_jobs row",
        );
        return null;
      }
      return { id: data.id };
    }

    if (process.env.NODE_ENV === "production") {
      return null;
    }

    const saved = appendSimulationScanJob({
      queue_name: input.queueName,
      bullmq_job_id: input.jobId,
      module: input.module,
      status: "completed",
      payload: input.payload,
      result: input.result,
      requested_by: input.requestedBy,
      created_at: startedAt,
      completed_at: completedAt,
    });
    return { id: saved.id };
  } catch (err) {
    historyLogger.warn(
      {
        module: input.module,
        jobId: input.jobId,
        errorMessage: err instanceof Error ? err.message : String(err),
      },
      "Exception while persisting scan history",
    );
    return null;
  }
}

/**
 * Writes a finished scan to `scan_jobs` (Supabase) or the local simulation store and
 * returns the new row's id, then files high and critical findings into cases.
 * Returns null instead of throwing: history is supplementary and must never turn a
 * completed scan into an error response. A failed filing only leaves a log line.
 */
export async function recordCompletedScanJob(
  input: CompletedScanJobInput,
): Promise<{ id: string } | null> {
  const saved = await saveHistoryRow(input);
  if (!saved) return null;

  const summary = summarizeScanJob(input);
  if (input.autoFile !== false && shouldAutoFile(summary)) {
    try {
      await fileFinding({ scanJobId: saved.id, summary, actorId: input.requestedBy, manual: false });
    } catch (err) {
      historyLogger.warn(
        { module: input.module, scanJobId: saved.id, errorMessage: err instanceof Error ? err.message : String(err) },
        "Failed to file finding into a case",
      );
    }
  }
  return saved;
}
