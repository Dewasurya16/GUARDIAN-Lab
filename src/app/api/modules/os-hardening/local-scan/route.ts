import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { recordCompletedScanJob } from "@/features/soc-workspace/scan-history";
import { summarizeScanReportWithAi } from "@/lib/ai/scan-summarizer";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { createChildLogger } from "@/lib/logger";
import { runOsHardeningAudit } from "@/lib/tools/os-hardening";
import { collectLocalHostOsSnapshot } from "@/lib/tools/os-hardening-local";
import { rateLimitedResponse } from "@/lib/http/api-responses";
import { localHostScanRateLimiter } from "@/lib/tools/web-rate-limiter";

export const runtime = "nodejs";

const routeLogger = createChildLogger({ route: "/api/modules/os-hardening/local-scan" });

const LocalScanBodySchema = z
  .object({
    includeAiSummary: z.boolean().optional().default(true),
  })
  .optional()
  .default({ includeAiSummary: true });

export async function POST(request: Request) {
  const requestId = `req_${crypto.randomUUID()}`;
  const sessionCheck = await getCurrentAnalystSession();

  if (sessionCheck.status === "unauthenticated") {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sesi tidak ditemukan.", requestId } },
      { status: 401 },
    );
  }
  if (sessionCheck.status === "inactive") {
    return NextResponse.json(
      { error: { code: "ACCOUNT_INACTIVE", message: sessionCheck.message, requestId } },
      { status: 403 },
    );
  }

  if (sessionCheck.session.role !== "admin") {
    return NextResponse.json(
      { error: { code: "FORBIDDEN", message: "Scan host lokal hanya bisa dijalankan Admin SOC.", requestId } },
      { status: 403 },
    );
  }

  const rate = localHostScanRateLimiter.check(`local-scan:${sessionCheck.session.userId}`);
  if (!rate.allowed) return rateLimitedResponse(requestId, rate);

  try {
    let rawBody: unknown = {};
    try {
      rawBody = await request.json();
    } catch {
      rawBody = {};
    }

    const parsed = LocalScanBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: parsed.error.issues[0]?.message ?? "Payload local-scan tidak valid.",
            requestId,
          },
        },
        { status: 422 },
      );
    }

    const telemetry = await collectLocalHostOsSnapshot();
    const report = await runOsHardeningAudit({
      osFamily: telemetry.osFamily,
      assetProfile: telemetry.assetProfile,
      hostname: telemetry.hostname,
      osVersion: telemetry.osVersion,
      configSnapshot: telemetry.configSnapshot,
      packages: [],
    });

    const aiSummary = parsed.data.includeAiSummary
      ? await summarizeScanReportWithAi({
          module: "os_hardening",
          classification: "internal_sensitive",
          evidence: {
            scanSource: "live_local_host",
            osFamily: report.osFamily,
            assetProfile: report.assetProfile,
            hostname: report.hostname,
            osVersion: report.osVersion,
            complianceScore: report.complianceScore,
            projectedScore: report.executiveBrief.projectedScoreAfterHardening,
            riskLevel: report.riskLevel,
            readinessLabel: report.executiveBrief.readinessLabel,
            failedControls: report.controls
              .filter((c) => c.status === "fail")
              .map((c) => ({
                id: c.controlId,
                title: c.title,
                severity: c.severity,
                businessImpact: c.businessImpact,
              })),
            warnCount: report.warnCount,
          },
        })
      : null;

    const jobId = `live-${crypto.randomUUID().slice(0, 8)}`;
    const savedHistory = await recordCompletedScanJob({
      module: "os_hardening",
      queueName: "guardians-os-hardening",
      jobId,
      requestedBy: sessionCheck.session.userId,
      payload: {
        scanSource: "live_local_host",
        osFamily: report.osFamily,
        assetProfile: report.assetProfile,
        hostname: report.hostname,
        osVersion: report.osVersion,
      },
      result: { module: "os_hardening", report, aiSummary },
    });
    const persistedToHistory = savedHistory !== null;

    try {
      const repo = getSocWorkspaceRepository();
      await repo.appendAuditLog({
        actorId: sessionCheck.session.userId,
        actorType: "user",
        action: "os_hardening_local_live_scan_completed",
        resourceType: "os_hardening",
        resourceId: report.hostname,
        dataClassification: "internal_sensitive",
        modelProvider: aiSummary?.provider ?? null,
        modelName: aiSummary?.modelName ?? null,
        metadata: {
          jobId,
          scanSource: "live_local_host",
          osFamily: report.osFamily,
          assetProfile: report.assetProfile,
          osVersion: report.osVersion,
          complianceScore: report.complianceScore,
          failedCount: report.failedCount,
          warnCount: report.warnCount,
        },
      });
    } catch (auditErr) {
      routeLogger.warn(
        {
          requestId,
          jobId,
          errorMessage: auditErr instanceof Error ? auditErr.message : String(auditErr),
        },
        "Audit log write failed after live local os_hardening scan",
      );
    }

    return NextResponse.json(
      {
        requestId,
        data: {
          jobId,
          scanSource: "live_local_host" as const,
          persistedToHistory,
          hostTelemetry: {
            hostname: telemetry.hostname,
            osVersion: telemetry.osVersion,
            platform: telemetry.platform,
            arch: telemetry.arch,
            cpuCount: telemetry.cpuCount,
            totalMemoryGb: telemetry.totalMemoryGb,
            uptimeHours: telemetry.uptimeHours,
            collectedAt: telemetry.collectedAt,
            collectorEngine: telemetry.collectorEngine,
            rawSnapshot: telemetry.configSnapshot,
          },
          report,
          aiSummary,
        },
      },
      { status: 200 },
    );
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Gagal menjalankan pemeriksaan langsung perangkat lokal.";
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message, requestId } },
      { status: 500 },
    );
  }
}
