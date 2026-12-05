import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { recordCompletedScanJob } from "@/features/soc-workspace/scan-history";
import type { UnifiedWebSecurityScanBundle } from "@/features/web-security/types";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { logger } from "@/lib/logger";
import {
  MAX_WEB_SCAN_TIMEOUT_MS,
  assertSafePublicUrl,
} from "@/lib/tools/ssrf-guard";
import { webSecurityRateLimiter } from "@/lib/tools/web-rate-limiter";
import {
  WebSecurityScanInputSchema,
  runWebSecurityScan,
} from "@/lib/tools/web-security";
import { runThreatIntelligenceCheck } from "@/lib/tools/web-threat-intel";
import { scanErrorResponse } from "@/lib/http/api-responses";

export const runtime = "nodejs";

const UnifiedWebScanBodySchema = WebSecurityScanInputSchema.extend({
  includeThreatIntel: z.boolean().default(true),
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

  const rate = webSecurityRateLimiter.check(`websec:${sessionCheck.session.userId}`, Date.now(), 1);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: {
          code: "RATE_LIMITED",
          message: `Terlalu banyak permintaan scan. Coba lagi dalam ${rate.retryAfterSeconds} detik.`,
          requestId,
        },
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(rate.retryAfterSeconds),
          "X-RateLimit-Limit": String(rate.limit),
          "X-RateLimit-Remaining": String(rate.remaining),
        },
      },
    );
  }

  try {
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Body permintaan harus berupa JSON yang valid.",
            requestId,
          },
        },
        { status: 400 },
      );
    }

    const parsed = UnifiedWebScanBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: parsed.error.issues[0]?.message ?? "URL target tidak valid.",
            details: parsed.error.issues.map((issue) => ({
              field: issue.path.join("."),
              issue: issue.message,
            })),
            requestId,
          },
        },
        { status: 422 },
      );
    }

    await assertSafePublicUrl(parsed.data.targetUrl);

    const webScanPromise = runWebSecurityScan(
      { targetUrl: parsed.data.targetUrl, mode: "passive_headers_tls" },
      { timeoutMs: MAX_WEB_SCAN_TIMEOUT_MS },
    );

    const threatPromise = parsed.data.includeThreatIntel
      ? runThreatIntelligenceCheck(
          { indicator: parsed.data.targetUrl },
          { timeoutMs: MAX_WEB_SCAN_TIMEOUT_MS },
        ).catch((err) => {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.startsWith("SSRF Guard:")) {
            throw err;
          }
          return undefined;
        })
      : Promise.resolve(undefined);

    const [websiteReport, threatIntel] = await Promise.all([
      webScanPromise,
      threatPromise,
    ]);

    await recordCompletedScanJob({
      module: "web_security",
      queueName: "guardians-web-security",
      jobId: requestId,
      requestedBy: sessionCheck.session.userId,
      payload: { scanType: "website", targetUrl: websiteReport.targetUrl },
      result: {
        module: "web_security",
        website: {
          targetUrl: websiteReport.targetUrl,
          finalUrl: websiteReport.finalUrl,
          grade: websiteReport.grade,
          securityScore: websiteReport.securityScore,
        },
        threat: threatIntel
          ? { reputationStatus: threatIntel.reputationStatus, riskScore: threatIntel.riskScore }
          : null,
      },
    });

    try {
      const repo = getSocWorkspaceRepository();
      await repo.appendAuditLog({
        incidentId: null,
        actorId: sessionCheck.session.userId,
        actorType: "user",
        action: "web_security_scan_completed",
        resourceType: "web_security",
        resourceId: websiteReport.targetUrl,
        dataClassification: "public_ioc",
        modelProvider: null,
        modelName: null,
        metadata: {
          securityScore: websiteReport.securityScore,
          grade: websiteReport.grade,
          httpStatus: websiteReport.httpStatus,
          corsStatus: websiteReport.corsAudit.status,
          insecureCookies: websiteReport.cookieAudit.filter((c) => c.status !== "pass")
            .length,
          owaspOverallPercent: websiteReport.owaspCompliance?.overallPercent ?? null,
          tlsCipherStrength: websiteReport.tlsCipherAudit?.strength ?? null,
          deprecatedHeadersCount: websiteReport.deprecatedHeaders?.length ?? 0,
          criticalFindingsCount: websiteReport.findingCounts.Critical,
          threatStatus: threatIntel?.reputationStatus ?? null,
          sourcesUsed: websiteReport.sourcesUsed,
        },
      });
    } catch {
      // Do not fail completed scan response if audit log storage encounters a transient issue.
    }

    const bundle: UnifiedWebSecurityScanBundle = {
      scanType: "website",
      targetLabel: websiteReport.finalUrl,
      scannedAt: websiteReport.scannedAt,
      websiteReport,
      threatIntel,
      fixSnippets: websiteReport.fixSnippets,
    };

    return NextResponse.json({ requestId, data: bundle }, { status: 200 });
  } catch (error) {
    return scanErrorResponse(requestId, error, {
      route: "/api/modules/web-security",
      publicMessage: "Gagal menjalankan web security scan. Coba lagi.",
    });
  }
}
