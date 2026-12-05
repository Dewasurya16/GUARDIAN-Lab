import { ACTIVE_CASE_STATUSES, type CaseRecord } from "@/features/cases/types";
import {
  summarizeScanJob,
  type ScanSeverity,
  type ScanSummaryModule,
} from "@/features/scan-history/summarize";
import type { IocVerdict, SecurityModule } from "@/lib/schemas/security";

export const COMMAND_RANGES = [7, 14, 30] as const;
export type CommandRange = (typeof COMMAND_RANGES)[number];

export const MAX_ORBIT_NODES = 40;

// Modules shown even with zero scans, so the module chart keeps a stable set of rows.
const TRACKED_MODULES: ScanSummaryModule[] = ["osint_phishing", "malware_scan", "web_security", "qr_phishing", "os_hardening"];

const DAY_KEY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" });
const DAY_MS = 24 * 60 * 60 * 1000;
const SEVERITY_RANK: Record<ScanSeverity, number> = { low: 0, medium: 1, high: 2, critical: 3 };

export interface CommandScanRow {
  module: string;
  payload: unknown;
  result: unknown;
  created_at: string;
  completed_at: string | null;
}

export interface DailySeverity {
  date: string;
  low: number;
  medium: number;
  high: number;
  critical: number;
  total: number;
}

export interface OrbitCase {
  id: string;
  code: string;
  title: string;
  severity: ScanSeverity;
  sourceModule: SecurityModule;
  indicator: string | null;
}

export interface CommandStats {
  range: { days: number; from: string; to: string };
  totals: { scans: number; dangerous: number; activeCases: number; criticalCases: number };
  /** The same-length period just before this one; null when the row cap may have cut it short. */
  previous: { scans: number; dangerous: number } | null;
  daily: DailySeverity[];
  modules: Array<{ module: ScanSummaryModule; count: number; dangerous: number }>;
  verdicts: Record<IocVerdict, number>;
  orbit: OrbitCase[];
  /** True when the scan query hit its row cap, so totals may be undercounted. */
  truncated: boolean;
}

/** Calendar day in WIB (Asia/Jakarta), as YYYY-MM-DD. */
export function wibDayKey(date: Date): string {
  return DAY_KEY.format(date);
}

export function buildCommandStats(input: {
  now: Date;
  days: number;
  scans: CommandScanRow[];
  cases: CaseRecord[];
  truncated: boolean;
}): CommandStats {
  const { now, days } = input;
  const dayKeys = Array.from({ length: days }, (_, i) => wibDayKey(new Date(now.getTime() - (days - 1 - i) * DAY_MS)));
  const daily = new Map<string, DailySeverity>(
    dayKeys.map((date) => [date, { date, low: 0, medium: 0, high: 0, critical: 0, total: 0 }]),
  );
  const modules = new Map<ScanSummaryModule, { count: number; dangerous: number }>(
    TRACKED_MODULES.map((module) => [module, { count: 0, dangerous: 0 }]),
  );
  const verdicts: Record<IocVerdict, number> = { malicious: 0, suspicious: 0, benign: 0, unknown: 0 };
  let scans = 0;
  let dangerous = 0;
  const previousKeys = new Set(Array.from({ length: days }, (_, i) => wibDayKey(new Date(now.getTime() - (days + i) * DAY_MS))));
  const previous = { scans: 0, dangerous: 0 };

  for (const row of input.scans) {
    const at = new Date(row.completed_at ?? row.created_at);
    if (Number.isNaN(at.getTime())) continue;
    const key = wibDayKey(at);
    const bucket = daily.get(key);
    if (!bucket) {
      if (previousKeys.has(key)) {
        const severity = summarizeScanJob({ module: row.module, payload: row.payload, result: row.result }).severity;
        previous.scans += 1;
        if (severity === "high" || severity === "critical") previous.dangerous += 1;
      }
      continue;
    }

    const summary = summarizeScanJob({ module: row.module, payload: row.payload, result: row.result });
    bucket[summary.severity] += 1;
    bucket.total += 1;
    const isDangerous = summary.severity === "high" || summary.severity === "critical";
    const moduleTotals = modules.get(summary.module) ?? { count: 0, dangerous: 0 };
    moduleTotals.count += 1;
    if (isDangerous) moduleTotals.dangerous += 1;
    modules.set(summary.module, moduleTotals);
    verdicts[summary.verdict] += 1;
    scans += 1;
    if (isDangerous) dangerous += 1;
  }

  const active = input.cases.filter((record) => ACTIVE_CASE_STATUSES.includes(record.status));
  const orbit = [...active]
    .sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || b.createdAt.localeCompare(a.createdAt))
    .slice(0, MAX_ORBIT_NODES)
    .map(({ id, code, title, severity, sourceModule, indicator }) => ({ id, code, title, severity, sourceModule, indicator }));

  return {
    range: { days, from: new Date(now.getTime() - (days - 1) * DAY_MS).toISOString(), to: now.toISOString() },
    totals: {
      scans,
      dangerous,
      activeCases: active.length,
      criticalCases: active.filter((record) => record.severity === "critical").length,
    },
    previous: input.truncated ? null : previous,
    daily: dayKeys.map((key) => daily.get(key)!),
    modules: [...modules].map(([module, totals]) => ({ module, ...totals })).sort((a, b) => b.count - a.count),
    verdicts,
    orbit,
    truncated: input.truncated,
  };
}
