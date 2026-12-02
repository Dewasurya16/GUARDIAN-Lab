import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { summarizeScanReportWithAi } from "@/lib/ai/scan-summarizer";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import type { Json } from "@/lib/db/database.types";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createChildLogger } from "@/lib/logger";
import {
  OsHardeningAuditInputSchema,
  runOsHardeningAudit,
} from "@/lib/tools/os-hardening";

export const runtime = "nodejs";

const routeLogger = createChildLogger({ route: "/api/modules/os-hardening" });

const UuidSchema = z.string().trim().uuid("Format Incident ID (UUID) tidak valid.");

const OsHardeningRouteBodySchema = OsHardeningAuditInputSchema.extend({
  incidentId: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined))
    .pipe(UuidSchema.optional()),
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

  try {
    const rawBody: unknown = await request.json();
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

    const { incidentId, includeAiSummary, ...auditInput } = parsed.data;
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
    let persistedToHistory = false;

    if (incidentId && isSupabaseConfigured()) {
      try {
        const supabase = await createSupabaseServerClient();
        const { data: visibleIncident } = await supabase
          .from("incidents")
          .select("id")
          .eq("id", incidentId)
          .maybeSingle();

        if (visibleIncident) {
          const admin = createSupabaseAdminClient();
          const { error: insertError } = await admin.from("scan_jobs").insert({
            incident_id: incidentId,
            module: "os_hardening",
            queue_name: "guardians-os-hardening",
            bullmq_job_id: jobId,
            status: "completed",
            payload: {
              osFamily: report.osFamily,
              assetProfile: report.assetProfile,
              hostname: report.hostname,
              osVersion: report.osVersion,
            } as unknown as Json,
            result: { module: "os_hardening", report, aiSummary } as unknown as Json,
            requested_by: sessionCheck.session.userId,
            started_at: new Date().toISOString(),
            completed_at: new Date().toISOString(),
          });

          if (insertError) {
            routeLogger.warn(
              { requestId, jobId, errorMessage: insertError.message },
              "Failed to persist os_hardening scan_jobs row",
            );
          } else {
            persistedToHistory = true;
          }
        }
      } catch (persistErr) {
        routeLogger.warn(
          {
            requestId,
            jobId,
            errorMessage:
              persistErr instanceof Error ? persistErr.message : String(persistErr),
          },
          "Exception while persisting os_hardening scan_jobs row",
        );
      }
    }

    try {
      const repo = getSocWorkspaceRepository();
      await repo.appendAuditLog({
        incidentId: incidentId ?? null,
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
    const message =
      error instanceof Error ? error.message : "Gagal menjalankan audit OS Hardening.";
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message, requestId } },
      { status: 500 },
    );
  }
}
