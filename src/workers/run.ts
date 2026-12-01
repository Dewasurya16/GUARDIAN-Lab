import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import type { Json } from "@/lib/db/database.types";
import { createChildLogger } from "@/lib/logger";
import { executeSecurityScanJob } from "@/lib/tools/execute-scan-job";
import {
  shutdownSecurityWorkers,
  startSecurityWorkers,
  type SecurityWorkerHandler,
} from "@/workers/index";

const runnerLogger = createChildLogger({ component: "guardians-worker-runner" });

function createPersistingHandler(): SecurityWorkerHandler {
  return async (payload, job) => {
    const startedAt = new Date().toISOString();
    const result = await executeSecurityScanJob(payload);
    const completedAt = new Date().toISOString();

    try {
      const admin = createSupabaseAdminClient();
      const { error } = await admin.from("scan_jobs").insert({
        incident_id: payload.incidentId,
        module: payload.module,
        queue_name: job.queueName,
        bullmq_job_id: String(job.id ?? ""),
        status: "completed",
        payload: payload as unknown as Json,
        result: result as unknown as Json,
        started_at: startedAt,
        completed_at: completedAt,
      });

      if (error) {
        runnerLogger.warn(
          { errorMessage: error.message, module: payload.module, jobId: job.id },
          "Completed scan job but failed to persist scan_jobs row",
        );
      }
    } catch (err) {
      runnerLogger.warn(
        {
          errorMessage: err instanceof Error ? err.message : String(err),
          module: payload.module,
        },
        "Supabase admin persistence skipped in worker",
      );
    }

    return result;
  };
}

const handler = createPersistingHandler();
const workers = startSecurityWorkers({
  osint_phishing: handler,
  malware_scan: handler,
  web_security: handler,
  os_hardening: handler,
});

runnerLogger.info(
  { workerCount: workers.length },
  "GUARDIANS BullMQ security workers started",
);

async function handleShutdown(signal: string) {
  runnerLogger.info({ signal }, "Shutting down GUARDIANS security workers");
  await shutdownSecurityWorkers(workers);
  process.exit(0);
}

process.on("SIGINT", () => void handleShutdown("SIGINT"));
process.on("SIGTERM", () => void handleShutdown("SIGTERM"));
