import crypto from "node:crypto";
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

/**
 * Writes a finished scan to `scan_jobs` (Supabase) or the local simulation store.
 * Returns false instead of throwing: history is supplementary and must never turn a
 * completed scan into an error response.
 */
export async function recordCompletedScanJob(
  input: CompletedScanJobInput,
): Promise<boolean> {
  const completedAt = input.completedAt ?? new Date().toISOString();
  const startedAt = input.startedAt ?? completedAt;

  try {
    if (isSupabaseConfigured()) {
      const admin = createSupabaseAdminClient();
      const { error } = await admin.from("scan_jobs").insert({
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
      });
      if (error) {
        historyLogger.warn(
          { module: input.module, jobId: input.jobId, errorMessage: error.message },
          "Failed to persist scan_jobs row",
        );
        return false;
      }
      return true;
    }

    if (process.env.NODE_ENV === "production") {
      return false;
    }

    appendSimulationScanJob({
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
    return true;
  } catch (err) {
    historyLogger.warn(
      {
        module: input.module,
        jobId: input.jobId,
        errorMessage: err instanceof Error ? err.message : String(err),
      },
      "Exception while persisting scan history",
    );
    return false;
  }
}
