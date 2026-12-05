import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import type { UnifiedWebSecurityScanBundle } from "@/features/web-security/types";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { logger } from "@/lib/logger";
import { MAX_WEB_SCAN_TIMEOUT_MS } from "@/lib/tools/ssrf-guard";
import { webSecurityRateLimiter } from "@/lib/tools/web-rate-limiter";
import {
  ThreatCheckInputSchema,
  runThreatIntelligenceCheck,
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

  const rate = webSecurityRateLimiter.check(`websec:${sessionCheck.session.userId}`, Date.now(), 1);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: {
          code: "RATE_LIMITED",
          message: `Terlalu banyak permintaan pengecekan ancaman. Coba lagi dalam ${rate.retryAfterSeconds} detik.`,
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

    const parsed = ThreatCheckInputSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message:
              parsed.error.issues[0]?.message ??
              "Indikator URL, IP, atau hash tidak valid.",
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

    const threatIntel = await runThreatIntelligenceCheck(parsed.data, {
      timeoutMs: MAX_WEB_SCAN_TIMEOUT_MS,
    });

    try {
      const repo = getSocWorkspaceRepository();
      await repo.appendAuditLog({
        incidentId: null,
        actorId: sessionCheck.session.userId,
        actorType: "user",
        action: "web_threat_intel_check_completed",
        resourceType: "web_threat_intel",
        resourceId: threatIntel.normalizedTarget.slice(0, 200),
        dataClassification: "public_ioc",
        modelProvider: null,
        modelName: null,
        metadata: {
          indicatorKind: threatIntel.indicatorKind,
          reputationStatus: threatIntel.reputationStatus,
          riskScore: threatIntel.riskScore,
          demoFallbackActive: threatIntel.demoFallbackActive,
        },
      });
    } catch {
      // Keep completed threat check response successful even if audit log fails.
    }

    const bundle: UnifiedWebSecurityScanBundle = {
      scanType: "threat",
      targetLabel: threatIntel.normalizedTarget,
      scannedAt: threatIntel.scannedAt,
      threatIntel,
    };

    return NextResponse.json({ requestId, data: bundle }, { status: 200 });
  } catch (error) {
    const rawMessage = error instanceof Error ? error.message : String(error);
    if (rawMessage.startsWith("SSRF Guard:")) {
      return NextResponse.json(
        { error: { code: "SSRF_BLOCKED", message: rawMessage, requestId } },
        { status: 400 },
      );
    }

    if (/Format URL atau domain tidak valid/i.test(rawMessage)) {
      return NextResponse.json(
        { error: { code: "INVALID_TARGET", message: rawMessage, requestId } },
        { status: 400 },
      );
    }

    if (
      /Gagal meresolve DNS|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|AbortError|fetch failed/i.test(
        rawMessage,
      )
    ) {
      logger.warn(
        { requestId, route: "/api/modules/web-security/threat-check", err: rawMessage },
        "Threat intelligence target unreachable or DNS failed",
      );
      return NextResponse.json(
        {
          error: {
            code: "TARGET_UNREACHABLE",
            message:
              "Indikator target tidak dapat dijangkau atau DNS domain tidak ditemukan. Periksa kembali indikator lalu coba lagi.",
            requestId,
          },
        },
        { status: 502 },
      );
    }

    logger.error(
      { requestId, route: "/api/modules/web-security/threat-check", err: error },
      "Unexpected error during threat intelligence check",
    );
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message:
            "Terjadi gangguan internal saat memeriksa reputasi ancaman. Silakan coba kembali.",
          requestId,
        },
      },
      { status: 500 },
    );
  }
}
