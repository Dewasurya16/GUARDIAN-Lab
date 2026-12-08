import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IdentityReport } from "@/features/identity-osint/types";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), lookup: vi.fn(), audit: vi.fn(), ai: vi.fn(), activity: vi.fn(), abuse: vi.fn(), record: vi.fn() }));
vi.mock("@/features/soc-workspace/scan-history", () => ({ recordCompletedScanJob: mocks.record }));
vi.mock("@/lib/tools/abuse-reports", () => ({ checkAbuseReports: mocks.abuse }));
vi.mock("@/lib/tools/account-activity", () => ({ enrichAccountActivity: mocks.activity }));
vi.mock("@/lib/auth/session", () => ({ getCurrentAnalystSession: mocks.auth }));
vi.mock("@/features/soc-workspace/repository", () => ({ getSocWorkspaceRepository: () => ({ appendAuditLog: mocks.audit }) }));
vi.mock("@/lib/ai/identity-profiler", () => ({ profileIdentityWithAi: mocks.ai }));
vi.mock("@/lib/tools/identity-osint", async (original) => ({ ...await original<object>(), lookupIdentity: mocks.lookup }));
import { POST } from "@/app/api/modules/osint/identity/route";

let user = 0;
const request = (body: unknown = { target: "private@example.com" }) => new Request("http://localhost/api/modules/osint/identity", { method: "POST", body: JSON.stringify(body) });
const report: IdentityReport = { kind: "email", target: "private@example.com", checkedAt: "2026-01-01T00:00:00Z", nodes: [], edges: [], sources: [{ name: "GitHub", status: "empty", message: "none" }], notices: [], searches: [] };

beforeEach(() => {
  mocks.auth.mockResolvedValue({ status: "authenticated", session: { userId: `test-${++user}` } });
  mocks.lookup.mockImplementation(async () => structuredClone(report));
  mocks.ai.mockResolvedValue({status:"skipped",message:"No candidates",evidence:[]});
  mocks.activity.mockImplementation(async data=>data);
  mocks.abuse.mockImplementation(async data=>{data.abuse={checked:1,hits:[]};return data;});
  mocks.audit.mockResolvedValue(undefined);
});

