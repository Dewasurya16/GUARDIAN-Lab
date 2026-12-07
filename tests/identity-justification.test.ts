import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IdentityReport } from "@/features/identity-osint/types";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), analysis: vi.fn(), audit: vi.fn(), history: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getCurrentAnalystSession: mocks.auth }));
vi.mock("@/lib/tools/identity-analysis", () => ({ runIdentityAnalysis: mocks.analysis }));
vi.mock("@/features/soc-workspace/repository", () => ({ getSocWorkspaceRepository: () => ({ appendAuditLog: mocks.audit }) }));
vi.mock("@/features/soc-workspace/scan-history", () => ({ recordCompletedScanJob: mocks.history }));

const { IdentityJustificationSchema, parseJustification } = await import("@/features/identity-osint/justification");
const { POST } = await import("@/app/api/modules/osint/identity/route");
const { parseIdentityInput } = await import("@/lib/telegram/identity");
const { runTelegramIdentity } = await import("@/lib/telegram/executor");
const { executeTool } = await import("@/lib/mcp/policy");
const { osintIdentityLookup } = await import("@/lib/mcp/tools/modules");

const BASIS = { caseRef: "SPRIN/012/XII/2026", purpose: "Verifikasi akun yang dilaporkan dalam aduan penipuan" };
const report: IdentityReport = { kind: "username", target: "johndoe", checkedAt: "2026-12-07T00:00:00Z", nodes: [], edges: [], sources: [], notices: [], searches: [] };
let user = 0;
const post = (body: unknown) =>
  POST(new Request("http://localhost/api/modules/osint/identity", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  for (const fn of Object.values(mocks)) fn.mockReset();
  mocks.auth.mockResolvedValue({ status: "authenticated", session: { userId: `u-${++user}` } });
  mocks.analysis.mockImplementation(async () => structuredClone(report));
  mocks.audit.mockResolvedValue(undefined);
  mocks.history.mockResolvedValue(undefined);
});

describe("identity search basis (case reference and purpose)", () => {
  it("bounds the case reference to 3–100 characters and the purpose to 10–300", () => {
    expect(IdentityJustificationSchema.safeParse(BASIS).success).toBe(true);
    expect(IdentityJustificationSchema.safeParse({ ...BASIS, caseRef: "ab" }).success).toBe(false);
    expect(IdentityJustificationSchema.safeParse({ ...BASIS, caseRef: "x".repeat(101) }).success).toBe(false);
    expect(IdentityJustificationSchema.safeParse({ ...BASIS, purpose: "cek akun" }).success).toBe(false);
    expect(IdentityJustificationSchema.safeParse({ ...BASIS, purpose: "x".repeat(301) }).success).toBe(false);
    expect(IdentityJustificationSchema.safeParse({ ...BASIS, caseRef: "SPRIN\n012" }).success).toBe(false);
    expect(parseJustification(undefined)).toEqual({ ok: false, message: expect.stringContaining("nomor kasus") });
    expect(parseJustification({ caseRef: "  SPRIN/1  ", purpose: BASIS.purpose })).toEqual({ ok: true, value: { caseRef: "SPRIN/1", purpose: BASIS.purpose } });
  });

  it("web route refuses a search without a basis before any lookup runs", async () => {
    const response = await post({ target: "johndoe" });
    expect(response.status).toBe(422);
    expect((await response.json()).error.code).toBe("JUSTIFICATION_REQUIRED");
    const short = await post({ target: "johndoe", justification: { caseRef: BASIS.caseRef, purpose: "cek" } });
    expect((await short.json()).error.message).toContain("Tujuan");
    expect(mocks.analysis).not.toHaveBeenCalled();
  });

  it("web route records the basis in the audit log and history and returns it on the report", async () => {
    const response = await post({ target: "johndoe", justification: BASIS });
    expect(response.status).toBe(200);
    expect((await response.json()).data.justification).toEqual(BASIS);
    expect(mocks.audit.mock.calls[0]?.[0].metadata).toMatchObject({ caseRef: BASIS.caseRef, purpose: BASIS.purpose });
    const saved = mocks.history.mock.calls[0]?.[0];
    expect(saved.payload.justification).toEqual(BASIS);
    expect(saved.result.identityReport.justification).toEqual(BASIS);
  });

  it("Telegram reads Kasus: and Tujuan: lines and explains when they are missing", async () => {
    const parsed = parseIdentityInput(`johndoe, john@mail.com\nKasus: ${BASIS.caseRef}\ntujuan : ${BASIS.purpose}`);
    expect(parsed).toEqual({ ok: true, input: { target: "johndoe", kind: "username", email: "john@mail.com", justification: BASIS } });
    const missing = parseIdentityInput("johndoe");
    expect(missing).toEqual({ ok: false, error: expect.stringMatching(/Kasus:.*Tujuan:/s) });

    if (!parsed.ok) throw new Error("unreachable");
    const result = await runTelegramIdentity(parsed.input, "tg-user", AbortSignal.timeout(5_000));
    expect(result.justification).toEqual(BASIS);
    expect(mocks.analysis.mock.calls[0]?.[0]).not.toHaveProperty("justification");
    expect(mocks.audit.mock.calls[0]?.[0].metadata).toMatchObject({ channel: "telegram", caseRef: BASIS.caseRef, purpose: BASIS.purpose });
  });

  it("MCP/Nara asks for the case reference and purpose instead of running without them", async () => {
    const ctx = { userId: "u-mcp", role: "soc_analyst" as const, entry: "voice" as const };
    const outcome = await executeTool(osintIdentityLookup as never, { username: "johndoe" }, ctx);
    expect(outcome).toMatchObject({ status: "error", spoken: expect.stringContaining("nomor kasus") });
    expect(mocks.analysis).not.toHaveBeenCalled();

    const args = { username: "johndoe", email: null, phone: null, paid_providers: false, case_ref: BASIS.caseRef, purpose: BASIS.purpose };
    expect(osintIdentityLookup.auditArgs?.(args)).toMatchObject({ caseRef: BASIS.caseRef, purpose: BASIS.purpose });
    const run = await osintIdentityLookup.run(args, { ...ctx, signal: AbortSignal.timeout(5_000) });
    expect((run.data as { report: IdentityReport }).report.justification).toEqual(BASIS);
  });
});

describe("identity search basis in the web UI", () => {
  it("asks for both fields in the form and shows the basis on the result", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const React = await import("react");
    const { IdentityBasisFields, IdentityBasisNote } = await import("@/app/dashboard/modules/[module]/identity-basis");
    const form = renderToStaticMarkup(React.createElement(IdentityBasisFields, { caseRef: "", purpose: "", onCaseRefChange: () => {}, onPurposeChange: () => {}, disabled: false }));
    expect(form).toContain("Nomor kasus / surat tugas");
    expect(form).toContain("Tujuan pencarian");
    expect(form.toLowerCase()).toContain('maxlength="100"');
    expect(form.toLowerCase()).toContain('maxlength="300"');
    expect(form.match(/required=""/g)).toHaveLength(2);
    const note = renderToStaticMarkup(React.createElement(IdentityBasisNote, { justification: BASIS }));
    expect(note).toContain(BASIS.caseRef);
    expect(note).toContain(BASIS.purpose);
  });
});
