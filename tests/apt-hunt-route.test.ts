import crypto from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), audit: vi.fn(), analyze: vi.fn(), enrich: vi.fn(), sources: vi.fn(), ai: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getCurrentAnalystSession: mocks.auth }));
vi.mock("@/features/soc-workspace/repository", () => ({ getSocWorkspaceRepository: () => ({ appendAuditLog: mocks.audit }) }));
vi.mock("@/features/soc-workspace/scan-history", () => ({ recordCompletedScanJob: async () => ({ id: "history-1" }) }));
vi.mock("@/lib/tools/osint-phishing", () => ({
  analyzeOsintPhishing: mocks.analyze,
  applyExternalThreatIntelToAnalysis: (base: unknown) => base,
}));
vi.mock("@/lib/tools/threat-intel-enrichment", () => ({ enrichOsintWithThreatApis: mocks.enrich }));
vi.mock("@/lib/ai/scan-summarizer", () => ({ summarizeScanReportWithAi: mocks.ai }));
vi.mock("@/lib/tools/hunt-sources", async importOriginal => ({ ...await importOriginal<typeof import("@/lib/tools/hunt-sources")>(), queryHuntSources: mocks.sources }));
import { GET, POST } from "@/app/api/modules/osint/route";
const request = (body: unknown = { target: "103.159.133.205", includeAi: false }) => new Request("http://localhost/api/modules/osint", { method: "POST", body: JSON.stringify(body) });
const analysis = { target: "103.159.133.205", normalizedDomain: "103.159.133.205", etldPlusOne: null, subdomain: null,
  isPublicSuffixValid: false, blockedBySsrfGuard: false, dns: { a: [], aaaa: [], mx: [], txt: [] }, rdap: null,
  typosquatting: { isSuspected: false, matchedBrand: null, editDistance: null, signals: [] }, riskScore: 0, verdict: "unknown", warnings: [], lookupStatus: { dns: "skipped", rdap: "skipped" } };
