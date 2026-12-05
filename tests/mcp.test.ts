import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const audit = vi.fn(async () => ({}));
const auditLogs = [{ id: "l1", actorId: "u1", actorType: "user", action: "telegram_linked", resourceType: "telegram", resourceId: "t1", dataClassification: "internal_sensitive", modelProvider: null, modelName: null, metadata: {}, createdAt: "2026-12-03T10:15:00Z" }];
vi.mock("@/features/soc-workspace/repository", () => {
  const repo = {
    appendAuditLog: audit,
    listAuditLogs: async () => auditLogs,
    getOverviewMetrics: async () => ({ scansLast7Days: 4, totalAuditLogs: 12, isSimulationMode: false }),
  };
  return { getSocWorkspaceRepository: () => repo, getServiceSocWorkspaceRepository: () => repo };
});
const tokenDir = mkdtempSync(path.join(tmpdir(), "guardian-mcp-"));
vi.mock("@/lib/mcp/tokens", async importOriginal => {
  const actual = await importOriginal<typeof import("@/lib/mcp/tokens")>();
  const store = actual.createTokenStore(tokenDir);
  return { ...actual, mcpTokens: () => store };
});
afterAll(() => rmSync(tokenDir, { recursive: true, force: true }));

const { defineTool } = await import("@/lib/mcp/registry");
const { executeTool, confirmTool, resetPolicyState } = await import("@/lib/mcp/policy");
const { clearJobs, getJob } = await import("@/lib/mcp/jobs");
const { connectGuardianMcp, findTool } = await import("@/lib/mcp/server");
const { createTokenStore, mcpTokens } = await import("@/lib/mcp/tokens");
const { runAssistant } = await import("@/lib/assistant/engine");

const analyst = { userId: "u1", role: "soc_analyst" as const, entry: "voice" as const };
const run = vi.fn(async (args: { q: string }) => ({ spoken: `hasil ${args.q}` }));
const paid = defineTool({ name: "paid_tool", title: "Alat berbayar", description: "", input: { q: z.string() }, risk: 2, confirmText: () => "Memakai kredit.", run });
const free = defineTool({ name: "free_tool", title: "Alat pasif", description: "", input: { q: z.string() }, risk: 1, run });
const slow = defineTool({ name: "slow_tool", title: "Alat lama", description: "", input: { q: z.string() }, risk: 1, long: true, run });

beforeEach(() => { resetPolicyState(); clearJobs(); run.mockClear(); audit.mockClear(); });

describe("MCP policy", () => {
  it("runs passive tools at once and writes an audit entry", async () => {
    const outcome = await executeTool(free as never, { q: "a" }, analyst);
    expect(outcome).toMatchObject({ status: "ok", spoken: "hasil a" });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "mcp_tool_call", metadata: expect.objectContaining({ tool: "free_tool", entry: "voice", status: "ok" }) }));
  });

  it("rejects malformed or extra arguments", async () => {
    expect((await executeTool(free as never, { q: 1 }, analyst)).status).toBe("error");
    expect((await executeTool(free as never, { q: "a", injected: true }, analyst)).status).toBe("error");
    expect(run).not.toHaveBeenCalled();
  });

  it("paid tools wait for a voice confirmation that is single-use and bound to the user", async () => {
    const first = await executeTool(paid as never, { q: "x" }, analyst);
    expect(first).toMatchObject({ status: "confirm", spoken: "Memakai kredit. Lanjutkan?" });
    expect(run).not.toHaveBeenCalled();
    const id = (first as { confirmationId: string }).confirmationId;
    expect((await confirmTool(id, { ...analyst, userId: "someone-else" })).status).toBe("denied");
    // The other user's attempt consumed nothing it could use; ask again and confirm properly.
    const again = await executeTool(paid as never, { q: "x" }, analyst) as { confirmationId: string };
    expect(await confirmTool(again.confirmationId, analyst)).toMatchObject({ status: "ok", spoken: "hasil x" });
    expect((await confirmTool(again.confirmationId, analyst)).status).toBe("denied"); // single use
  });

  it("expires confirmations after 60 seconds", async () => {
    const pending = await executeTool(paid as never, { q: "x" }, analyst, { now: 1_000 }) as { confirmationId: string };
    expect(await confirmTool(pending.confirmationId, analyst, 62_000)).toMatchObject({ status: "denied" });
  });

  it("enforces scopes for MCP tokens, refuses paid tools from Telegram, and never runs risk-3 tools", async () => {
    const readOnly = { userId: "u1", role: "soc_analyst" as const, entry: "mcp" as const, scopes: new Set(["read" as const]) };
    expect((await executeTool(free as never, { q: "a" }, readOnly)).status).toBe("denied");
    const withPaid = { ...readOnly, scopes: new Set(["read", "run", "paid"] as const) };
    expect((await executeTool(paid as never, { q: "a" }, withPaid)).status).toBe("ok"); // the MCP client approves its own calls
    expect((await executeTool(paid as never, { q: "a" }, { ...analyst, entry: "telegram" })).status).toBe("denied");
    const active = await executeTool(findTool("web_security_active_scan")!, { url: "https://contoh.go.id" }, analyst);
    expect(active).toMatchObject({ status: "denied" });
    expect("href" in active).toBe(false);
  });

  it("keeps admin-only tools from analysts", async () => {
    expect((await executeTool(findTool("audit_logs_search")!, {}, analyst)).status).toBe("denied");
    expect((await executeTool(findTool("audit_logs_search")!, {}, { ...analyst, role: "admin" })).status).toBe("ok");
  });

  it("rate-limits each tool per user", async () => {
    for (let i = 0; i < 10; i++) await executeTool(free as never, { q: "a" }, analyst, { now: 5_000 });
    expect((await executeTool(free as never, { q: "a" }, analyst, { now: 5_000 })).status).toBe("limited");
  });

  it("long tools run as jobs visible only to their owner", async () => {
    const outcome = await executeTool(slow as never, { q: "z" }, analyst) as { status: string; jobId: string };
    expect(outcome.status).toBe("job");
    await vi.waitFor(() => expect(getJob("u1", outcome.jobId)?.status).toBe("done"));
    expect(getJob("u1", outcome.jobId)!.result!.spoken).toBe("hasil z");
    expect(getJob("u2", outcome.jobId)).toBeNull();
  });
});

