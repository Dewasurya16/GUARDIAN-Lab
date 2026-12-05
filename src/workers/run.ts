import { recordCompletedScanJob, toHistoryJobId } from "@/features/soc-workspace/scan-history";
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

    await recordCompletedScanJob({
      module: payload.module,
      queueName: job.queueName,
      jobId: toHistoryJobId(job.queueName, job.id),
      requestedBy: null,
      payload: payload as unknown as Record<string, unknown>,
      result: result as unknown as Record<string, unknown>,
      startedAt,
      completedAt,
    });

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