describe("identity endpoint access and audit", () => {
  it("keeps no scan history: the result goes back to the analyst and only the audit entry stays", async () => {
    expect((await POST(request())).status).toBe(200);
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.audit).toHaveBeenCalledOnce();
  });

  it("calculates account scores independently of the AI service", async () => {
    mocks.activity.mockImplementation(async data => {
      data.nodes.push({id:"x",kind:"profile",label:"X",url:"https://x.com/example",source:"Test",evidence:"candidate",detail:"Test",activity:{source:"Test",sourceUrl:"https://x.com/example",checkedAt:report.checkedAt,createdAt:"2025-01-01",accountAgeDays:400,totalPosts:1000,sampleKind:"posts",sampleSize:30,windowHours:29,postsPerDay:24,medianIntervalMinutes:60,intervalVariation:0,sampledTimestamps:[],limitations:[]}});
      return data;
    });
    const response = await POST(request({target:"example",includeAi:false,includeSocialProviders:true}));
    const body = await response.json();
    expect(body.data.nodes[0].botAssessment).toMatchObject({score:59,coverage:80,version:"heuristic-v1"});
    expect(mocks.ai).not.toHaveBeenCalled();
    expect(mocks.activity.mock.calls[0]?.[1].includeSocialProviders).toBe(true);
  });
  it("passes activity assessments to AI and returns them without logging queried handles",async()=>{
    mocks.activity.mockImplementation(async data=>{data.filtering={checkedProfiles:1,removedProfiles:0,unverifiedProfiles:0,uncheckedProfiles:0};return data;});
    const response=await POST(request({target:"example",includeAi:true}));
    expect((await response.json()).data.filtering.checkedProfiles).toBe(1);
    expect(mocks.ai.mock.calls[0]?.[0].filtering.checkedProfiles).toBe(1);
    expect(JSON.stringify(mocks.audit.mock.calls)).not.toContain("checkedProfiles");
  });
  it("can disable AI without discarding scan results", async () => {
    const response=await POST(request({target:"example",includeAi:false}));
    expect(response.status).toBe(200);
    expect(mocks.ai).not.toHaveBeenCalled();
    expect(mocks.activity).toHaveBeenCalledOnce();
    expect(mocks.activity.mock.calls[0]?.[1].includeSocialProviders).toBe(false);
    expect((await response.json()).data.ai).toBeUndefined();
  });
  it("returns successful Maigret results when AI is unavailable", async () => {
    mocks.ai.mockResolvedValue({status:"unavailable",message:"Quota unavailable",evidence:[]});
    const response=await POST(request({target:"example",includeAi:true}));
    expect(response.status).toBe(200);
    expect(mocks.activity.mock.calls[0]?.[1].includeSocialProviders).toBe(true);
    expect((await response.json()).data.ai.status).toBe("unavailable");
    expect(mocks.audit.mock.calls[0]?.[0].metadata.aiStatus).toBe("unavailable");
  });
  it.each([ ["unauthenticated", 401], ["inactive", 403] ])("rejects %s before invoking providers", async (status, code) => {
    mocks.auth.mockResolvedValue({ status, message: "Inactive" });
    expect((await POST(request())).status).toBe(code);
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });
  it("rejects malformed JSON and invalid inputs", async () => {
    expect((await POST(new Request("http://localhost", { method: "POST", body: "{" }))).status).toBe(422);
    expect((await POST(request({ target: "a" }))).status).toBe(422);
    expect(mocks.lookup).not.toHaveBeenCalled();
  });
  it("answers 503 (try again), not 'log in again', when the login service could not be reached", async () => {
    mocks.auth.mockResolvedValueOnce({ status: "unauthenticated", reason: "unavailable" });
    const response = await POST(request());
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.error.code).toBe("SESSION_CHECK_UNAVAILABLE");
    expect(body.error.message).not.toMatch(/login kembali/i);
    expect(mocks.lookup).not.toHaveBeenCalled();
    mocks.auth.mockResolvedValueOnce({ status: "unauthenticated" });
    expect((await POST(request())).status).toBe(401);
  });
  it("returns results without caching and audits without target/contact details", async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await response.json()).data.target).toBe(report.target);
    expect(mocks.audit).toHaveBeenCalledOnce();
    expect(JSON.stringify(mocks.audit.mock.calls)).not.toContain(report.target);
    expect(mocks.audit.mock.calls[0]?.[0]).toMatchObject({ dataClassification: "internal_sensitive", metadata: { kind: "email", abuseHits: 0 } });
  });
  it("audits the selected tool IDs and preset, not the queried values", async () => {
    await POST(request({ target: "private@example.com", tools: ["contact_lookup", "holehe"] }));
    expect(mocks.audit.mock.calls[0]?.[0].metadata).toMatchObject({ tools: ["contact_lookup", "holehe"], toolPreset: "custom" });
    expect(JSON.stringify(mocks.audit.mock.calls)).not.toContain("private@example.com");
  });
  it("adds a trust assessment after the abuse check", async () => {
    const body = await (await POST(request())).json();
    expect(mocks.abuse).toHaveBeenCalledOnce();
    expect(body.data.trust).toMatchObject({ version: "trust-v6", verdict: "insufficient_data" });
  });
  it("limits a user to five lookups per minute", async () => {
    for (let i = 0; i < 5; i++) expect((await POST(request())).status).toBe(200);
    expect((await POST(request())).status).toBe(429);
    expect(mocks.lookup).toHaveBeenCalledTimes(5);
  });
  it("does not expose server errors", async () => {
    mocks.lookup.mockRejectedValueOnce(new Error("secret server detail"));
    const response = await POST(request());
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("secret server detail");
  });
});
