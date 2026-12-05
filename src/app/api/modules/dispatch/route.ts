import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { recordCompletedScanJob } from "@/features/soc-workspace/scan-history";
import {
  summarizeScanReportWithAi,
  type AiScanSummary,
} from "@/lib/ai/scan-summarizer";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import { executeSecurityScanJob } from "@/lib/tools/execute-scan-job";
import {
  ScanJobPayloadSchema,
  enqueueSecurityScanJob,
  getQueueNameForModule,
} from "@/workers/queues";
import { rateLimitedResponse, scanErrorResponse } from "@/lib/http/api-responses";
import { readJsonBody } from "@/lib/http/read-json-body";
import { scanDispatchRateLimiter } from "@/lib/tools/web-rate-limiter";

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

  const rate = scanDispatchRateLimiter.check(`dispatch:${sessionCheck.session.userId}`);
  if (!rate.allowed) return rateLimitedResponse(requestId, rate);

  try {
    const body = await readJsonBody(request, requestId);
    if (!body.ok) return body.response;
    const rawBody: unknown = body.value;
    const parsed = ScanJobPayloadSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: parsed.error.issues[0]?.message ?? "Payload job antrean tidak valid.",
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

    const queueName = getQueueNameForModule(parsed.data.module);
    const repo = getSocWorkspaceRepository();

    let jobId = `job-${crypto.randomUUID().slice(0, 8)}`;
    let mode: "bullmq_live" | "direct_live" | "validated_simulation" =
      "direct_live";
    let scanResult: Record<string, unknown> | null = null;

    if (
      isSupabaseConfigured() &&
      process.env.REDIS_URL &&
      !process.env.REDIS_URL.includes("127.0.0.1")
    ) {
      try {
        const enqueued = await enqueueSecurityScanJob(parsed.data);
        jobId = enqueued.jobId || jobId;
        mode = "bullmq_live";
      } catch {
        // Fallback cleanly to direct real scanner execution if Redis broker is unreachable.
        scanResult = await executeSecurityScanJob(parsed.data);
        mode = "direct_live";
      }
    } else {
      scanResult = await executeSecurityScanJob(parsed.data);
      mode = isSupabaseConfigured() ? "direct_live" : "validated_simulation";
    }

    let aiSummary: AiScanSummary | null = null;
    if (scanResult) {
      aiSummary = await summarizeScanReportWithAi({
        module: parsed.data.module,
        classification: parsed.data.classification,
        evidence: scanResult,
      });
    }

    if (scanResult) {
      await recordCompletedScanJob({
        module: parsed.data.module,
        queueName,
        jobId,
        requestedBy: sessionCheck.session.userId,
        payload: parsed.data as unknown as Record<string, unknown>,
        result: { ...scanResult, aiSummary },
      });
    }

    await repo.appendAuditLog({
      actorId: sessionCheck.session.userId,
      actorType: "user",
      action:
        mode === "bullmq_live"
          ? "scan_job_enqueued"
          : mode === "direct_live"
            ? "scan_job_completed_direct"
            : "scan_job_validated_simulation",
      resourceType: "scan_job",
      resourceId: jobId,
      dataClassification: parsed.data.classification,
      modelProvider: aiSummary?.provider ?? null,
      modelName: aiSummary?.modelName ?? null,
      metadata: {
        actorRole: sessionCheck.session.role,
        module: parsed.data.module,
        queueName,
        dispatchMode: mode,
      },
    });

    return NextResponse.json(
      {
        requestId,
        data: {
          jobId,
          queueName,
          module: parsed.data.module,
          classification: parsed.data.classification,
          dispatchMode: mode,
          scanResult,
          aiSummary,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return scanErrorResponse(requestId, error, {
      route: "/api/modules/dispatch",
      publicMessage: "Gagal memproses antrean job. Coba lagi.",
    });
  }
}
