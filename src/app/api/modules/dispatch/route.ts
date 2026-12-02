import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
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

    let jobId = `sim-${crypto.randomUUID().slice(0, 8)}`;
    let mode: "bullmq_live" | "validated_simulation" = "validated_simulation";

    if (isSupabaseConfigured() && process.env.REDIS_URL) {
      const enqueued = await enqueueSecurityScanJob(parsed.data);
      jobId = enqueued.jobId || jobId;
      mode = "bullmq_live";
    }

    await repo.appendAuditLog({
      incidentId: parsed.data.incidentId,
      actorId: sessionCheck.session.userId,
      actorType: "user",
      action:
        mode === "bullmq_live"
          ? "scan_job_enqueued"
          : "scan_job_validated_simulation",
      resourceType: "scan_job",
      resourceId: jobId,
      dataClassification: parsed.data.classification,
      modelProvider: parsed.data.module === "hardening" ? "ollama" : null,
      modelName: null,
      metadata: {
        actorRole: sessionCheck.session.role,
        module: parsed.data.module,
        queueName,
        dispatchMode: mode,
        ...(parsed.data.module === "hardening"
          ? {
              targetHost: parsed.data.targetHost,
              benchmarkProfile: parsed.data.benchmarkProfile,
              mode: parsed.data.mode,
              profileLevel: parsed.data.profileLevel,
              controlDomains: parsed.data.controlDomains,
            }
          : {}),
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
