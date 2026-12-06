import { NextResponse } from "next/server";
import { fileFinding } from "@/features/cases/file-finding";
import { getCasesRepository } from "@/features/cases/repository";
import { CaseListQuerySchema, CreateCaseBodySchema } from "@/features/cases/schemas";
import { errorResponse, guardCasesRequest, serverError } from "./guard";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const guard = await guardCasesRequest(request, { write: false });
  if (guard.error) return guard.error;

  const url = new URL(request.url);
  const query = CaseListQuerySchema.safeParse({
    status: url.searchParams.get("status") || undefined,
    limit: url.searchParams.get("limit") || undefined,
  });
  if (!query.success) {
    return errorResponse(guard.requestId, 422, "VALIDATION_ERROR", query.error.issues[0]?.message ?? "Filter kasus tidak valid.");
  }

  try {
    const data = await getCasesRepository().list({ ...query.data, visibleTo: guard.visibleTo });
    return NextResponse.json({ requestId: guard.requestId, data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return serverError(guard.requestId, error, "Failed to list cases");
  }
}

export async function POST(request: Request) {
  const guard = await guardCasesRequest(request, { write: true });
  if (guard.error) return guard.error;

  const body = CreateCaseBodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return errorResponse(guard.requestId, 422, "VALIDATION_ERROR", body.error.issues[0]?.message ?? "Data kasus tidak valid.");
  }

  try {
    const repo = getCasesRepository();
    const scan = await repo.findScan(body.data.scanJobId);
    // An analyst may only file their own scans; someone else's scan id answers as not found.
    if (!scan || (guard.visibleTo && scan.requestedBy !== guard.visibleTo)) {
      return errorResponse(guard.requestId, 404, "SCAN_NOT_FOUND", "Hasil scan tidak ditemukan.");
    }
    if (scan.caseId) {
      return errorResponse(guard.requestId, 409, "ALREADY_FILED", "Hasil scan ini sudah masuk kasus.", { caseId: scan.caseId });
    }

    const filed = await fileFinding({ scanJobId: scan.id, summary: scan.summary, actorId: guard.userId, manual: true }, repo);
    return NextResponse.json({ requestId: guard.requestId, data: filed }, { status: filed?.created ? 201 : 200 });
  } catch (error) {
    return serverError(guard.requestId, error, "Failed to file scan as case");
  }
}