describe("GUARDIAN MCP server (in-process)", () => {
  it("lists tools by role and entry point, and runs them over MCP", async () => {
    const host = await connectGuardianMcp(analyst);
    const names = host.tools.map(t => t.name);
    expect(names).toEqual(expect.arrayContaining(["osint_domain_lookup", "osint_identity_lookup", "phishing_analyze", "malware_hash_lookup", "web_security_scan", "soc_overview", "jobs_status"]));
    expect(names).not.toContain("audit_logs_search"); // admin only
    expect(names).not.toContain("os_hardening_audit"); // not for voice
    for (const removed of ["incidents_list", "incidents_get", "approvals_list", "approvals_decide"]) expect(names).not.toContain(removed);
    expect(host.tools.find(t => t.name === "soc_overview")!.inputSchema).toMatchObject({ type: "object" });
    const outcome = await host.call("soc_overview", {});
    expect(outcome).toMatchObject({ status: "ok", href: "/dashboard" });
    expect(outcome.spoken).toContain("4 scan");
    await host.close();
    const admin = await connectGuardianMcp({ ...analyst, role: "admin" });
    expect(admin.tools.map(t => t.name)).toContain("audit_logs_search");
    await admin.close();
  });
});

describe("SOC tools as chat text (Telegram)", () => {
  const chat = { userId: "u1", role: "soc_analyst" as const, entry: "telegram" as const };

  it("summarises the SOC workspace like the dashboard", async () => {
    const outcome = await executeTool(findTool("soc_overview")!, {}, chat);
    expect(outcome).toMatchObject({ status: "ok", href: "/dashboard", spoken: "4 scan dalam 7 hari terakhir dan 12 catatan audit." });
    expect(outcome).toMatchObject({ text: expect.stringContaining("Scan 7 hari terakhir: 4") });
    expect(outcome).toMatchObject({ text: expect.stringContaining("Catatan audit: 12") });
    expect(outcome.spoken).not.toMatch(/insiden|persetujuan/i);
  });

  it("lists audit entries for admins", async () => {
    const outcome = await executeTool(findTool("audit_logs_search")!, {}, { ...chat, role: "admin" });
    expect(outcome).toMatchObject({ text: expect.stringContaining("telegram linked") });
  });

  it("offers the overview to analysts over MCP", async () => {
    const host = await connectGuardianMcp(analyst);
    expect(host.tools.map(t => t.name)).toContain("soc_overview");
    await host.close();
  });
});

