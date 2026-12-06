import { NextResponse } from "next/server";
import { getCasesRepository } from "@/features/cases/repository";
import { CaseIdSchema, UpdateCaseBodySchema } from "@/features/cases/schemas";
import { CaseNotFoundError, CaseTransitionError, allowedNextStatuses } from "@/features/cases/types";
import { errorResponse, guardCasesRequest, serverError } from "../guard";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

const notFound = (requestId: string) => errorResponse(requestId, 404, "CASE_NOT_FOUND", "Kasus tidak ditemukan.");

/** A case outside the analyst's scope answers exactly like a missing one, so ids cannot be probed. */
async function canSee(visibleTo: string | undefined, caseId: string): Promise<boolean> {
  return !visibleTo || getCasesRepository().isVisibleTo(caseId, visibleTo);
}

export async function GET(request: Request, context: RouteContext) {
  const guard = await guardCasesRequest(request, { write: false });
  if (guard.error) return guard.error;

  const id = CaseIdSchema.safeParse((await context.params).id);
  if (!id.success) return notFound(guard.requestId);

  try {
    if (!(await canSee(guard.visibleTo, id.data))) return notFound(guard.requestId);
    const detail = await getCasesRepository().get(id.data);
    if (!detail) return notFound(guard.requestId);
    return NextResponse.json(
      { requestId: guard.requestId, data: { ...detail, allowedNext: allowedNextStatuses(detail.case.status) } },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return serverError(guard.requestId, error, "Failed to load case");
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const guard = await guardCasesRequest(request, { write: true });
  if (guard.error) return guard.error;

  const id = CaseIdSchema.safeParse((await context.params).id);
  if (!id.success) return notFound(guard.requestId);

  const body = UpdateCaseBodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return errorResponse(guard.requestId, 422, "VALIDATION_ERROR", body.error.issues[0]?.message ?? "Perubahan status tidak valid.");
  }

  try {
    if (!(await canSee(guard.visibleTo, id.data))) return notFound(guard.requestId);
    const updated = await getCasesRepository().updateStatus(id.data, body.data.status, body.data.note || null, guard.userId);
    return NextResponse.json({ requestId: guard.requestId, data: updated });
  } catch (error) {
    if (error instanceof CaseNotFoundError) return notFound(guard.requestId);
    if (error instanceof CaseTransitionError) {
      return errorResponse(guard.requestId, 409, "INVALID_TRANSITION", "Status kasus sudah berubah atau tidak bisa dipindah ke status itu. Muat ulang halaman.");
    }
    return serverError(guard.requestId, error, "Failed to update case status");
  }
}
