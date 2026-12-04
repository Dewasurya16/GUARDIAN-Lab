import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { normalizeDomain } from "@/features/qr-phishing/lookalike";
import {
  addOfficialDomain,
  DomainTableMissingError,
  listOfficialDomains,
  removeOfficialDomain,
} from "@/features/qr-phishing/official-domain-store";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { getCurrentAnalystSession, type AnalystSession } from "@/lib/auth/session";
import { internalErrorResponse } from "@/lib/http/api-responses";
import { readJsonBody } from "@/lib/http/read-json-body";
import { createChildLogger } from "@/lib/logger";

export const runtime = "nodejs";

const ROUTE = "/api/modules/qr-phising/domains";
const routeLogger = createChildLogger({ route: ROUTE });
const DomainSchema = z.object({ domain: z.string().trim().min(1).max(253) });

function errorResponse(requestId: string, status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message, requestId } }, { status });
}

async function handle(
  run: (session: AnalystSession, requestId: string) => Promise<NextResponse>,
): Promise<NextResponse> {
  const requestId = `req_${crypto.randomUUID()}`;
  try {
    const check = await getCurrentAnalystSession();
    if (check.status === "unauthenticated") {
      return errorResponse(requestId, 401, "UNAUTHENTICATED", "Sesi tidak ditemukan.");
    }
    if (check.status === "inactive") {
      return errorResponse(requestId, 403, "ACCOUNT_INACTIVE", check.message);
    }
    return await run(check.session, requestId);
  } catch (error) {
    if (error instanceof DomainTableMissingError) {
      return errorResponse(requestId, 503, "MIGRATION_REQUIRED", error.message);
    }
    return internalErrorResponse(requestId, error, {
      route: ROUTE,
      publicMessage: "Daftar domain resmi gagal diproses.",
    });
  }
}

async function audit(session: AnalystSession, requestId: string, action: string, domain: string) {
  try {
    await getSocWorkspaceRepository().appendAuditLog({
      actorId: session.userId,
      actorType: "user",
      action,
      resourceType: "qr_official_domain",
      resourceId: domain,
      dataClassification: "public_ioc",
      modelProvider: null,
      modelName: null,
      metadata: { actorRole: session.role },
    });
  } catch (error) {
    routeLogger.warn(
      { requestId, errorMessage: error instanceof Error ? error.message : String(error) },
      "Audit log write failed for official domain change",
    );
  }
}

async function readDomain(
  request: Request,
  requestId: string,
): Promise<{ ok: true; domain: string } | { ok: false; response: NextResponse }> {
  const body = await readJsonBody(request, requestId);
  if (!body.ok) return body;
  const parsed = DomainSchema.safeParse(body.value);
  const domain = parsed.success ? normalizeDomain(parsed.data.domain) : null;
  return domain
    ? { ok: true, domain }
    : { ok: false, response: errorResponse(requestId, 422, "VALIDATION_ERROR", "Domain tidak valid.") };
}

export async function GET() {
  return handle(async (session, requestId) => {
    const rows = await listOfficialDomains();
    return NextResponse.json({
      requestId,
      data: rows.map((row) => ({
        domain: row.domain,
        canRemove: session.role === "admin" || row.addedBy === session.userId,
      })),
    });
  });
}

export async function POST(request: Request) {
  return handle(async (session, requestId) => {
    const input = await readDomain(request, requestId);
    if (!input.ok) return input.response;
    await addOfficialDomain(input.domain, session.userId);
    await audit(session, requestId, "qr_official_domain_added", input.domain);
    return NextResponse.json({ requestId, data: { domain: input.domain } });
  });
}

export async function DELETE(request: Request) {
  return handle(async (session, requestId) => {
    const input = await readDomain(request, requestId);
    if (!input.ok) return input.response;
    if (!(await removeOfficialDomain(input.domain))) {
      return errorResponse(
        requestId,
        403,
        "FORBIDDEN",
        "Hanya penambah atau admin yang bisa menghapus domain ini.",
      );
    }
    await audit(session, requestId, "qr_official_domain_removed", input.domain);
    return NextResponse.json({ requestId, data: { domain: input.domain } });
  });
}
