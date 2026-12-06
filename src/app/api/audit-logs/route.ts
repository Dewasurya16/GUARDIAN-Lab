import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { accessScope } from "@/lib/auth/access";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import {
  AuditActorTypeSchema,
  DataClassificationSchema,
} from "@/lib/schemas/security";
import { internalErrorResponse } from "@/lib/http/api-responses";

export const runtime = "nodejs";

export async function GET(request: Request) {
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
    const url = new URL(request.url);
    const rawClassification = url.searchParams.get("classification") ?? undefined;
    const rawActorType = url.searchParams.get("actorType") ?? undefined;
    const search = url.searchParams.get("search")?.trim() || undefined;

    const classParsed = rawClassification
      ? DataClassificationSchema.safeParse(rawClassification)
      : null;
    const actorParsed = rawActorType
      ? AuditActorTypeSchema.safeParse(rawActorType)
      : null;

    const scope = accessScope(sessionCheck.session, url.searchParams.get("user"));
    const repo = getSocWorkspaceRepository();
    const logs = await repo.listAuditLogs({
      classification: classParsed?.success ? classParsed.data : undefined,
      actorType: actorParsed?.success ? actorParsed.data : undefined,
      search,
      actorId: scope.kind === "own" ? scope.userId : undefined,
    });

    return NextResponse.json(
      { requestId, isSimulationMode: repo.isSimulationMode, scope: scope.kind, data: logs },
      { status: 200 },
    );
  } catch (error) {
    return internalErrorResponse(requestId, error, {
      route: "/api/audit-logs",
      publicMessage: "Log audit gagal dimuat. Coba lagi.",
    });
  }
}
