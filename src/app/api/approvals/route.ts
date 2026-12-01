import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { ApprovalStatusSchema } from "@/lib/schemas/security";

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
    const rawStatus = url.searchParams.get("status") ?? undefined;
    const statusParsed = rawStatus ? ApprovalStatusSchema.safeParse(rawStatus) : null;

    const repo = getSocWorkspaceRepository();
    const approvals = await repo.listApprovals(
      statusParsed?.success ? statusParsed.data : undefined,
    );

    return NextResponse.json(
      { requestId, isSimulationMode: repo.isSimulationMode, data: approvals },
      { status: 200 },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal memuat persetujuan HITL.";
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message, requestId } },
      { status: 500 },
    );
  }
}
