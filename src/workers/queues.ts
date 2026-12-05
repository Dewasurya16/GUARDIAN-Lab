import { Queue, type JobsOptions } from "bullmq";
import { z } from "zod";
import { getServerEnv } from "@/lib/env";
import { createChildLogger } from "@/lib/logger";
import {
  DataClassificationSchema,
  type SecurityModule,
} from "@/lib/schemas/security";
import { createBullMqConnectionOptions } from "@/workers/redis";

export const QUEUE_NAMES: Record<SecurityModule, string> = {
  osint_phishing: "guardians-osint",
  malware_scan: "guardians-malware",
  web_security: "guardians-web-scan",
  os_hardening: "guardians-os-hardening",
  network_anomaly: "guardians-network",
};

export const DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: {
    type: "exponential",
    delay: 2_000,
  },
  removeOnComplete: {
    count: 500,
    age: 24 * 60 * 60,
  },
  removeOnFail: {
    count: 1_000,
    age: 7 * 24 * 60 * 60,
  },
};

const SHA256_REGEX = /^[a-fA-F0-9]{64}$/;

// File and host data never leave the local model: the server decides, whatever the client sends,
// so an old or tampered client cannot downgrade it to public_ioc and route it to a cloud model.
const InternalOnlyClassification = DataClassificationSchema.optional().transform(() => "internal_sensitive" as const);

const OsintJobPayloadSchema = z.object({
  module: z.literal("osint_phishing"),
  iocId: z.string().uuid().optional(),
  target: z.string().trim().min(1).max(2048),
  protectedBrands: z.array(z.string().trim().min(1)).optional(),
  classification: DataClassificationSchema.default("public_ioc"),
});

const MalwareJobPayloadSchema = z.object({
  module: z.literal("malware_scan"),
  iocId: z.string().uuid().optional(),
  sha256: z.string().regex(SHA256_REGEX, "SHA-256 hash must be 64 hex characters"),
  fileName: z.string().trim().min(1).max(512),
  mimeType: z.string().trim().optional(),
  fileSizeBytes: z.number().int().positive(),
  quarantineStorageKey: z.string().trim().min(1).max(1024),
  classification: InternalOnlyClassification,
  enableClamAv: z.boolean().default(true),
  enableYara: z.boolean().default(true),
  allowExternalHashLookup: z.boolean().default(false),
});

// Only passive checks are queued: active scanning is never dispatched from the app, the assistant, or MCP.
const WebSecurityJobPayloadSchema = z.object({
  module: z.literal("web_security"),
  iocId: z.string().uuid().optional(),
  targetUrl: z.string().url(),
  mode: z.literal("passive_headers_tls"),
  classification: DataClassificationSchema.default("internal_sensitive"),
});

const NetworkAnomalyJobPayloadSchema = z.object({
  module: z.literal("network_anomaly"),
  siemProvider: z.enum(["wazuh", "opensearch"]),
  // SIEM telemetry is permanently locked to internal_sensitive.
  classification: z.literal("internal_sensitive"),
  timeRangeStartIso: z.string().datetime(),
  timeRangeEndIso: z.string().datetime(),
  sourceIp: z.string().trim().optional(),
  destinationIp: z.string().trim().optional(),
  agentName: z.string().trim().optional(),
  ruleIds: z.array(z.string().trim().min(1)).optional(),
  limit: z.number().int().min(1).max(500).default(100),
});

const OsHardeningJobPayloadSchema = z.object({
  module: z.literal("os_hardening"),
  osFamily: z.enum(["linux", "windows"]).default("linux"),
  hostname: z.string().trim().min(1).max(255),
  osVersion: z.string().trim().min(1).max(128),
  configSnapshot: z.string().trim().min(10).max(50_000),
  packages: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(128),
        version: z.string().trim().min(1).max(64),
        ecosystem: z.string().trim().min(1).max(64).default("Ubuntu"),
      }),
    )
    .max(20)
    .default([]),
  classification: InternalOnlyClassification,
});

export const ScanJobPayloadSchema = z.union([
  OsintJobPayloadSchema,
  MalwareJobPayloadSchema,
  WebSecurityJobPayloadSchema,
  OsHardeningJobPayloadSchema,
  NetworkAnomalyJobPayloadSchema,
]);

export type ScanJobPayload = z.infer<typeof ScanJobPayloadSchema>;

export interface QueueAddAdapter {
  add(
    name: string,
    data: ScanJobPayload,
    opts?: JobsOptions,
  ): Promise<{ id?: string | number }>;
}

export interface EnqueueOptions {
  priority?: number;
  jobId?: string;
  queueResolver?: (module: SecurityModule) => QueueAddAdapter;
}

export interface EnqueuedScanJob {
  jobId: string;
  queueName: string;
  module: SecurityModule;
}

const queueLogger = createChildLogger({ component: "bullmq-queues" });
const queueRegistry = new Map<SecurityModule, Queue<ScanJobPayload>>();

export function getQueueNameForModule(module: SecurityModule): string {
  return QUEUE_NAMES[module];
}

export function getScanQueue(module: SecurityModule): Queue<ScanJobPayload> {
  const existing = queueRegistry.get(module);
  if (existing) {
    return existing;
  }

  const env = getServerEnv();
  const queue = new Queue<ScanJobPayload>(getQueueNameForModule(module), {
    connection: createBullMqConnectionOptions(env.REDIS_URL),
    prefix: env.BULLMQ_PREFIX,
    defaultJobOptions: DEFAULT_JOB_OPTIONS,
  });

  queueRegistry.set(module, queue);
  return queue;
}

export async function enqueueSecurityScanJob(
  rawPayload: z.input<typeof ScanJobPayloadSchema>,
  options: EnqueueOptions = {},
): Promise<EnqueuedScanJob> {
  const payload = ScanJobPayloadSchema.parse(rawPayload);
  const queueName = getQueueNameForModule(payload.module);
  const queue = options.queueResolver
    ? options.queueResolver(payload.module)
    : getScanQueue(payload.module);

  const jobOptions: JobsOptions = {
    ...DEFAULT_JOB_OPTIONS,
    ...(options.priority !== undefined ? { priority: options.priority } : {}),
    ...(options.jobId !== undefined ? { jobId: options.jobId } : {}),
  };

  const added = await queue.add(payload.module, payload, jobOptions);
  const jobId = String(added.id ?? "");

  queueLogger.info(
    {
      module: payload.module,
      queueName,
      jobId,
      classification: payload.classification,
    },
    "Enqueued security scan job",
  );

  return {
    jobId,
    queueName,
    module: payload.module,
  };
}

export async function closeAllScanQueues(): Promise<void> {
  const closers = Array.from(queueRegistry.values()).map((q) => q.close());
  await Promise.all(closers);
  queueRegistry.clear();
}
