import { z } from "zod";
import { getCasesRepository } from "@/features/cases/repository";
import { buildCommandStats, type CommandScanRow, type CommandStats } from "@/features/command-center/stats";
import { listSimulationScanJobs } from "@/features/soc-workspace/sim-store";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";

// The command page aggregates in memory; past this many rows totals are marked as truncated.
const MAX_SCAN_ROWS = 2000;
const SIM_SCAN_ROWS = 500;
const DAY_MS = 24 * 60 * 60 * 1000;

/** `?days=` of the dashboard routes. */
export const CommandQuerySchema = z.object({
  days: z.enum(["7", "14", "30"], { message: "Rentang waktu harus 7, 14, atau 30 hari." }).default("7").transform(Number),
});

/**
 * "session" reads as the signed-in analyst (RLS applies). "service" is for callers without a browser session,
 * the Telegram bot and MCP tokens, which authenticate on their own before calling this.
 */
export type StatsReader = "session" | "service";

async function loadScans(days: number, reader: StatsReader): Promise<{ rows: CommandScanRow[]; truncated: boolean }> {
  if (!isSupabaseConfigured()) {
    if (process.env.NODE_ENV === "production") return { rows: [], truncated: false };
    const rows = listSimulationScanJobs({ limit: SIM_SCAN_ROWS }).map((job) => ({ ...job, payload: job.payload ?? null }));
    return { rows, truncated: rows.length >= SIM_SCAN_ROWS };
  }
  // Two periods (this one and the previous one for comparison) plus one day, so scans late in the first WIB day
  // are still fetched; the stats drop anything outside both windows.
  const since = new Date(Date.now() - (days * 2 + 1) * DAY_MS).toISOString();
  const supabase = reader === "service" ? createSupabaseAdminClient() : await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("scan_jobs")
    .select("module, payload, result, created_at, completed_at")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(MAX_SCAN_ROWS);
  if (error) throw new Error(`scan_jobs: ${error.message}`);
  return { rows: data ?? [], truncated: (data?.length ?? 0) >= MAX_SCAN_ROWS };
}

/**
 * Builds the dashboard stats for the last `days` days; shared by the stats route and the AI briefing route.
 * Totals are team-wide on purpose (role-access spec, Q2), so signed-in callers use the "service" reader
 * once RLS limits analysts to their own scans. `orbitVisibleTo` keeps the named-case list to cases
 * that analyst may open; counts never name a case.
 */
export async function loadCommandStats(days: number, reader: StatsReader = "session", orbitVisibleTo?: string): Promise<CommandStats> {
  const repo = getCasesRepository();
  const [scans, open, investigating] = await Promise.all([
    loadScans(days, reader),
    repo.list({ status: "open", limit: 100 }),
    repo.list({ status: "investigating", limit: 100 }),
  ]);
  const stats = buildCommandStats({
    now: new Date(),
    days,
    scans: scans.rows,
    cases: [...open, ...investigating],
    truncated: scans.truncated,
  });
  if (!orbitVisibleTo) return stats;
  const visible = await repo.list({ limit: 500, visibleTo: orbitVisibleTo });
  const visibleIds = new Set(visible.map((record) => record.id));
  return { ...stats, orbit: stats.orbit.filter((item) => visibleIds.has(item.id)) };
}
