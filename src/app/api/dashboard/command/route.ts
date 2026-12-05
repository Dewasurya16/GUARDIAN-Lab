import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCasesRepository } from "@/features/cases/repository";
import { buildCommandStats, type CommandScanRow } from "@/features/command-center/stats";
import { listSimulationScanJobs } from "@/features/soc-workspace/sim-store";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { internalErrorResponse } from "@/lib/http/api-responses";

export const runtime = "nodejs";

// The command page aggregates in memory; past this many rows totals are marked as truncated.
const MAX_SCAN_ROWS = 2000;
const SIM_SCAN_ROWS = 500;
const DAY_MS = 24 * 60 * 60 * 1000;

const QuerySchema = z.object({
  days: z.enum(["7", "14", "30"], { message: "Rentang waktu harus 7, 14, atau 30 hari." }).default("7").transform(Number),
});

async function loadScans(days: number): Promise<{ rows: CommandScanRow[]; truncated: boolean }> {
  if (!isSupabaseConfigured()) {
    if (process.env.NODE_ENV === "production") return { rows: [], truncated: false };
    const rows = listSimulationScanJobs({ limit: SIM_SCAN_ROWS }).map((job) => ({ ...job, payload: job.payload ?? null }));
    return { rows, truncated: rows.length >= SIM_SCAN_ROWS };
  }
  // One extra day so scans late in the first WIB day are still fetched; the stats drop anything outside the range.
  const since = new Date(Date.now() - (days + 1) * DAY_MS).toISOString();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("scan_jobs")
    .select("module, payload, result, created_at, completed_at")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(MAX_SCAN_ROWS);
  if (error) throw new Error(`scan_jobs: ${error.message}`);
  return { rows: data ?? [], truncated: (data?.length ?? 0) >= MAX_SCAN_ROWS };
}

export async function GET(request: Request) {
  const requestId = `req_${crypto.randomUUID()}`;
  const session = await getCurrentAnalystSession();
  if (session.status === "unauthenticated") {
    return NextResponse.json({ error: { code: "UNAUTHENTICATED", message: "Sesi tidak ditemukan.", requestId } }, { status: 401 });
  }
  if (session.status === "inactive") {
    return NextResponse.json({ error: { code: "ACCOUNT_INACTIVE", message: session.message, requestId } }, { status: 403 });
  }

  const query = QuerySchema.safeParse({ days: new URL(request.url).searchParams.get("days") || undefined });
  if (!query.success) {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: query.error.issues[0]?.message ?? "Rentang waktu tidak valid.", requestId } },
      { status: 422 },
    );
  }

  try {
    const repo = getCasesRepository();
    const [scans, open, investigating] = await Promise.all([
      loadScans(query.data.days),
      repo.list({ status: "open", limit: 100 }),
      repo.list({ status: "investigating", limit: 100 }),
    ]);
    const data = buildCommandStats({
      now: new Date(),
      days: query.data.days,
      scans: scans.rows,
      cases: [...open, ...investigating],
      truncated: scans.truncated,
    });
    return NextResponse.json({ requestId, data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return internalErrorResponse(requestId, error, {
      route: "/api/dashboard/command",
      publicMessage: "Data pusat komando gagal dimuat. Coba lagi.",
    });
  }
}
