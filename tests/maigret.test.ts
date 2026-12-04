import { describe, expect, it, vi } from "vitest";
import { IdentityRequestSchema, lookupIdentity } from "@/lib/tools/identity-osint";
vi.mock("@/lib/tools/sherlock", () => ({scanWithSherlock: async (report: object) => report}));

const result = { version: "0.6.7", checked: 4, findings: [
  { site: "GitHub", url: "https://github.com/example", status: "Claimed" },
  { site: "Absent", url: "https://example.com/absent", status: "Available" },
  { site: "Blocked", url: "https://example.com/blocked", status: "Unknown" },
  { site: "Invalid", url: "https://example.com/invalid", status: "Illegal" },
] };

describe("Maigret identity lookup", () => {
  it.each(["Ricki Agung", "--help", "user;whoami", "name\nprivate", "user/path"])("rejects invalid username %s", target => {
    expect(IdentityRequestSchema.safeParse({ target, kind: "username" }).success).toBe(false);
  });
  it("supports explicit numeric handles and detects ordinary usernames", async () => {
    const run = vi.fn().mockResolvedValue(result);
    const report = await lookupIdentity({ target: "ricki.agung_336" }, { run });
    expect(report.kind).toBe("username");
    expect(run).toHaveBeenCalledWith("ricki.agung_336", undefined);
    expect(IdentityRequestSchema.safeParse({target:"123456",kind:"username"}).success).toBe(true);
  });
  it.each(["test@example.com", "+6281234567890", "staff@corp.internal"])("never converts email or phone identifiers to usernames: %s", async target => {
    const run = vi.fn();
    const fetchImpl = vi.fn(async () => new Response(null, { status: 404 }));
    const report = await lookupIdentity({ target }, { run, fetchImpl, resolveMx: async () => [] });
    expect(run).not.toHaveBeenCalled();
    expect(report.sources.map(s => s.name)).not.toContain("Maigret");
  });
  it("blocks internal email domains before any public request", async () => {
    const fetchImpl = vi.fn();
    const report = await lookupIdentity({ target: "staff@corp.internal" }, { fetchImpl });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(report.sources[0]?.status).toBe("blocked");
    expect(report.nodes).toHaveLength(1);
  });
  it("maps only claimed accounts into graph and keeps unknowns partial", async () => {
    const report = await lookupIdentity({target:"example"}, {run:async()=>result});
    expect(report.nodes.filter(n=>n.kind==="profile")).toHaveLength(1);
    expect(report.nodes.find(n=>n.id==="maigret-0")?.url).toBe("https://github.com/example");
    expect(report.edges[0]).toMatchObject({from:"target",evidence:"candidate"});
    expect(report.edges).toHaveLength(1);
    expect(report.sources[0]?.status).toBe("limited");
  });
  it("does not render unsafe URLs or duplicate profile URLs", async () => {
    const findings=[result.findings[0],result.findings[0],{site:"Local",url:"https://127.0.0.1/x",status:"Claimed"},{site:"Script",url:"javascript:alert(1)",status:"Claimed"}];
    const report=await lookupIdentity({target:"example"},{run:async()=>({...result,findings})});
    expect(report.nodes.filter(n=>n.kind==="profile")).toHaveLength(1);
    expect(JSON.stringify(report)).not.toMatch(/127\.0\.0\.1|javascript:/);
  });
  it.each(["MAIGRET_NOT_INSTALLED","PYTHON_NOT_FOUND","MAIGRET_TIMEOUT","secret traceback"])("handles process failures without leaking details: %s",async message=>{
    const report=await lookupIdentity({target:"example"},{run:async()=>{throw new Error(message);}});
    expect(["blocked","unavailable"]).toContain(report.sources[0]?.status);
    expect(JSON.stringify(report)).not.toContain("secret traceback");
    expect(report.nodes).toHaveLength(1);
  });
  it("marks successful all-negative searches empty",async()=>{
    const report=await lookupIdentity({target:"example"},{run:async()=>({version:"0.6.7",checked:1,findings:[result.findings[1]]})});
    expect(report.sources[0]?.status).toBe("empty");
  });
  it.each([{checked:0,findings:[]},{checked:1,findings:[]},{checked:1,findings:[{site:"bad",url:"https://example.com",status:"invalid"}]}])("rejects malformed or incomplete results",async payload=>{
    const report=await lookupIdentity({target:"example"},{run:async()=>({version:"0.6.7",...payload})});
    expect(report.sources[0]?.status).toBe("unavailable");
  });
});
