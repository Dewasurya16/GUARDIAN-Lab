import { Worker, type Job } from "bullmq";
import { getServerEnv } from "@/lib/env";
import { createChildLogger } from "@/lib/logger";
import type { SecurityModule } from "@/lib/schemas/security";
import {
  getQueueNameForModule,
  ScanJobPayloadSchema,
  type ScanJobPayload,
} from "@/workers/queues";
import { createBullMqConnectionOptions } from "@/workers/redis";

export type SecurityWorkerHandler = (
  payload: ScanJobPayload,
  job: Job<ScanJobPayload>,
) => Promise<Record<string, unknown>>;

export interface WorkerRegistryHandlers {
  osint_phishing?: SecurityWorkerHandler;
  malware_scan?: SecurityWorkerHandler;
  web_security?: SecurityWorkerHandler;
  os_hardening?: SecurityWorkerHandler;
  network_anomaly?: SecurityWorkerHandler;
}

const workerLogger = createChildLogger({ component: "bullmq-worker-registry" });

/**
 * Creates isolated BullMQ workers for registered security modules.
 * Each incoming job is re-validated against `ScanJobPayloadSchema` before execution.
 */
export function startSecurityWorkers(
  handlers: WorkerRegistryHandlers,
  concurrency = 2,
): Worker<ScanJobPayload>[] {
  const env = getServerEnv();
  const connection = createBullMqConnectionOptions(env.REDIS_URL);
  const workers: Worker<ScanJobPayload>[] = [];

  const entries = Object.entries(handlers) as Array<
    [SecurityModule, SecurityWorkerHandler | undefined]
  >;

  for (const [securityModule, handler] of entries) {
    if (!handler) continue;

    const queueName = getQueueNameForModule(securityModule);
    const worker = new Worker<ScanJobPayload>(
      queueName,
      async (job) => {
        const validated = ScanJobPayloadSchema.parse(job.data);
        workerLogger.info(
          {
            module: securityModule,
            queueName,
            jobId: job.id,
            incidentId: validated.incidentId,
          },
          "Processing security scan job",
        );
        return handler(validated, job);
      },
      {
        connection,
        prefix: env.BULLMQ_PREFIX,
        concurrency,
      },
    );

    worker.on("failed", (job, err) => {
      workerLogger.error(
        {
          module: securityModule,
          queueName,
          jobId: job?.id,
          errorMessage: err.message,
        },
        "Security scan job failed",
      );
    });

    workers.push(worker);
  }

  return workers;
}

export async function shutdownSecurityWorkers(
  workers: Worker<ScanJobPayload>[],
): Promise<void> {
  await Promise.all(workers.map((worker) => worker.close()));
}
