import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { recordCompletedScanJob } from "@/features/soc-workspace/scan-history";
import type { UnifiedWebSecurityScanBundle } from "@/features/web-security/types";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { logger } from "@/lib/logger";
import { MAX_WEB_SCAN_TIMEOUT_MS } from "@/lib/tools/ssrf-guard";
import { webSecurityRateLimiter } from "@/lib/tools/web-rate-limiter";
import {
  BulkThreatCheckInputSchema,
  runBulkThreatIntelligenceCheck,
} from "@/lib/tools/web-threat-intel";

export const runtime = "nodejs";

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

  const rateKey = `websec:${sessionCheck.session.userId}`;
  const baseRate = webSecurityRateLimiter.check(rateKey, Date.now(), 1);
  if (!baseRate.allowed) {
    return NextResponse.json(
      {
        error: {
          code: "RATE_LIMITED",
          message: `Terlalu banyak permintaan cek massal. Coba lagi dalam ${baseRate.retryAfterSeconds} detik.`,
          requestId,
        },
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(baseRate.retryAfterSeconds),
          "X-RateLimit-Limit": String(baseRate.limit),
          "X-RateLimit-Remaining": String(baseRate.remaining),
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

    const parsed = BulkThreatCheckInputSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message:
              parsed.error.issues[0]?.message ??
              "Daftar indikator massal tidak valid (1 sampai 5 baris).",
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

    const uniqueCount = new Set(parsed.data.indicators).size;
    if (uniqueCount > 1) {
      const extraRate = webSecurityRateLimiter.check(rateKey, Date.now(), uniqueCount - 1);
      if (!extraRate.allowed) {
        return NextResponse.json(
          {
            error: {
              code: "RATE_LIMITED",
              message: `Kuota pemindaian tersisa tidak cukup untuk ${uniqueCount} indikator. Coba lagi dalam ${extraRate.retryAfterSeconds} detik.`,
              requestId,
            },
          },
          {
            status: 429,
            headers: {
              "Retry-After": String(extraRate.retryAfterSeconds),
              "X-RateLimit-Limit": String(extraRate.limit),
              "X-RateLimit-Remaining": String(extraRate.remaining),
            },
          },
        );
      }
    }

    const threatBatch = await runBulkThreatIntelligenceCheck(parsed.data, {
      timeoutMs: MAX_WEB_SCAN_TIMEOUT_MS,
    });

    const firstOk = threatBatch.items.find((item) => item.status === "ok" && item.report);
    const bundle: UnifiedWebSecurityScanBundle = {
      scanType: "threat",
      targetLabel: `Cek Massal (${threatBatch.summary.total} indikator)`,
      scannedAt: threatBatch.scannedAt,
      threatIntel: firstOk?.report,
      threatBatch,
    };

    const highestRiskScore = threatBatch.items.reduce<number>(
      (max, item) => Math.max(max, item.report?.riskScore ?? 0),
      0,
    );
    const reputationStatus =
      threatBatch.summary.berbahaya > 0
        ? "Berbahaya"
        : threatBatch.summary.mencurigakan > 0
          ? "Mencurigakan"
          : "Aman";

    await recordCompletedScanJob({
      module: "web_security",
      queueName: "guardians-web-security",
      jobId: requestId,
      requestedBy: sessionCheck.session.userId,
      payload: { scanType: "threat_batch", total: threatBatch.summary.total },
      result: {
        module: "web_security",
        threatBatchSummary: {
          total: threatBatch.summary.total,
          malicious: threatBatch.summary.berbahaya,
          suspicious: threatBatch.summary.mencurigakan,
          clean: threatBatch.summary.aman,
          highestRiskScore,
          reputationStatus,
        },
        bundle,
      },
      autoFile: false,
    });

    try {
      const repo = getSocWorkspaceRepository();
      await repo.appendAuditLog({
        incidentId: null,
        actorId: sessionCheck.session.userId,
        actorType: "user",
        action: "web_threat_batch_check_completed",
        resourceType: "web_threat_batch",
        resourceId: `batch_${threatBatch.summary.total}_iocs`,
        dataClassification: "public_ioc",
        modelProvider: null,
        modelName: null,
        metadata: threatBatch.summary,
      });
    } catch {
      // Do not fail completed batch check if audit log write encounters an error.
    }

    return NextResponse.json({ requestId, data: bundle }, { status: 200 });
  } catch (error) {
    logger.error(
      { requestId, route: "/api/modules/web-security/threat-batch", err: error },
      "Unexpected error during bulk threat intelligence check",
    );
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message:
            "Terjadi gangguan internal saat menjalankan pemeriksaan ancaman massal. Silakan coba kembali.",
          requestId,
        },
      },
      { status: 500 },
    );
  }
}
