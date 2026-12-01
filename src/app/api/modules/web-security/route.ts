import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import {
  WebSecurityScanInputSchema,
  runWebSecurityScan,
} from "@/lib/tools/web-security";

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
    const parsed = WebSecurityScanInputSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: parsed.error.issues[0]?.message ?? "URL target tidak valid.",
            requestId,
          },
        },
        { status: 422 },
      );
    }

    const report = await runWebSecurityScan(parsed.data);

    const repo = getSocWorkspaceRepository();
    await repo.appendAuditLog({
      incidentId: null,
      actorId: sessionCheck.session.userId,
      actorType: "user",
      action: "web_security_scan_completed",
      resourceType: "web_security",
      resourceId: report.targetUrl,
      dataClassification: "public_ioc",
      modelProvider: null,
      modelName: null,
      metadata: {
        securityScore: report.securityScore,
        grade: report.grade,
        httpStatus: report.httpStatus,
        sourcesUsed: report.sourcesUsed,
      },
    });

    return NextResponse.json({ requestId, data: report }, { status: 200 });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal menjalankan web security scan.";
    const isSsrf = message.startsWith("SSRF Guard:");
    return NextResponse.json(
      {
        error: {
          code: isSsrf ? "SSRF_BLOCKED" : "INTERNAL_ERROR",
          message,
          requestId,
        },
      },
      { status: isSsrf ? 400 : 500 },
    );
  }
}
