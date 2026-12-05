import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), lookup: vi.fn(), audit: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getCurrentAnalystSession: mocks.auth }));
vi.mock("@/features/soc-workspace/repository", () => ({ getSocWorkspaceRepository: () => ({ appendAuditLog: mocks.audit }) }));
vi.mock("@/lib/tools/osintcat-breach", () => ({ fetchDomainLeaks: mocks.lookup }));
import { POST } from "@/app/api/modules/data-breach/route";
import { POST as EXPORT } from "@/app/api/modules/data-breach/export/route";
import { buildBreachReportView } from "@/features/data-breach/report-view";

const PASSWORD = "Rahasia!2024";
let user = 0;
const request = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api/modules/data-breach", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers });
const exportRequest = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api/modules/data-breach/export", { method: "POST", body: JSON.stringify(body), headers });
const validExport = { reportId: "DB-20261205-0930-AB12", domain: "instansi.go.id", demo: false, counts: { kritis: 1, tinggi: 0, sedang: 0, rendah: 2 } };

beforeEach(() => {
  process.env.BREACH_DOMAINS = "instansi.go.id";
  process.env.OSINTCAT_API_KEY = "test-key";
  mocks.auth.mockResolvedValue({ status: "authenticated", session: { userId: `user-${++user}`, role: "soc_analyst" } });
  mocks.audit.mockReset().mockResolvedValue(undefined);
  mocks.lookup.mockReset().mockResolvedValue({
    sources: [{ id: "breach_db", status: "berhasil", message: "", records: 1 }, { id: "stealer_logs", status: "tidak_ada_hasil", message: "", records: 0 }],
    breachRows: [{ email: "budi@instansi.go.id", password: PASSWORD, source_db: "Leak 2024" }], stealerRows: [], capped: false,
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("data breach search route", () => {
  it.each([["unauthenticated", 401], ["inactive", 403]])("rejects %s sessions before any lookup", async (status, code) => {
    mocks.auth.mockResolvedValue({ status, message: "Inactive" });
    expect((await POST(request({ domain: "instansi.go.id" }))).status).toBe(code);
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("rejects a cross-origin request", async () => {
    expect((await POST(request({ domain: "instansi.go.id" }, { origin: "https://evil.test" }))).status).toBe(403);
    expect(mocks.lookup).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON and an IP", async () => {
    expect((await POST(request("{"))).status).toBe(422);
    expect((await POST(request({ domain: "10.0.0.1" }))).status).toBe(422);
    expect(mocks.lookup).not.toHaveBeenCalled();
  });

  it("lets an analyst search a valid domain outside BREACH_DOMAINS and audits it as unlisted", async () => {
    const response = await POST(request({ domain: "other.go.id" }));
    expect(response.status).toBe(200);
    expect(mocks.lookup).toHaveBeenCalledWith("other.go.id", { apiKey: "test-key" });
    expect(mocks.audit.mock.calls[0]?.[0]).toMatchObject({
      action: "data_breach_search_executed",
      resourceId: "other.go.id",
      dataClassification: "internal_sensitive",
      metadata: expect.objectContaining({ actorRole: "soc_analyst", mode: "osintcat", listed: false }),
    });
  });

  it("lets an admin search a domain outside the list without BREACH_DOMAINS, and audits it as unlisted", async () => {
    process.env.BREACH_DOMAINS = "";
    mocks.auth.mockResolvedValue({ status: "authenticated", session: { userId: `admin-${++user}`, role: "admin" } });
    const response = await POST(request({ domain: "Other.GO.id" }));
    expect(response.status).toBe(200);
    expect(mocks.lookup).toHaveBeenCalledWith("other.go.id", { apiKey: "test-key" });
    expect(mocks.audit.mock.calls[0]?.[0]).toMatchObject({ action: "data_breach_search_executed", resourceId: "other.go.id",
      metadata: expect.objectContaining({ actorRole: "admin", listed: false }) });
  });

  it.each(["osintcat", "lunar"])("refuses a public suffix in %s mode even for an admin", async mode => {
    const lunarFetch = vi.fn();
    vi.stubGlobal("fetch", lunarFetch);
    mocks.auth.mockResolvedValue({ status: "authenticated", session: { userId: `admin-${++user}`, role: "admin" } });
    for (const domain of ["go.id", "co.id"]) expect((await POST(request({ domain, mode }))).status).toBe(422);
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(lunarFetch).not.toHaveBeenCalled();
  });

  it("lets an analyst run OsintCat search when BREACH_DOMAINS is empty, and audits it as unlisted", async () => {
    process.env.BREACH_DOMAINS = "";
    const response = await POST(request({ domain: "Instansi.GO.id" }));
    expect(response.status).toBe(200);
    expect(mocks.lookup).toHaveBeenCalledWith("instansi.go.id", { apiKey: "test-key" });
    expect(mocks.audit.mock.calls[0]?.[0]).toMatchObject({
      action: "data_breach_search_executed",
      resourceId: "instansi.go.id",
      metadata: expect.objectContaining({ actorRole: "soc_analyst", mode: "osintcat", listed: false }),
    });
  });

  it("returns the masked report and audits counts only", async () => {
    const response = await POST(request({ domain: "Instansi.GO.ID" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const text = await response.text();
    expect(text).not.toContain(PASSWORD);
    const body = JSON.parse(text);
    expect(body.data.domain).toBe("instansi.go.id");
    expect(body.data.findings[0].account).toBe("budi@instansi.go.id");
    expect(mocks.lookup).toHaveBeenCalledWith("instansi.go.id", { apiKey: "test-key" });
    const audit = mocks.audit.mock.calls[0]?.[0];
    expect(audit).toMatchObject({ action: "data_breach_search_executed", resourceType: "breach_domain", resourceId: "instansi.go.id", dataClassification: "internal_sensitive",
      metadata: expect.objectContaining({ listed: true }) });
    expect(JSON.stringify(audit)).not.toContain("budi@");
    expect(JSON.stringify(audit)).not.toContain(PASSWORD);
  });

  it("limits real searches to three per ten minutes, not counting demo runs", async () => {
    mocks.auth.mockResolvedValue({ status: "authenticated", session: { userId: "same-user", role: "soc_analyst" } });
    for (let i = 0; i < 2; i++) expect((await POST(request({ demo: true, domain: "x" }))).status).toBe(200);
    for (let i = 0; i < 3; i++) expect((await POST(request({ domain: "instansi.go.id" }))).status).toBe(200);
    const limited = await POST(request({ domain: "instansi.go.id" }));
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("marks the result incomplete and audits the count when rows cannot be read", async () => {
    mocks.lookup.mockResolvedValue({
      sources: [{ id: "breach_db", status: "berhasil", message: "", records: 2 }, { id: "stealer_logs", status: "tidak_ada_hasil", message: "", records: 0 }],
      breachRows: [{ "Email Address": "budi@instansi.go.id", Password: PASSWORD }, "not a row"], stealerRows: [], capped: false,
    });
    const text = await (await POST(request({ domain: "instansi.go.id" }))).text();
    expect(text).not.toContain(PASSWORD);
    const body = JSON.parse(text);
    expect(body.data).toMatchObject({ complete: false, findings: [] });
    expect(body.data.conclusion).toContain("2 catatan Database kebocoran tidak terbaca");
    expect(mocks.audit.mock.calls[0]?.[0].metadata.sources).toContainEqual({ id: "breach_db", status: "berhasil", records: 2, unreadable: 2 });
  });

  it("runs the demo without OsintCat, even with an empty list", async () => {
    process.env.BREACH_DOMAINS = "";
    const response = await POST(request({ demo: true, domain: "anything" }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data).toMatchObject({ demo: true, domain: "instansi.example" });
    expect(mocks.lookup).not.toHaveBeenCalled();
  });

  it("uses only Lunar in free mode and retains only the aggregate infostealer count", async () => {
    const lunarFetch = vi.fn().mockResolvedValue(Response.json({
      domain: "mail.instansi.go.id", status: "REPORT_READY",
      report: { summary: { total_events: 30, infostealer_events: 8 }, extra: "should-not-leave-provider" },
    }));
    vi.stubGlobal("fetch", lunarFetch);
    const response = await POST(request({ domain: "Mail.Instansi.GO.ID", mode: "lunar" }));
    expect(response.status).toBe(200);
    const payload = await response.text();
    expect(payload).not.toContain("should-not-leave-provider");
    expect(lunarFetch).toHaveBeenCalledOnce();
    const [url, options] = lunarFetch.mock.calls[0]!;
    expect(String(url)).toBe("https://api.lunarcyber.com/domain-exposure?domain=mail.instansi.go.id");
    expect(options.headers).toEqual({ accept: "application/json" });
    expect(mocks.lookup).not.toHaveBeenCalled();

    const { data } = JSON.parse(payload);
    expect(data).toMatchObject({ complete: true, findings: [], sources: [{ id: "lunar_infostealer", records: 8 }] });
    expect(data.conclusion).toContain("8 kejadian");
    expect(buildBreachReportView(data, "SOC")).toMatchObject({ aggregateOnly: true, summary: [], sources: [{ records: 8 }] });
    expect(mocks.audit.mock.calls[0]?.[0].metadata).toMatchObject({ mode: "lunar", accounts: 0, sources: [{ id: "lunar_infostealer", records: 8 }] });
  });

  it.each(["soc_analyst", "admin"])("lets %s use Lunar without a domain list or OsintCat key", async role => {
    process.env.BREACH_DOMAINS = "";
    delete process.env.OSINTCAT_API_KEY;
    const domain = "outside.example.com";
    const lunarFetch = vi.fn().mockResolvedValue(Response.json({
      domain, status: "REPORT_READY", report: { summary: { infostealer_events: 3 } },
    }));
    vi.stubGlobal("fetch", lunarFetch);
    mocks.auth.mockResolvedValue({ status: "authenticated", session: { userId: `user-${++user}`, role } });

    const response = await POST(request({ domain, mode: "lunar" }));

    expect(response.status).toBe(200);
    expect((await response.json()).data).toMatchObject({
      domain, complete: true, findings: [], sources: [{ id: "lunar_infostealer", records: 3 }],
    });
    expect(lunarFetch).toHaveBeenCalledOnce();
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.audit.mock.calls[0]?.[0]).toMatchObject({
      action: "data_breach_search_executed", resourceId: domain,
      metadata: { actorRole: role, mode: "lunar", listed: false, accounts: 0 },
    });
  });

  it.each([
    ["GENERATING_REPORT", undefined, "diproses"],
    ["REPORT_READY", { summary: { total_events: 8 } }, "gangguan"],
  ])("does not render a zero count for an unavailable Lunar result (%s)", async (status, report, expectedStatus) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ domain: "instansi.go.id", status, report })));
    const { data } = await (await POST(request({ domain: "instansi.go.id", mode: "lunar" }))).json();
    expect(data).toMatchObject({ complete: false, sources: [{ status: expectedStatus }] });
    expect(buildBreachReportView(data, "SOC").sources[0]?.records).toBeNull();
  });
});

describe("data breach export audit route", () => {
  it("audits a report export", async () => {
    expect((await EXPORT(exportRequest(validExport))).status).toBe(204);
    expect(mocks.audit.mock.calls[0]?.[0]).toMatchObject({ action: "data_breach_report_exported", resourceId: "instansi.go.id", metadata: expect.objectContaining({ reportId: validExport.reportId }) });
  });

  it("rejects a bad report number, no session and a cross-origin call", async () => {
    expect((await EXPORT(exportRequest({ ...validExport, reportId: "x" }))).status).toBe(422);
    expect((await EXPORT(exportRequest(validExport, { origin: "https://evil.test" }))).status).toBe(403);
    mocks.auth.mockResolvedValue({ status: "unauthenticated" });
    expect((await EXPORT(exportRequest(validExport))).status).toBe(401);
    expect(mocks.audit).not.toHaveBeenCalled();
  });
});
