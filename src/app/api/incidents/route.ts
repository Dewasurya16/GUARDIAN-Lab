import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import {
  CreateIncidentInputSchema,
  ValidationDomainError,
} from "@/features/soc-workspace/types";
import { getCurrentAnalystSession, toVerifiedActor } from "@/lib/auth/session";
import {
  DataClassificationSchema,
  IncidentStatusSchema,
} from "@/lib/schemas/security";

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
    const rawClassification = url.searchParams.get("classification") ?? undefined;
    const search = url.searchParams.get("search")?.trim() || undefined;

    const statusParsed = rawStatus ? IncidentStatusSchema.safeParse(rawStatus) : null;
    const classParsed = rawClassification
      ? DataClassificationSchema.safeParse(rawClassification)
      : null;

    const repo = getSocWorkspaceRepository();
    const incidents = await repo.listIncidents({
      status: statusParsed?.success ? statusParsed.data : undefined,
      classification: classParsed?.success ? classParsed.data : undefined,
      search,
    });

    return NextResponse.json(
      { requestId, isSimulationMode: repo.isSimulationMode, data: incidents },
      { status: 200 },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal memuat insiden.";
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message, requestId } },
      { status: 500 },
    );
  }
}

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
    const parsed = CreateIncidentInputSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: parsed.error.issues[0]?.message ?? "Payload insiden tidak valid.",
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
    const created = await repo.createIncident(
      parsed.data,
      toVerifiedActor(sessionCheck.session),
    );

    return NextResponse.json({ requestId, data: created }, { status: 201 });
  } catch (error) {
    if (error instanceof ValidationDomainError) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: error.message, requestId } },
        { status: 422 },
      );
    }
    const message = error instanceof Error ? error.message : "Gagal membuat insiden.";
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message, requestId } },
      { status: 500 },
    );
  }
}
