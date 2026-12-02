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
  hardening: "hardening",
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

const OsintJobPayloadSchema = z.object({
  module: z.literal("osint_phishing"),
  incidentId: z.string().uuid(),
  iocId: z.string().uuid().optional(),
  target: z.string().trim().min(1).max(2048),
  protectedBrands: z.array(z.string().trim().min(1)).optional(),
  classification: DataClassificationSchema.default("public_ioc"),
});

const MalwareJobPayloadSchema = z.object({
  module: z.literal("malware_scan"),
  incidentId: z.string().uuid(),
  iocId: z.string().uuid().optional(),
  sha256: z.string().regex(SHA256_REGEX, "SHA-256 hash must be 64 hex characters"),
  fileName: z.string().trim().min(1).max(512),
  mimeType: z.string().trim().optional(),
  fileSizeBytes: z.number().int().positive(),
  quarantineStorageKey: z.string().trim().min(1).max(1024),
  classification: DataClassificationSchema.default("internal_sensitive"),
  enableClamAv: z.boolean().default(true),
  enableYara: z.boolean().default(true),
  allowExternalHashLookup: z.boolean().default(false),
});

const WebSecurityJobPayloadSchema = z
  .object({
    module: z.literal("web_security"),
    incidentId: z.string().uuid(),
    iocId: z.string().uuid().optional(),
    targetUrl: z.string().url(),
    mode: z.enum(["passive_headers_tls", "authorized_active_scan"]),
    classification: DataClassificationSchema.default("internal_sensitive"),
    approvalId: z.string().uuid().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.mode === "authorized_active_scan" && !data.approvalId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["approvalId"],
        message: "approvalId is mandatory before dispatching authorized_active_scan.",
      });
    }
  });

const HardeningJobPayloadSchema = z.object({
  module: z.literal("hardening"),
  incidentId: z.string().uuid(),
  targetHost: z.string().trim().min(1, "Target host atau IP server wajib diisi.").max(255),
  benchmarkProfile: z.enum(["cis_linux", "ssh_firewall", "web_server"]),
  mode: z.enum(["audit_only", "generate_remediation"]),
  profileLevel: z.enum(["level_1", "level_2"]).default("level_1"),
  controlDomains: z
    .array(
      z.enum([
        "ssh_access",
        "firewall_ports",
        "kernel_sysctl",
        "file_permissions",
        "web_tls",
      ]),
    )
    .min(1, "Pilih minimal satu domain kontrol hardening.")
    .default(["ssh_access", "firewall_ports"]),
  // OS/server hardening configs and internal hosts are permanently locked to internal_sensitive.
  classification: z.literal("internal_sensitive"),
});

export const ScanJobPayloadSchema = z.union([
  OsintJobPayloadSchema,
  MalwareJobPayloadSchema,
  WebSecurityJobPayloadSchema,
  HardeningJobPayloadSchema,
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
      incidentId: payload.incidentId,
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
