import crypto from "node:crypto";
import { inspectQrLink } from "@/features/qr-phishing/inspect-link";
import { normalizeDomain } from "@/features/qr-phishing/lookalike";
import { QR_HISTORY_QUEUE, type QrLinkReport } from "@/features/qr-phishing/types";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { recordCompletedScanJob } from "@/features/soc-workspace/scan-history";
import type { AnalystRole } from "@/lib/db/database.types";
import { createChildLogger } from "@/lib/logger";
import { qrInspectRateLimiter, type RateLimitResult } from "@/lib/tools/web-rate-limiter";

const logger = createChildLogger({ module: "qr-link-check" });

export interface QrLinkCheckInput {
  url: string;
  userId: string;
  role: AnalystRole;
  officialDomains?: string[];
  /** Where the request came from, kept in the audit metadata. */
  channel?: "web" | "telegram";
}

export type QrLinkCheckResult =
  | { status: "ok"; report: QrLinkReport; jobId: string; persistedToHistory: boolean }
  | { status: "limited"; rate: RateLimitResult };

/**
 * One QR link inspection, shared by the web module and the Telegram bot: same per-user limit
 * (VirusTotal free tier is small), same scan history and the same audit entry.
 */
export async function checkQrLink(input: QrLinkCheckInput): Promise<QrLinkCheckResult> {
  const rate = qrInspectRateLimiter.check(`qr:${input.userId}`, Date.now(), 1);
  if (!rate.allowed) return { status: "limited", rate };

  const officialDomains = (input.officialDomains ?? []).flatMap((entry) => normalizeDomain(entry) ?? []);
  const report = await inspectQrLink(input.url, { officialDomains });
  const jobId = `qr-${crypto.randomUUID()}`;
  const savedHistory = await recordCompletedScanJob({
    module: "web_security",
    queueName: QR_HISTORY_QUEUE,
    jobId,
    requestedBy: input.userId,
    payload: { scanType: "qr_link", url: report.inputUrl },
    result: { module: "web_security", qrReport: report },
  });

  try {
    await getSocWorkspaceRepository().appendAuditLog({
      actorId: input.userId,
      actorType: "user",
      action: "qr_phishing_link_inspected",
      resourceType: "qr_link",
      // Host only: query strings in QR links often carry personal tokens.
      resourceId: new URL(report.finalUrl).hostname,
      dataClassification: "public_ioc",
      modelProvider: null,
      modelName: null,
      metadata: {
        actorRole: input.role,
        jobId,
        verdict: report.verdict,
        riskScore: report.riskScore,
        redirectCount: report.redirects.length,
        ...(input.channel && input.channel !== "web" ? { channel: input.channel } : {}),
      },
    });
  } catch (auditError) {
    logger.warn(
      { errorMessage: auditError instanceof Error ? auditError.message : String(auditError) },
      "Audit log write failed after QR inspection",
    );
  }

  return { status: "ok", report, jobId, persistedToHistory: savedHistory !== null };
}
