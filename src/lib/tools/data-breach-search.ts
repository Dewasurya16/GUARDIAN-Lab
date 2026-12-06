import crypto from "node:crypto";
import { DEMO_DOMAIN, demoRows } from "@/features/data-breach/demo";
import { isAllowedDomain, isOrganisationDomain, normalizeDomainInput, parseAllowedDomains } from "@/features/data-breach/domain";
import { readBreachRows, readStealerRows } from "@/features/data-breach/normalize";
import { buildBreachReport } from "@/features/data-breach/report";
import type { BreachReport, BreachSearchMode, SourceResult } from "@/features/data-breach/types";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { recordCompletedScanJob } from "@/features/soc-workspace/scan-history";
import type { AnalystRole } from "@/lib/db/database.types";
import { createChildLogger } from "@/lib/logger";
import { fetchInfostealerExposure } from "@/lib/tools/lunar-infostealer";
import { fetchDomainLeaks } from "@/lib/tools/osintcat-breach";

/**
 * Data Breach search shared by the web module and the Telegram bot. Lunar returns aggregate exposure
 * counts; OsintCat findings are masked by buildBreachReport. The audit log keeps counts, never accounts.
 * Both channels count against the same per-user limit.
 */

export const BREACH_SEARCH_LIMIT = 3;
export const BREACH_SEARCH_WINDOW_MS = 10 * 60_000;
const limits = new Map<string, { count: number; resetAt: number }>();

/** Tests only. */
export function resetBreachSearchLimits(): void {
  limits.clear();
}

export interface BreachSearchInput {
  domain: string;
  demo?: boolean;
  mode: BreachSearchMode;
  userId: string;
  role: AnalystRole;
  channel?: "web" | "telegram";
  /** Scan history job id; the web route passes its request id. */
  requestId?: string;
}

export type BreachSearchResult =
  | { status: "ok"; report: BreachReport }
  | { status: "invalid_domain" }
  | { status: "limited"; retryAfterSeconds: number };

/** The mode the web module selects first: OsintCat when its key is set, otherwise Lunar. */
export function defaultBreachMode(): BreachSearchMode {
  return process.env.OSINTCAT_API_KEY?.trim() ? "osintcat" : "lunar";
}

const sourceSummary = (sources: SourceResult[]) => sources.map(s => ({ id: s.id, status: s.status, records: s.records, unreadable: s.unreadable ?? 0 }));

/** Normalizes both sources and builds the masked report; unread rows are counted per source. */
function reportFrom(domain: string, demo: boolean, sources: SourceResult[], breachRows: unknown[], stealerRows: unknown[], capped: boolean): BreachReport {
  const breach = readBreachRows(breachRows, domain), stealer = readStealerRows(stealerRows, domain);
  return buildBreachReport({ domain, demo, sources, records: [...breach.records, ...stealer.records], capped,
    unreadable: { breach_db: breach.unreadable, stealer_logs: stealer.unreadable } });
}

export async function searchDataBreach(input: BreachSearchInput): Promise<BreachSearchResult> {
  let report: BreachReport;
  let listed: boolean | undefined;
  if (input.demo) {
    const rows = demoRows();
    const sources: SourceResult[] = [
      { id: "breach_db", status: "berhasil", message: "Data contoh.", records: rows.breach.length },
      { id: "stealer_logs", status: "berhasil", message: "Data contoh.", records: rows.stealer.length },
    ];
    report = reportFrom(DEMO_DOMAIN, true, sources, rows.breach, rows.stealer, false);
  } else {
    const domain = normalizeDomainInput(input.domain);
    if (!domain || !isOrganisationDomain(domain)) return { status: "invalid_domain" };
    // Record whether the queried organisation domain is listed in BREACH_DOMAINS for audit visibility.
    listed = isAllowedDomain(domain, parseAllowedDomains(process.env.BREACH_DOMAINS));

    const now = Date.now();
    const previous = limits.get(input.userId);
    const limit = previous && previous.resetAt > now ? previous : { count: 0, resetAt: now + BREACH_SEARCH_WINDOW_MS };
    if (limit.count >= BREACH_SEARCH_LIMIT) return { status: "limited", retryAfterSeconds: Math.ceil((limit.resetAt - now) / 1000) };
    if (limits.size >= 1024) for (const [id, entry] of limits) if (entry.resetAt <= now) limits.delete(id);
    limit.count++;
    limits.set(input.userId, limit);

    if (input.mode === "lunar") {
      const exposure = await fetchInfostealerExposure(domain);
      report = buildBreachReport({ domain, demo: false, sources: [exposure], records: [], capped: false });
      if (exposure.records > 0) {
        report.generalActions.push("Periksa telemetri endpoint dan log autentikasi instansi untuk memvalidasi indikasi paparan infostealer.");
      }
    } else {
      const leaks = await fetchDomainLeaks(domain, { apiKey: process.env.OSINTCAT_API_KEY?.trim() });
      report = reportFrom(domain, false, leaks.sources, leaks.breachRows, leaks.stealerRows, leaks.capped);
    }
  }

  await recordCompletedScanJob({
    module: "osint_phishing",
    queueName: "guardians-data-breach",
    jobId: input.requestId ?? `${input.channel ?? "web"}_${crypto.randomUUID()}`,
    requestedBy: input.userId,
    payload: { scanType: "data_breach", domain: report.domain, mode: input.mode, demo: report.demo },
    result: { module: "osint_phishing", breachReport: report },
    autoFile: false,
  });

  try {
    await getSocWorkspaceRepository().appendAuditLog({
      actorId: input.userId, actorType: "user", action: "data_breach_search_executed", resourceType: "breach_domain", resourceId: report.domain,
      dataClassification: "internal_sensitive", modelProvider: "deterministic", modelName: "data-breach-v1",
      metadata: {
        actorRole: input.role, demo: report.demo, ...(listed === undefined ? {} : { listed, mode: input.mode }), reportId: report.id,
        accounts: report.findings.length, counts: report.counts, complete: report.complete, capped: report.capped, sources: sourceSummary(report.sources),
        ...(input.channel && input.channel !== "web" ? { channel: input.channel } : {}),
      },
    });
  } catch {
    createChildLogger({ module: "data-breach-search" }).warn("Data breach audit storage unavailable");
    report.conclusion += " Pencarian selesai, tetapi audit belum tersimpan; hubungi Admin SOC.";
  }
  return { status: "ok", report };
}
