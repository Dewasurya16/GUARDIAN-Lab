import { z } from "zod";
import { isSameOrigin } from "@/lib/http/same-origin";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { mcpEnabled, mcpTokens, TOKEN_LIMITS } from "@/lib/mcp/tokens";

export const runtime = "nodejs";
const noStore = { "Cache-Control": "no-store" };

async function authorize(request: Request): Promise<{ userId: string; role: "soc_analyst" | "admin" } | Response> {
  const check = await getCurrentAnalystSession();
  if (check.status !== "authenticated") return Response.json({ error: "Login diperlukan." }, { status: 401, headers: noStore });
  if (!isSameOrigin(request)) return Response.json({ error: "Origin tidak sesuai." }, { status: 403, headers: noStore });
  return { userId: check.session.userId, role: check.session.role };
}

export async function GET(request: Request) {
  const who = await authorize(request);
  if (who instanceof Response) return who;
  return Response.json({ enabled: mcpEnabled(), tokens: await mcpTokens().list(who.userId) }, { headers: noStore });
}

const Create = z.object({ name: z.string().trim().min(1).max(60), scopes: z.array(z.enum(["read", "run", "paid"])).min(1).max(3), days: z.number().int().min(1).max(TOKEN_LIMITS.maxDays).default(TOKEN_LIMITS.defaultDays) });

export async function POST(request: Request) {
  const who = await authorize(request);
  if (who instanceof Response) return who;
  if (!mcpEnabled()) return Response.json({ error: "Akses MCP eksternal belum diaktifkan (ASSISTANT_MCP_ENABLED=true)." }, { status: 403, headers: noStore });
  const parsed = Create.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Nama dan minimal satu izin wajib diisi." }, { status: 422, headers: noStore });
  try {
    const created = await mcpTokens().create(who.userId, who.role, parsed.data);
    return Response.json(created, { status: 201, headers: noStore });
  } catch (error) {
    if (error instanceof Error && error.message === "TOKEN_LIMIT") return Response.json({ error: `Maksimal ${TOKEN_LIMITS.perUser} token aktif.` }, { status: 409, headers: noStore });
    return Response.json({ error: "Token gagal dibuat." }, { status: 500, headers: noStore });
  }
}

export async function DELETE(request: Request) {
  const who = await authorize(request);
  if (who instanceof Response) return who;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^tok_[a-f0-9]{12}$/.test(id)) return Response.json({ error: "Token tidak valid." }, { status: 422, headers: noStore });
  return Response.json({ revoked: await mcpTokens().revoke(who.userId, id) }, { headers: noStore });
}
