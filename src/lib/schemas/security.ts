import { z } from "zod";

export const DataClassificationSchema = z.enum([
  "internal_sensitive",
  "public_ioc",
]);

export const SecurityModuleSchema = z.enum([
  "osint_phishing",
  "malware_scan",
  "web_security",
  "os_hardening",
  "network_anomaly",
]);

export const IncidentSeveritySchema = z.enum([
  "low",
  "medium",
  "high",
  "critical",
]);

export const IncidentStatusSchema = z.enum([
  "open",
  "triaging",
  "investigating",
  "awaiting_approval",
  "contained",
  "resolved",
  "false_positive",
]);

export const IocTypeSchema = z.enum([
  "ip",
  "domain",
  "url",
  "sha256",
  "email",
]);

export const IocVerdictSchema = z.enum([
  "unknown",
  "benign",
  "suspicious",
  "malicious",
]);

export const ScanJobStatusSchema = z.enum([
  "queued",
  "active",
  "completed",
  "failed",
  "cancelled",
]);

export const ApprovalStatusSchema = z.enum([
  "pending",
  "approved",
  "rejected",
  "expired",
]);

export const AuditActorTypeSchema = z.enum([
  "user",
  "agent",
  "worker",
  "system",
]);

const SHA256_REGEX = /^[a-fA-F0-9]{64}$/;

export const IocInputSchema = z
  .object({
    iocType: IocTypeSchema,
    value: z.string().trim().min(1).max(2048),
    classification: DataClassificationSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (data.iocType === "sha256" && !SHA256_REGEX.test(data.value)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["value"],
        message: "SHA-256 hash must be exactly 64 hexadecimal characters.",
      });
    }

    if (data.iocType === "email") {
      const emailCheck = z.string().email().safeParse(data.value);
      if (!emailCheck.success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["value"],
          message: "Invalid email address format.",
        });
      }
    }

    if (data.iocType === "url") {
      try {
        const parsed = new URL(data.value);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["value"],
            message: "URL IOC must use http:// or https:// protocol.",
          });
        }
      } catch {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["value"],
          message: "Invalid URL format.",
        });
      }
    }
  });

export const EmailHeaderAuthSchema = z.object({
  fromAddress: z.string().email(),
  displayName: z.string().trim().max(256).optional(),
  replyToAddress: z.string().email().optional(),
  returnPath: z.string().trim().optional(),
  subject: z.string().trim().max(500).optional(),
  bodyText: z.string().max(50_000).optional(),
  spfResult: z.enum(["pass", "fail", "softfail", "neutral", "none", "unknown"]).default("unknown"),
  dkimResult: z.enum(["pass", "fail", "none", "unknown"]).default("unknown"),
  dmarcResult: z.enum(["pass", "fail", "none", "unknown"]).default("unknown"),
  extractedUrls: z.array(z.string().url()).default([]),
  attachmentSha256Hashes: z.array(z.string().regex(SHA256_REGEX)).default([]),
});

export const RecommendedActionSchema = z.object({
  actionType: z.string().trim().min(1).max(120),
  summary: z.string().trim().min(1).max(500),
  requiresApproval: z.boolean(),
  targetResource: z.string().trim().min(1).max(512),
});

export const TriageRequestSchema = z.object({
  incidentId: z.string().uuid().optional(),
  actorId: z.string().uuid().optional(),
  title: z.string().trim().min(3).max(240),
  description: z.string().trim().min(1).max(10_000),
  module: SecurityModuleSchema.default("osint_phishing"),
  declaredClassification: DataClassificationSchema.default("internal_sensitive"),
  iocs: z.array(IocInputSchema).min(1).max(50),
  protectedBrands: z.array(z.string().trim().min(1)).max(50).optional(),
  emailHeaders: EmailHeaderAuthSchema.optional(),
  requestActiveScan: z.boolean().default(false),
});

export const TriageResultSchema = z.object({
  riskScore: z.number().int().min(0).max(100),
  severity: IncidentSeveritySchema,
  verdict: IocVerdictSchema,
  summary: z.string().trim().min(1).max(4000),
  recommendedActions: z.array(RecommendedActionSchema).default([]),
  requiresHumanApproval: z.boolean(),
});

export const AuditLogEntrySchema = z.object({
  incidentId: z.string().uuid().nullable().optional(),
  actorId: z.string().uuid().nullable().optional(),
  actorType: AuditActorTypeSchema,
  action: z.string().trim().min(1).max(160),
  resourceType: z.string().trim().min(1).max(120),
  resourceId: z.string().trim().nullable().optional(),
  dataClassification: DataClassificationSchema,
  modelProvider: z.string().trim().nullable().optional(),
  modelName: z.string().trim().nullable().optional(),
  metadata: z.record(z.unknown()).default({}),
});

export type DataClassification = z.infer<typeof DataClassificationSchema>;
export type SecurityModule = z.infer<typeof SecurityModuleSchema>;
export type IncidentSeverity = z.infer<typeof IncidentSeveritySchema>;
export type IncidentStatus = z.infer<typeof IncidentStatusSchema>;
export type IocType = z.infer<typeof IocTypeSchema>;
export type IocVerdict = z.infer<typeof IocVerdictSchema>;
export type ScanJobStatus = z.infer<typeof ScanJobStatusSchema>;
export type ApprovalStatus = z.infer<typeof ApprovalStatusSchema>;
export type AuditActorType = z.infer<typeof AuditActorTypeSchema>;
export type IocInput = z.infer<typeof IocInputSchema>;
export type EmailHeaderAuth = z.infer<typeof EmailHeaderAuthSchema>;
export type RecommendedAction = z.infer<typeof RecommendedActionSchema>;
export type TriageRequest = z.infer<typeof TriageRequestSchema>;
export type TriageResult = z.infer<typeof TriageResultSchema>;
export type AuditLogEntry = z.infer<typeof AuditLogEntrySchema>;

export function normalizeIocValue(iocType: IocType, rawValue: string): string {
  const trimmed = rawValue.trim();

  switch (iocType) {
    case "sha256":
    case "email":
      return trimmed.toLowerCase();
    case "domain": {
      const withoutScheme = trimmed.replace(/^https?:\/\//i, "");
      const hostOnly = withoutScheme.split("/")[0] ?? withoutScheme;
      return hostOnly.toLowerCase().replace(/\.+$/, "");
    }
    case "ip":
      return trimmed.toLowerCase();
    case "url": {
      try {
        const parsed = new URL(trimmed);
        parsed.hostname = parsed.hostname.toLowerCase();
        return parsed.toString();
      } catch {
        return trimmed;
      }
    }
  }
}