beforeEach(() => {
  mocks.auth.mockResolvedValue({ status: "authenticated", session: { userId: crypto.randomUUID(), role: "soc_analyst" } });
  mocks.audit.mockResolvedValue(undefined); mocks.analyze.mockResolvedValue(structuredClone(analysis));
  mocks.enrich.mockResolvedValue({
    virusTotal: { queried: false, found: false, malicious: 0, suspicious: 0, harmless: 0 },
    urlhaus: { queried: false, found: false, threat: null, urlStatus: null, tags: [] },
    sourcesUsed: [],
    sourcesSkipped: [],
  });
  mocks.sources.mockResolvedValue([{ status: { id: "urlhaus", name: "URLhaus", state: "error", checkedAt: new Date().toISOString(), message: "Timeout" }, evidence: [], malicious: false, concerning: false }]);
});
describe("APT hunt route", () => {
  it("keeps local actor findings when providers fail, with compatibility fields and no AI by default", async () => {
    const response = await POST(request()); const body = await response.json();
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body.data.hunt.aptMatches[0]).toMatchObject({ actorName: "Earth Estries", relation: "direct" });
    expect(body.data.aptMatches).toEqual(body.data.hunt.aptMatches);
    expect(body.data.hunt.reputation).toBe("unavailable"); expect(mocks.ai).not.toHaveBeenCalled();
  });
  it.each(["http://127.0.0.1/", "http://[::ffff:7f00:1]/", "https://example.com/path?token=secret-query"]) ("locks down %s and keeps URL queries out of analysis/audit/AI", async value => {
    const response = await POST(request({ target: value, includeAi: true }));
    expect(response.status).toBe(200);
    expect(mocks.analyze.mock.calls[0]?.[1].skipNetwork).toBe(true);
    expect(mocks.sources.mock.calls[0]?.[2]).toBe(false);
    expect(mocks.ai).not.toHaveBeenCalled(); expect(JSON.stringify(mocks.audit.mock.calls)).not.toContain("secret-query");
    expect(JSON.stringify(mocks.analyze.mock.calls)).not.toContain("secret-query");
    expect((await response.json()).data.guard.effectiveClassification).toBe("internal_sensitive");
  });
  it("blocks outbound enrichment when DNS reveals a private address", async () => {
    mocks.analyze.mockResolvedValue({ ...analysis, dns: { ...analysis.dns, a: ["10.0.0.1"] } });
    const response = await POST(request({ target: "example.com", includeAi: true }));
    expect(response.status).toBe(200); expect(mocks.sources.mock.calls[0]?.[2]).toBe(false); expect(mocks.ai).not.toHaveBeenCalled();
  });
  it("preserves full URL path for matching/enrichment and never visits the target", async () => {
    const response = await POST(request({ target: "https://pastebin.com/raw/2AGrG4i1", includeInfrastructure: false }));
    const body = await response.json(); expect(body.data.hunt.aptMatches[0]).toMatchObject({ actorName: "Amaranth-Dragon", matchType: "url_scheme_unknown" });
    expect(mocks.analyze.mock.calls[0]?.[0].target).toBe("pastebin.com");
    expect(mocks.sources.mock.calls[0]?.[0].value).toBe("https://pastebin.com/raw/2AGrG4i1");
  });
  it("retains a DNS relationship separately from an exact input match", async () => {
    mocks.analyze.mockResolvedValue({ ...analysis, dns: { ...analysis.dns, a: ["103.159.133.205"] }, lookupStatus: { dns: "ok", rdap: "skipped" } });
    const body = await (await POST(request({ target: "example.com" }))).json();
    expect(body.data.hunt.aptMatches).toHaveLength(1); expect(body.data.hunt.aptMatches[0].relation).toBe("dns_resolution");
    expect(body.data.hunt.evidence[0]).toMatchObject({ sourceId: "dns", relation: "dns_resolution" });
  });
  it("returns findings and a warning if audit storage fails", async () => {
    mocks.audit.mockRejectedValue(new Error("private DB secret"));
    const response = await POST(request()); const body = await response.json();
    expect(response.status).toBe(200); expect(body.data.hunt.limitations.join(" ")).toContain("audit belum tersimpan");
    expect(JSON.stringify(body)).not.toContain("private DB secret");
  });
  it.each([["unauthenticated", 401], ["inactive", 403]])("rejects %s before processing", async (status, code) => {
    mocks.auth.mockResolvedValue({ status, message: "Inactive" });
    expect((await POST(request())).status).toBe(code); expect((await GET()).status).toBe(code);
    expect(mocks.analyze).not.toHaveBeenCalled(); expect(mocks.sources).not.toHaveBeenCalled();
  });
  it("validates JSON, targets and sources before invoking external code", async () => {
    for (const body of [{ target: "invalid" }, { target: "https://user:secret@example.com" }, { target: "a".repeat(64) }, { target: "example.com", sources: ["unknown"] }]) {
      expect((await POST(request(body))).status).toBe(422);
    }
    expect((await POST(new Request("http://localhost", { method: "POST", body: "{" }))).status).toBe(422);
    expect(mocks.sources).not.toHaveBeenCalled();
  });
  it.each([
    "hr.winglobal.logistics@gmail.com",
    '"HRD PT WinGlobal" <hr.winglobal.logistics@gmail.com>',
    "mailto:hr.winglobal.logistics@gmail.com",
  ])("accepts direct email sender %s in phishing mode while rejecting credentialed URLs", async (emailTarget) => {
    const response = await POST(request({ target: emailTarget, includeAi: false }));
    expect(response.status).toBe(200);
    expect(mocks.analyze).toHaveBeenCalledWith(
      expect.objectContaining({ target: emailTarget }),
      expect.any(Object),
    );
  });
  it("limits each authenticated user independently and returns retry timing", async () => {
    const session = { status: "authenticated", session: { userId: crypto.randomUUID(), role: "soc_analyst" } };
    mocks.auth.mockResolvedValue(session);
    for (let i = 0; i < 5; i++) expect((await POST(request())).status).toBe(200);
    const sixth = await POST(request()); expect(sixth.status).toBe(429); expect(sixth.headers.get("retry-after")).toBeTruthy();
    expect(mocks.sources).toHaveBeenCalledTimes(5);
  });
  it("does not expose API keys in the configuration response", async () => {
    const response = await GET(); expect(response.status).toBe(200);
    const body = await response.json(); expect(body.sources).toHaveLength(5);
    for (const source of body.sources) expect(Object.keys(source).sort()).toEqual(["id", "name", "note", "ready"]);
  });
});