describe("Dian as MCP host", () => {
  type Outcome = import("@/lib/mcp/registry").ToolOutcome;
  const host = (call = vi.fn(async (name: string): Promise<Outcome> => ({ status: "ok", tool: name, spoken: "Risiko 10 dari 100.", href: "/dashboard/modules/osint" }))) => ({
    tools: [{ name: "osint_domain_lookup", description: "Periksa domain", inputSchema: { type: "object", properties: { target: { type: "string" } } } }],
    call, close: async () => undefined,
  });
  const grounded = (name: string) => findTool(name)?.grounded as Record<string, never> | undefined;
  const respond = (target: string) => async () => ({ text: "Saya periksa.", calls: [{ name: "osint_domain_lookup", arguments: JSON.stringify({ target }) }] });

  it("offers server tools to the model and reads the tool result aloud", async () => {
    const mcp = host();
    let tools: string[] = [];
    const result = await runAssistant("cek domain contoh titik com", [], { mcp, grounded, respond: async request => { tools = (request.tools ?? []).map(t => t.name); return respond("contoh.com")(); } });
    expect(tools).toEqual(expect.arrayContaining(["navigate", "fill_fields", "osint_domain_lookup"]));
    expect(mcp.call).toHaveBeenCalledWith("osint_domain_lookup", { target: "contoh.com" });
    expect(result).toMatchObject({ reply: "Risiko 10 dari 100.", tool: { name: "osint_domain_lookup", status: "ok", href: "/dashboard/modules/osint" }, action: null });
  });

  it("does not run a server tool on a target the user did not say", async () => {
    const mcp = host();
    const result = await runAssistant("cek domain contoh titik com", [], { mcp, grounded, respond: respond("evil.example.net") });
    expect(mcp.call).not.toHaveBeenCalled();
    expect(result.tool).toMatchObject({ status: "error" });
  });

  it("passes confirmation and job ids to the browser, not the reply", async () => {
    const mcp = host(vi.fn(async (): Promise<Outcome> => ({ status: "confirm", tool: "osint_identity_lookup", spoken: "Memakai kredit Apify. Lanjutkan?", confirmationId: "cf_abcdefghijklmn" })));
    const result = await runAssistant("cek domain contoh titik com", [], { mcp, grounded, respond: respond("contoh.com") });
    expect(result.tool).toMatchObject({ status: "confirm", confirmationId: "cf_abcdefghijklmn" });
    expect(result.reply).not.toContain("cf_");
  });
});

describe("MCP tokens and /api/mcp", () => {
  it("stores only a hash, verifies, and revokes", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "guardian-tok-"));
    const store = createTokenStore(dir);
    const { token, record } = await store.create("u1", "soc_analyst", { name: "Claude Code", scopes: ["read"] });
    expect(token).toMatch(/^glmcp_/);
    expect(readFileSync(path.join(dir, "tokens.json"), "utf8")).not.toContain(token);
    expect((await store.verify(token))?.userId).toBe("u1");
    expect(await store.verify(`${token}x`)).toBeNull();
    expect(await store.verify(token, Date.now() + 31 * 86_400_000)).toBeNull(); // expired (default 30 days)
    expect(await store.revoke("u2", record.id)).toBe(false); // not the owner
    expect(await store.revoke("u1", record.id)).toBe(true);
    expect(await store.verify(token)).toBeNull();
    rmSync(dir, { recursive: true, force: true });
  });

  it("serves tools/list and tools/call over Streamable HTTP with a valid token", async () => {
    const { POST } = await import("@/app/api/mcp/route");
    const rpc = (body: object, token?: string) => new Request("http://localhost:3001/api/mcp", { method: "POST", body: JSON.stringify(body),
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...(token ? { Authorization: `Bearer ${token}` } : {}) } });

    expect((await POST(rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }))).status).toBe(404); // disabled by default
    vi.stubEnv("ASSISTANT_MCP_ENABLED", "true");
    expect((await POST(rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }, "glmcp_wrong"))).status).toBe(401);

    const { token } = await mcpTokens().create("u9", "soc_analyst", { name: "test", scopes: ["read"] });
    const listed = await (await POST(rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }, token))).json() as { result: { tools: { name: string }[] } };
    expect(listed.result.tools.map(t => t.name)).toContain("soc_overview");
    const called = await (await POST(rpc({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "soc_overview", arguments: {} } }, token))).json() as { result: { structuredContent: { status: string }; isError: boolean } };
    expect(called.result).toMatchObject({ isError: false, structuredContent: { status: "ok" } });
    const denied = await (await POST(rpc({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "phishing_analyze", arguments: { url: "contoh.com" } } }, token))).json() as { result: { structuredContent: { status: string } } };
    expect(denied.result.structuredContent.status).toBe("denied"); // token lacks "run"
    const crossSite = new Request("http://localhost:3001/api/mcp", { method: "POST", body: "{}", headers: { Origin: "https://evil.example", Authorization: `Bearer ${token}` } });
    expect((await POST(crossSite)).status).toBe(403);
    vi.unstubAllEnvs();
  });
});
