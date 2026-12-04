import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { isSameOrigin } from "@/lib/http/same-origin";
import type { AnalystRole } from "@/lib/db/database.types";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createGuardianMcpServer } from "@/lib/mcp/server";
import { mcpEnabled, mcpTokens } from "@/lib/mcp/tokens";

export const runtime = "nodejs";

/**
 * GUARDIAN MCP server for external clients (Streamable HTTP, stateless, JSON responses).
 * Authorization: Bearer <personal token from Dashboard → Akses MCP>. Off unless ASSISTANT_MCP_ENABLED=true.
 */
const limits = new Map<string, { count: number; resetAt: number }>();
const json = (status: number, message: string, extra: Record<string, string> = {}) =>
  Response.json({ jsonrpc: "2.0", error: { code: -32001, message }, id: null }, { status, headers: { "Cache-Control": "no-store", ...extra } });

export async function POST(request: Request) {
  if (!mcpEnabled()) return json(404, "MCP server tidak diaktifkan.");
  // Browsers send Origin; only same-origin pages may call (DNS-rebinding protection). CLI clients send none.
  if (!isSameOrigin(request)) return json(403, "Origin tidak diizinkan.");
  const bearer = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  const record = bearer ? await mcpTokens().verify(bearer) : null;
  if (!record) return json(401, "Token MCP tidak valid, kedaluwarsa, atau dicabut.", { "WWW-Authenticate": 'Bearer realm="guardian-mcp"' });

  const now = Date.now();
  const entry = limits.get(record.id);
  const current = entry && entry.resetAt > now ? entry : { count: 0, resetAt: now + 60_000 };
  if (current.count >= 60) return json(429, "Batas 60 permintaan per menit untuk token ini tercapai.");
  current.count++; limits.set(record.id, current);

  // The token owner must still be an active analyst; the current role applies, not the one at creation.
  let role: AnalystRole = record.role;
  if (isSupabaseConfigured()) {
    try {
      const { data } = await createSupabaseAdminClient().from("user_profiles").select("is_active, role").eq("id", record.userId).maybeSingle();
      if (!data?.is_active) return json(403, "Akun pemilik token nonaktif.");
      role = data.role as AnalystRole;
    } catch { return json(503, "Status akun pemilik token tidak dapat diperiksa."); }
  }
  const server = createGuardianMcpServer({ userId: record.userId, role, entry: "mcp", scopes: new Set(record.scopes) });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } finally {
    // The JSON response is complete here; long tools keep running as background jobs.
    void server.close().catch(() => undefined);
  }
}

const notAllowed = () => mcpEnabled() ? new Response(null, { status: 405, headers: { Allow: "POST" } }) : json(404, "MCP server tidak diaktifkan.");
export const GET = notAllowed;
export const DELETE = notAllowed;
