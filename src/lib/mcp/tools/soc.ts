import { z } from "zod";
import { getServiceSocWorkspaceRepository, getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { getJob } from "../jobs";
import { defineTool, type ToolContext } from "../registry";

/** Voice runs inside the analyst request (session + RLS); MCP tokens and Telegram use the service reader. */
const repo = (ctx: ToolContext) => (ctx.entry === "voice" ? getSocWorkspaceRepository() : getServiceSocWorkspaceRepository());

/** SOC workspace tools (read-only) and job status. HITL decisions are deliberately not exposed. */

const SEVERITY: Record<string, string> = { low: "rendah", medium: "sedang", high: "tinggi", critical: "kritis" };
const STATUS: Record<string, string> = { open: "terbuka", triaging: "triase", investigating: "diselidiki", awaiting_approval: "menunggu persetujuan", contained: "terkendali", resolved: "selesai", false_positive: "positif palsu" };
const count = (n: number, noun: string) => `${n} ${noun}`;

export const incidentsList = defineTool({
  name: "incidents_list", title: "Daftar insiden",
  description: "Daftar insiden keamanan terbaru, bisa disaring status dan kata kunci.",
  input: {
    status: z.enum(["open", "triaging", "investigating", "awaiting_approval", "contained", "resolved", "false_positive"]).nullable().default(null),
    search: z.string().max(100).nullable().default(null), limit: z.number().int().min(1).max(10).default(5),
  },
  risk: 0,
  async run({ status, search, limit }, ctx) {
    const all = await repo(ctx).listIncidents({ ...(status ? { status } : {}), ...(search ? { search } : {}) });
    const top = all.slice(0, limit);
    const critical = all.filter(i => i.severity === "critical" || i.severity === "high").length;
    return {
      spoken: all.length ? `Ada ${count(all.length, "insiden")}${status ? ` berstatus ${STATUS[status]}` : ""}, ${critical} tingkat tinggi atau kritis. Teratas: ${top.slice(0, 3).map(i => `${i.code}, ${i.title}, ${SEVERITY[i.severity] ?? i.severity}`).join("; ")}.` : "Tidak ada insiden yang cocok.",
      data: { total: all.length, incidents: top.map(i => ({ id: i.id, code: i.code, title: i.title, severity: i.severity, status: i.status, createdAt: i.createdAt })) },
      href: "/dashboard/incidents",
    };
  },
});

export const incidentsGet = defineTool({
  name: "incidents_get", title: "Detail insiden",
  description: "Detail satu insiden berdasarkan kodenya (mis. INC-2026-001) atau id.",
  input: { code: z.string().min(2).max(60).describe("Kode atau id insiden") },
  risk: 0,
  async run({ code }, ctx) {
    const all = await repo(ctx).listIncidents({});
    const key = code.toLowerCase().replace(/\s+/g, "");
    const i = all.find(x => x.code.toLowerCase().replace(/\s+/g, "") === key || x.id === code || x.code.toLowerCase().endsWith(key));
    if (!i) return { spoken: `Insiden ${code} tidak ditemukan.` };
    return {
      spoken: `${i.code}: ${i.title}. Tingkat ${SEVERITY[i.severity] ?? i.severity}, status ${STATUS[i.status] ?? i.status}.${i.summary ? ` ${i.summary.slice(0, 200)}` : ""}`,
      data: { id: i.id, code: i.code, title: i.title, severity: i.severity, status: i.status, summary: i.summary, sourceModule: i.sourceModule, createdAt: i.createdAt },
      href: `/dashboard/incidents/${encodeURIComponent(i.id)}`,
    };
  },
});

export const approvalsList = defineTool({
  name: "approvals_list", title: "Daftar persetujuan HITL",
  description: "Daftar permintaan persetujuan HITL. Hanya membaca; keputusan setuju/tolak harus diklik manusia di halaman Persetujuan.",
  input: { status: z.enum(["pending", "approved", "rejected", "expired"]).default("pending") },
  risk: 0,
  async run({ status }, ctx) {
    const list = await repo(ctx).listApprovals(status);
    const label = { pending: "menunggu", approved: "disetujui", rejected: "ditolak", expired: "kedaluwarsa" }[status];
    return {
      spoken: list.length ? `Ada ${count(list.length, "permintaan")} ${label}. ${list.slice(0, 3).map(a => `${a.actionSummary}, risiko ${SEVERITY[a.riskLevel] ?? a.riskLevel}`).join("; ")}.${status === "pending" ? " Keputusan dilakukan dengan klik di halaman Persetujuan." : ""}` : `Tidak ada permintaan ${label}.`,
      data: { total: list.length, approvals: list.slice(0, 10).map(a => ({ id: a.id, incidentCode: a.incidentCode, actionType: a.actionType, actionSummary: a.actionSummary, riskLevel: a.riskLevel, status: a.status })) },
      href: "/dashboard/approvals",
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

export const SOC_TOOLS = [incidentsList, incidentsGet, approvalsList, auditLogsSearch, jobsStatus];
