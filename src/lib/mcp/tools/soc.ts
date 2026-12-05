import { z } from "zod";
import { getServiceSocWorkspaceRepository, getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { getJob } from "../jobs";
import { defineTool, type ToolContext } from "../registry";

/** Voice runs inside the analyst request (session + RLS); MCP tokens and Telegram use the service reader. */
const repo = (ctx: ToolContext) => (ctx.entry === "voice" ? getSocWorkspaceRepository() : getServiceSocWorkspaceRepository());

/** SOC workspace tools (read-only) and job status. Chat channels (Telegram) show `text`, voice reads `spoken`. */

const count = (n: number, noun: string) => `${n} ${noun}`;

export const socOverview = defineTool({
  name: "soc_overview", title: "Ringkasan SOC",
  description: "Ringkasan workspace SOC: jumlah scan 7 hari terakhir dan jumlah catatan log audit.",
  input: {},
  risk: 0,
  async run(_args, ctx) {
    const m = await repo(ctx).getOverviewMetrics();
    return {
      spoken: `${count(m.scansLast7Days, "scan")} dalam 7 hari terakhir dan ${count(m.totalAuditLogs, "catatan audit")}.`,
      text: ["Ringkasan SOC", `Scan 7 hari terakhir: ${m.scansLast7Days}`, `Catatan audit: ${m.totalAuditLogs}`,
        ...(m.isSimulationMode ? ["(Mode simulasi)"] : [])].join("\n"),
      data: { scansLast7Days: m.scansLast7Days, totalAuditLogs: m.totalAuditLogs },
      href: "/dashboard",
    };
  },
});

export const auditLogsSearch = defineTool({
  name: "audit_logs_search", title: "Cari log audit",
  description: "Cari log audit aktivitas analis, pemindaian, dan penggunaan AI. Khusus Admin SOC.",
  input: { search: z.string().max(100).nullable().default(null), limit: z.number().int().min(1).max(20).default(5) },
  risk: 0, adminOnly: true,
  async run({ search, limit }, ctx) {
    const logs = await repo(ctx).listAuditLogs(search ? { search } : {});
    return {
      spoken: logs.length ? `${count(logs.length, "catatan audit")} ditemukan. Terbaru: ${logs.slice(0, 3).map(l => l.action.replace(/_/g, " ")).join("; ")}.` : "Tidak ada catatan audit yang cocok.",
      text: logs.length ? [`${count(logs.length, "catatan audit")}. Terbaru:`,
        ...logs.slice(0, limit).map(l => `• ${l.createdAt.slice(0, 16).replace("T", " ")} · ${l.action.replace(/_/g, " ")} (${l.actorType}, ${l.resourceType})`)].join("\n") : "Tidak ada catatan audit yang cocok.",
      data: { total: logs.length, logs: logs.slice(0, limit).map(l => ({ id: l.id, action: l.action, actorType: l.actorType, resourceType: l.resourceType, createdAt: l.createdAt })) },
      href: "/dashboard/audit-logs",
    };
  },
});

export const jobsStatus = defineTool({
  name: "jobs_status", title: "Status proses",
  description: "Status dan hasil proses latar (mis. penelusuran OSINT identitas) berdasarkan job id.",
  input: { job_id: z.string().regex(/^job_[A-Za-z0-9_-]{6,40}$/) },
  risk: 0,
  async run({ job_id }, ctx) {
    const job = getJob(ctx.userId, job_id);
    if (!job) return { spoken: "Proses itu tidak ditemukan atau sudah kedaluwarsa." };
    if (job.status === "running") return { spoken: "Proses masih berjalan.", data: { status: job.status, startedAt: new Date(job.startedAt).toISOString() } };
    if (job.status === "failed") return { spoken: job.error ?? "Proses gagal.", data: { status: job.status } };
    return { spoken: job.result!.spoken, text: job.result!.text, data: { status: job.status, result: job.result!.data ?? null } };
  },
});

export const SOC_TOOLS = [socOverview, auditLogsSearch, jobsStatus];
