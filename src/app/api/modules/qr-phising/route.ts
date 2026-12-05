import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { inspectQrLink } from "@/features/qr-phishing/inspect-link";
import { MAX_OFFICIAL_DOMAINS, normalizeDomain } from "@/features/qr-phishing/lookalike";
import { QR_HISTORY_QUEUE } from "@/features/qr-phishing/types";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { recordCompletedScanJob } from "@/features/soc-workspace/scan-history";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { rateLimitedResponse, scanErrorResponse } from "@/lib/http/api-responses";
import { readJsonBody } from "@/lib/http/read-json-body";
import { createChildLogger } from "@/lib/logger";
import { qrInspectRateLimiter } from "@/lib/tools/web-rate-limiter";

export const runtime = "nodejs";

const routeLogger = createChildLogger({ route: "/api/modules/qr-phising" });

const QrInspectBodySchema = z.object({
  url: z
    .string()
    .trim()
    .max(2048, "Tautan terlalu panjang.")
    .regex(/^https?:\/\/\S+$/i, "Hanya tautan http:// atau https:// yang bisa diperiksa."),
  officialDomains: z.array(z.string().max(253)).max(MAX_OFFICIAL_DOMAINS).default([]),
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

  const body = await readJsonBody(request, requestId);
  if (!body.ok) return body.response;
  const parsed = QrInspectBodySchema.safeParse(body.value);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Tautan tidak valid.",
          requestId,
        },
      },
      { status: 422 },
    );
  }

  const userId = sessionCheck.session.userId;
  // VirusTotal free tier is small, so this is stricter than the generic scan limiters.
  const rate = qrInspectRateLimiter.check(`qr:${userId}`, Date.now(), 1);
  if (!rate.allowed) {
    return rateLimitedResponse(requestId, rate);
  }

  try {
    const officialDomains = parsed.data.officialDomains.flatMap((entry) => normalizeDomain(entry) ?? []);
    const report = await inspectQrLink(parsed.data.url, { officialDomains });
    const jobId = `qr-${crypto.randomUUID()}`;
    const savedHistory = await recordCompletedScanJob({
      module: "web_security",
      queueName: QR_HISTORY_QUEUE,
      jobId,
      requestedBy: userId,
      payload: { scanType: "qr_link", url: report.inputUrl },
      result: { module: "web_security", qrReport: report },
    });
    const persistedToHistory = savedHistory !== null;

    try {
      await getSocWorkspaceRepository().appendAuditLog({
        actorId: userId,
        actorType: "user",
        action: "qr_phishing_link_inspected",
        resourceType: "qr_link",
        // Host only: query strings in QR links often carry personal tokens.
        resourceId: new URL(report.finalUrl).hostname,
        dataClassification: "public_ioc",
        modelProvider: null,
        modelName: null,
        metadata: {
          actorRole: sessionCheck.session.role,
          jobId,
          verdict: report.verdict,
          riskScore: report.riskScore,
          redirectCount: report.redirects.length,
        },
      });
    } catch (auditError) {
      routeLogger.warn(
        { requestId, errorMessage: auditError instanceof Error ? auditError.message : String(auditError) },
        "Audit log write failed after QR inspection",
      );
    }

    return NextResponse.json({ requestId, data: { jobId, persistedToHistory, report } });
  } catch (error) {
    return scanErrorResponse(requestId, error, {
      route: "/api/modules/qr-phising",
      publicMessage: "Gagal memeriksa tautan QR. Coba lagi beberapa saat lagi.",
    });
  }
}
