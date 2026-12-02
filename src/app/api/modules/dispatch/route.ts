import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import {
  summarizeScanReportWithAi,
  type AiScanSummary,
} from "@/lib/ai/scan-summarizer";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import type { Json } from "@/lib/db/database.types";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { executeSecurityScanJob } from "@/lib/tools/execute-scan-job";
import {
  ScanJobPayloadSchema,
  enqueueSecurityScanJob,
  getQueueNameForModule,
} from "@/workers/queues";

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

  try {
    const rawBody: unknown = await request.json();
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

    if (scanResult && isSupabaseConfigured()) {
      try {
        const admin = createSupabaseAdminClient();
        await admin.from("scan_jobs").insert({
          incident_id: parsed.data.incidentId,
          module: parsed.data.module,
          queue_name: queueName,
          bullmq_job_id: jobId,
          status: "completed",
          payload: parsed.data as unknown as Json,
          result: { ...scanResult, aiSummary } as unknown as Json,
          requested_by: sessionCheck.session.userId,
          started_at: new Date().toISOString(),
          completed_at: new Date().toISOString(),
        });
      } catch {
        // Keep API response successful if incidentId is a synthetic demo UUID not yet in DB.
      }
    }

    await repo.appendAuditLog({
      incidentId: parsed.data.incidentId,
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
    const message = error instanceof Error ? error.message : "Gagal memproses antrean job.";
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message, requestId } },
      { status: 500 },
    );
  }
}
