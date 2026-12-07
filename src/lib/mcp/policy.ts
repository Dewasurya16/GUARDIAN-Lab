import { randomBytes } from "node:crypto";
import { z } from "zod";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { startJob } from "./jobs";
import { RISK_SCOPE, riskOf, type AnyTool, type ToolContext, type ToolOutcome } from "./registry";

/**
 * Every tool call (voice, external MCP, Telegram) passes through `executeTool`:
 * arguments → role → risk/scope → confirmation → rate limit → audit → run (or start a job).
 */

const CONFIRM_TTL_MS = 60_000;
interface PendingConfirmation { userId: string; tool: AnyTool; args: Record<string, unknown>; expiresAt: number }
const confirmations = new Map<string, PendingConfirmation>();

/** Calls per user per tool: 10/minute; risk-2 (paid) tools additionally 5/hour per user. */
const LIMITS = { perMinute: 10, paidPerHour: 5 };
const calls = new Map<string, number[]>();
function allow(key: string, max: number, windowMs: number, now: number): boolean {
  const recent = (calls.get(key) ?? []).filter(t => now - t < windowMs);
  if (recent.length >= max) { calls.set(key, recent); return false; }
  recent.push(now); calls.set(key, recent);
  if (calls.size > 5000) for (const [k, v] of calls) if (!v.some(t => now - t < 3_600_000)) calls.delete(k);
  return true;
}

async function audit(ctx: ToolContext, tool: AnyTool, args: Record<string, unknown>, status: string) {
  try {
    await getSocWorkspaceRepository().appendAuditLog({ actorId: ctx.userId, actorType: "user", action: "mcp_tool_call", resourceType: "mcp_tool",
      resourceId: `mcp_${randomBytes(6).toString("hex")}`, dataClassification: "internal_sensitive", modelProvider: null, modelName: null,
      metadata: { tool: tool.name, entry: ctx.entry, status, args: tool.auditArgs ? tool.auditArgs(args as never) : Object.keys(args) } });
  } catch { /* audit storage unavailable: the call itself is not blocked */ }
}

export interface ExecuteOptions { confirmed?: boolean; now?: number }

export async function executeTool(tool: AnyTool, rawArgs: unknown, ctx: ToolContext, options: ExecuteOptions = {}): Promise<ToolOutcome> {
  const name = tool.name;
  const parsed = z.object(tool.input).strict().safeParse(rawArgs ?? {});
  if (!parsed.success) return { status: "error", tool: name, spoken: "Isian untuk perintah itu tidak valid. Sebutkan ulang nilainya." };
  const args = parsed.data as Record<string, unknown>;
  const problem = tool.validate?.(args as never);
  if (problem) return { status: "error", tool: name, spoken: problem };

  if (tool.adminOnly && ctx.role !== "admin") return { status: "denied", tool: name, spoken: "Fitur ini hanya untuk Admin SOC." };
  const risk = riskOf(tool, args);
  // Impactful actions are never executed by the assistant, MCP clients, or Telegram: an analyst runs them from the module page.
  if (risk === 3) return { status: "denied", tool: name, spoken: "Tindakan berdampak tidak dijalankan oleh asisten. Jalankan langsung dari halaman modulnya." };
  if (ctx.entry === "mcp" && !ctx.scopes?.has(RISK_SCOPE[risk])) return { status: "denied", tool: name, spoken: `Token MCP ini tidak memiliki izin "${RISK_SCOPE[risk]}" untuk ${tool.title}.` };
  if (ctx.entry === "telegram" && risk === 2) return { status: "denied", tool: name, spoken: "Penyedia berbayar tidak dijalankan dari Telegram." };

  // Voice: paid tools wait for a spoken "ya". The id is created here and never shown to the model.
  if (ctx.entry === "voice" && risk === 2 && !options.confirmed) {
    const now = options.now ?? Date.now();
    for (const [id, c] of confirmations) if (c.expiresAt <= now) confirmations.delete(id);
    const confirmationId = `cf_${randomBytes(12).toString("base64url")}`;
    confirmations.set(confirmationId, { userId: ctx.userId, tool, args, expiresAt: now + CONFIRM_TTL_MS });
    return { status: "confirm", tool: name, confirmationId, spoken: `${tool.confirmText?.(args as never) ?? `${tool.title} memakai kredit penyedia berbayar.`} Lanjutkan?` };
  }

  const now = options.now ?? Date.now();
  if (!allow(`${ctx.userId}:${name}`, LIMITS.perMinute, 60_000, now) || (risk === 2 && !allow(`${ctx.userId}:paid`, LIMITS.paidPerHour, 3_600_000, now)))
    return { status: "limited", tool: name, spoken: risk === 2 ? "Batas 5 pemakaian penyedia berbayar per jam tercapai." : "Terlalu banyak permintaan untuk fitur ini. Tunggu sebentar." };

  if (tool.long) {
    const job = startJob(ctx.userId, name, () => tool.run(args as never, { ...ctx, signal: AbortSignal.timeout(300_000) }));
    if (!job) return { status: "limited", tool: name, spoken: "Masih ada tiga proses berjalan. Tunggu salah satunya selesai." };
    await audit(ctx, tool, args, "job_started");
    return { status: "job", tool: name, jobId: job.id, spoken: tool.startText?.(args as never) ?? `Saya jalankan ${tool.title}. Saya kabari saat selesai.` };
  }
  try {
    const result = await tool.run(args as never, ctx);
    await audit(ctx, tool, args, "ok");
    return { status: "ok", tool: name, ...result };
  } catch {
    await audit(ctx, tool, args, "error");
    // Internal error text (paths, upstream responses) is never returned.
    return { status: "error", tool: name, spoken: `${tool.title} gagal diproses. Periksa isian atau coba dari halaman modul.` };
  }
}

/** Run a call the user confirmed by voice. Single use, same user, within 60 seconds. */
export async function confirmTool(confirmationId: string, ctx: ToolContext, now = Date.now()): Promise<ToolOutcome> {
  const pending = confirmations.get(confirmationId);
  confirmations.delete(confirmationId);
  if (!pending || pending.userId !== ctx.userId) return { status: "denied", tool: "confirm", spoken: "Tidak ada tindakan yang menunggu konfirmasi." };
  if (pending.expiresAt <= now) return { status: "denied", tool: pending.tool.name, spoken: "Konfirmasi sudah kedaluwarsa. Ucapkan lagi perintahnya." };
  return executeTool(pending.tool, pending.args, ctx, { confirmed: true, now });
}

/** Test helper. */
export function resetPolicyState() { confirmations.clear(); calls.clear(); }
