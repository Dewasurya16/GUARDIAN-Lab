import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { recordCompletedScanJob } from "@/features/soc-workspace/scan-history";
import { summarizeScanReportWithAi } from "@/lib/ai/scan-summarizer";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { createChildLogger } from "@/lib/logger";
import {
  OsHardeningAuditInputSchema,
  runOsHardeningAudit,
} from "@/lib/tools/os-hardening";
import { internalErrorResponse, rateLimitedResponse } from "@/lib/http/api-responses";
import { readJsonBody } from "@/lib/http/read-json-body";
import { osHardeningAuditRateLimiter } from "@/lib/tools/web-rate-limiter";

export const runtime = "nodejs";

const routeLogger = createChildLogger({ route: "/api/modules/os-hardening" });

const OsHardeningRouteBodySchema = OsHardeningAuditInputSchema.extend({
  includeAiSummary: z.boolean().optional().default(true),
});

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

  const rate = osHardeningAuditRateLimiter.check(`os-hardening:${sessionCheck.session.userId}`);
  if (!rate.allowed) return rateLimitedResponse(requestId, rate);

  try {
    const body = await readJsonBody(request, requestId);
    if (!body.ok) return body.response;
    const rawBody: unknown = body.value;
    const parsed = OsHardeningRouteBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message:
              parsed.error.issues[0]?.message ?? "Payload audit OS Hardening tidak valid.",
            requestId,
          },
        },
        { status: 422 },
      );
    }

    const { includeAiSummary, ...auditInput } = parsed.data;
    const report = await runOsHardeningAudit(auditInput);

    // Send only privacy-safe posture summary to AI (never raw server config snapshots).
    const aiSummary = includeAiSummary
      ? await summarizeScanReportWithAi({
          module: "os_hardening",
          classification: "internal_sensitive",
          evidence: {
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
            cveFindings: report.cveFindings.map((cve) => ({
              id: cve.vulnId,
              aliases: cve.aliases,
              package: `${cve.packageName}@${cve.version}`,
            })),
          },
        })
      : null;

    const jobId = `cis-${crypto.randomUUID().slice(0, 8)}`;
    const savedHistory = await recordCompletedScanJob({
      module: "os_hardening",
      queueName: "guardians-os-hardening",
      jobId,
      requestedBy: sessionCheck.session.userId,
      payload: {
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
        action: "os_hardening_audit_completed",
        resourceType: "os_hardening",
        resourceId: report.hostname,
        dataClassification: "internal_sensitive",
        modelProvider: aiSummary?.provider ?? null,
        modelName: aiSummary?.modelName ?? null,
        metadata: {
          jobId,
          osFamily: report.osFamily,
          assetProfile: report.assetProfile,
          osVersion: report.osVersion,
          complianceScore: report.complianceScore,
          projectedScore: report.executiveBrief.projectedScoreAfterHardening,
          riskLevel: report.riskLevel,
          failedCount: report.failedCount,
          cveCount: report.cveFindings.length,
          sourcesUsed: report.sourcesUsed,
        },
      });
    } catch (auditErr) {
      routeLogger.warn(
        {
          requestId,
          jobId,
          errorMessage: auditErr instanceof Error ? auditErr.message : String(auditErr),
        },
        "Audit log write failed after os_hardening audit completed",
      );
    }

    return NextResponse.json(
      {
        requestId,
        data: {
          jobId,
          persistedToHistory,
          report,
          aiSummary,
        },
      },
      { status: 200 },
    );
  } catch (error) {
    return internalErrorResponse(requestId, error, {
      route: "/api/modules/os-hardening",
      publicMessage: "Gagal menjalankan audit OS Hardening. Coba lagi.",
    });
  }
}
