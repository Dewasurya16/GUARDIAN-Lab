import { z } from "zod";
import { isSameOrigin } from "@/lib/http/same-origin";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { chooseTarget, runAssistant } from "@/lib/assistant/engine";
import { aiveneDecide, decideEndSession } from "@/lib/assistant/decisions";
import { assistantMemory } from "@/lib/assistant/memory";
import { confirmTool } from "@/lib/mcp/policy";
import { connectGuardianMcp, findTool, type McpHost } from "@/lib/mcp/server";

export const runtime = "nodejs";

const Body = z.object({
  // "start" asks for a personal greeting (no user message, no tools).
  // "choose": the user picked one of the numbered choices; `choice` is its catalog id, `message` the first request.
  event: z.enum(["message", "start", "confirm", "choose"]).default("message"),
  choice: z.string().max(60).optional(),
  // "confirm": the user said "ya" to a paid server tool; the id was issued by the MCP policy.
  confirmationId: z.string().regex(/^cf_[A-Za-z0-9_-]{10,40}$/).optional(),
  message: z.string().trim().max(800).default(""),
  history: z.array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(600) })).max(12).default([]),
  // Snapshot of the page the user is on (labels, field values, run buttons, short text). Bounded.
  context: z.object({
    path: z.string().max(200), title: z.string().max(200), headings: z.array(z.string().max(200)).max(20), text: z.string().max(3000),
    fields: z.array(z.object({ id: z.string().max(12), label: z.string().max(200), type: z.string().max(20), value: z.string().max(500), options: z.array(z.string().max(120)).max(30).optional() })).max(40),
    actions: z.array(z.object({ id: z.string().max(12), label: z.string().max(200), disabled: z.boolean() })).max(10),
    controls: z.array(z.object({ id: z.string().max(12), label: z.string().max(200), kind: z.enum(["ui", "confirm"]) })).max(40).default([]),
    focus: z.string().max(12).nullable().default(null),
  }).optional(),
}).refine(b => b.event === "start" || (b.event === "confirm" ? !!b.confirmationId : b.event === "choose" ? !!b.choice : b.message.length > 0));
// Per-process limiter: 20 requests per minute per analyst.
const limits = new Map<string, { count: number; resetAt: number }>();
const noStore = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const check = await getCurrentAnalystSession();
  if (check.status !== "authenticated") return Response.json({ error: "Login diperlukan untuk memakai AI Assistant." }, { status: check.status === "inactive" ? 403 : 401, headers: noStore });
  if (!isSameOrigin(request)) return Response.json({ error: "Origin tidak sesuai." }, { status: 403, headers: noStore });
  const now = Date.now(), key = check.session.userId;
  const previous = limits.get(key);
  const entry = previous && previous.resetAt > now ? previous : { count: 0, resetAt: now + 60_000 };
  if (entry.count >= 20) return Response.json({ error: "Batas 20 permintaan per menit tercapai. Tunggu sebentar." }, { status: 429, headers: noStore });
  entry.count++; limits.set(key, entry);
  if (limits.size > 1000) for (const [id, e] of limits) if (e.resetAt <= now) limits.delete(id);
  let body: unknown;
  try { body = await request.json(); } catch { return Response.json({ error: "Data tidak valid." }, { status: 422, headers: noStore }); }
  const parsed = Body.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Pesan kosong atau terlalu panjang (maks. 800 karakter)." }, { status: 422, headers: noStore });
  const { event, message, history, context, confirmationId, choice } = parsed.data;
  if (event === "choose") {
    // Built from the catalog and the user's own first request; no model, no server tools.
    const picked = chooseTarget(choice!, message);
    return picked ? Response.json(picked, { headers: noStore }) : Response.json({ error: "Pilihan tidak dikenal." }, { status: 422, headers: noStore });
  }
  const ctx = { userId: key, role: check.session.role, entry: "voice" as const };
  if (event === "confirm") {
    const outcome = await confirmTool(confirmationId!, ctx);
    return Response.json({ reply: outcome.spoken, results: [], action: null, ai: false,
      tool: { name: outcome.tool, status: outcome.status, spoken: outcome.spoken, ...(outcome.status === "job" ? { jobId: outcome.jobId } : {}), ...("href" in outcome && outcome.href ? { href: outcome.href } : {}) } }, { headers: noStore });
  }
  // GUARDIAN MCP server, in-process and bound to this analyst (tools follow the analyst's role).
  let mcp: McpHost | undefined;
  if (event === "message" && process.env.ASSISTANT_SERVER_TOOLS !== "false") try { mcp = await connectGuardianMcp(ctx); } catch { mcp = undefined; }
  try {
    const grounded = (name: string) => findTool(name)?.grounded as Record<string, never> | undefined;
    const decideEnd = process.env.AI_AIVENE?.trim() ? (utterance: string) => decideEndSession(aiveneDecide(), utterance) : undefined;
    return Response.json(await runAssistant(message, history, { memory: assistantMemory(), userId: key, mcp, grounded, decideEnd }, context, { greet: event === "start" }), { headers: noStore });
  } catch {
    return Response.json({ error: "AI Assistant gagal memproses permintaan." }, { status: 500, headers: noStore });
  } finally {
    await mcp?.close().catch(() => undefined);
  }
}
