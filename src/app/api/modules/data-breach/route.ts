import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { DEMO_DOMAIN, demoRows } from "@/features/data-breach/demo";
import { isAllowedDomain, isOrganisationDomain, normalizeDomainInput, parseAllowedDomains } from "@/features/data-breach/domain";
import { readBreachRows, readStealerRows } from "@/features/data-breach/normalize";
import { buildBreachReport } from "@/features/data-breach/report";
import type { BreachReport, SourceResult } from "@/features/data-breach/types";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { createChildLogger } from "@/lib/logger";
import { fetchDomainLeaks } from "@/lib/tools/osintcat-breach";
import { checkAnalyst, errorResponse } from "./access";

export const runtime = "nodejs";

/**
 * Data Breach search. Only the institution's domains (BREACH_DOMAINS) are searched; results are masked
 * by buildBreachReport before they leave the server, and the audit log keeps counts, never accounts.
 */

const RequestSchema = z.object({
  domain: z.string().trim().max(253).default(""),
  demo: z.boolean().default(false),
});
const LIMIT = 3;
const WINDOW_MS = 10 * 60_000;
const limits = new Map<string, { count: number; resetAt: number }>();

async function audit(entry: { actorId: string; action: string; domain: string; metadata: Record<string, unknown> }) {
  await getSocWorkspaceRepository().appendAuditLog({
    actorId: entry.actorId, actorType: "user", action: entry.action, resourceType: "breach_domain", resourceId: entry.domain,
    dataClassification: "internal_sensitive", modelProvider: "deterministic", modelName: "data-breach-v1", metadata: entry.metadata,
  });
}

const sourceSummary = (sources: SourceResult[]) => sources.map(s => ({ id: s.id, status: s.status, records: s.records, unreadable: s.unreadable ?? 0 }));

/** Normalizes both sources and builds the masked report; unread rows are counted per source. */
function reportFrom(domain: string, demo: boolean, sources: SourceResult[], breachRows: unknown[], stealerRows: unknown[], capped: boolean): BreachReport {
  const breach = readBreachRows(breachRows, domain), stealer = readStealerRows(stealerRows, domain);
  return buildBreachReport({ domain, demo, sources, records: [...breach.records, ...stealer.records], capped,
    unreadable: { breach_db: breach.unreadable, stealer_logs: stealer.unreadable } });
}

export async function POST(request: Request) {
  const requestId = `req_${crypto.randomUUID()}`;
  const access = await checkAnalyst(request, requestId);
  if ("response" in access) return access.response;
  const { session } = access;

  try {
    let raw: unknown;
    try { raw = await request.json(); } catch { return errorResponse(422, "VALIDATION_ERROR", "Data harus berupa JSON yang valid.", requestId); }
    const parsed = RequestSchema.safeParse(raw);
    if (!parsed.success) return errorResponse(422, "VALIDATION_ERROR", "Input pencarian tidak valid.", requestId);

    let report: BreachReport;
    let listed: boolean | undefined;
    if (parsed.data.demo) {
      const rows = demoRows();
      const sources: SourceResult[] = [
        { id: "breach_db", status: "berhasil", message: "Data contoh.", records: rows.breach.length },
        { id: "stealer_logs", status: "berhasil", message: "Data contoh.", records: rows.stealer.length },
      ];
      report = reportFrom(DEMO_DOMAIN, true, sources, rows.breach, rows.stealer, false);
    } else {
      const domain = normalizeDomainInput(parsed.data.domain);
      if (!domain || !isOrganisationDomain(domain)) {
        return errorResponse(422, "VALIDATION_ERROR", "Masukkan domain instansi yang valid, misalnya instansi.go.id (bukan akhiran umum seperti go.id).", requestId);
      }
      // A SOC Analyst is held to BREACH_DOMAINS; an Admin SOC may search any organisation's domain.
      listed = isAllowedDomain(domain, parseAllowedDomains(process.env.BREACH_DOMAINS));
      if (!listed && session.role !== "admin") {
        try { await audit({ actorId: session.userId, action: "data_breach_search_refused", domain, metadata: { actorRole: session.role, reason: "domain_not_allowed" } }); }
        catch { createChildLogger({ route: "/api/modules/data-breach", requestId }).warn("Data breach audit storage unavailable"); }
        return errorResponse(403, "DOMAIN_NOT_ALLOWED", "Domain ini tidak terdaftar sebagai domain instansi. Minta Admin SOC menjalankan pencarian ini atau menambahkannya ke BREACH_DOMAINS.", requestId);
      }

      const now = Date.now();
      const previous = limits.get(session.userId);
      const limit = previous && previous.resetAt > now ? previous : { count: 0, resetAt: now + WINDOW_MS };
      if (limit.count >= LIMIT) {
        return errorResponse(429, "RATE_LIMITED", "Maksimal tiga pencarian per 10 menit, untuk menjaga kuota OsintCat. Coba lagi nanti.", requestId,
          { "Retry-After": String(Math.ceil((limit.resetAt - now) / 1000)) });
      }
      if (limits.size >= 1024) for (const [id, entry] of limits) if (entry.resetAt <= now) limits.delete(id);
      limit.count++;
      limits.set(session.userId, limit);

      const leaks = await fetchDomainLeaks(domain, { apiKey: process.env.OSINTCAT_API_KEY });
      report = reportFrom(domain, false, leaks.sources, leaks.breachRows, leaks.stealerRows, leaks.capped);
    }

    try {
      await audit({ actorId: session.userId, action: "data_breach_search_executed", domain: report.domain, metadata: {
        actorRole: session.role, demo: report.demo, ...(listed === undefined ? {} : { listed }), reportId: report.id, accounts: report.findings.length, counts: report.counts,
        complete: report.complete, capped: report.capped, sources: sourceSummary(report.sources),
      } });
    } catch {
      createChildLogger({ route: "/api/modules/data-breach", requestId }).warn("Data breach audit storage unavailable");
      report.conclusion += " Pencarian selesai, tetapi audit belum tersimpan; hubungi Admin SOC.";
    }
    return NextResponse.json({ requestId, data: report }, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch {
    return errorResponse(500, "INTERNAL_ERROR", "Gagal mencari kebocoran data. Coba lagi atau hubungi Admin SOC dengan ID permintaan.", requestId);
  }
}
