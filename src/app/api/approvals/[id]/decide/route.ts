import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import {
  ApprovalConflictError,
  ApprovalNotFoundError,
  DecideApprovalInputSchema,
  ValidationDomainError,
} from "@/features/soc-workspace/types";
import { getCurrentAnalystSession, toVerifiedActor } from "@/lib/auth/session";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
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
    const { id } = await context.params;
    const rawBody: unknown = await request.json();
    const parsed = DecideApprovalInputSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: parsed.error.issues[0]?.message ?? "Payload keputusan tidak valid.",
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

    const repo = getSocWorkspaceRepository();
    // Actor identity is strictly derived from the verified server session, never from client body.
    const updated = await repo.decideApproval(
      id,
      parsed.data,
      toVerifiedActor(sessionCheck.session),
    );

    return NextResponse.json({ requestId, data: updated }, { status: 200 });
  } catch (error) {
    if (error instanceof ApprovalConflictError) {
      return NextResponse.json(
        { error: { code: "APPROVAL_CONFLICT", message: error.message, requestId } },
        { status: 409 },
      );
    }
    if (error instanceof ApprovalNotFoundError) {
      return NextResponse.json(
        { error: { code: "APPROVAL_NOT_FOUND", message: error.message, requestId } },
        { status: 404 },
      );
    }
    if (error instanceof ValidationDomainError) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: error.message, requestId } },
        { status: 422 },
      );
    }
    const message = error instanceof Error ? error.message : "Gagal memproses keputusan HITL.";
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message, requestId } },
      { status: 500 },
    );
  }
}
