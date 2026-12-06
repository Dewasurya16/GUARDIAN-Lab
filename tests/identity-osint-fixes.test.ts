import crypto from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IdentityNode, IdentityReport } from "@/features/identity-osint/types";
import { assessIdentityTrust } from "@/features/identity-osint/trust-score";
import { buildIdentityProfile } from "@/features/identity-osint/profile";
import { checkAbuseReports } from "@/lib/tools/abuse-reports";
import { expandEmail, extractContactsFromHtml } from "@/lib/tools/contact-osint";
import { clearHuntSourceCache } from "@/lib/tools/hunt-sources";

const md5 = (v: string) => crypto.createHash("md5").update(v).digest("hex");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function report(kind: IdentityReport["kind"], target: string, emails: string[] = []): IdentityReport {
  return { kind, target, checkedAt: "2026-12-01T00:00:00Z", sources: [], notices: [], searches: [], edges: [],
    nodes: [{ id: "target", label: target, kind: "target", evidence: "input", source: "Input", detail: "" },
      ...emails.map((e, i) => ({ id: `email-${i}`, label: e, kind: "email" as const, evidence: "input" as const, source: "Input gabungan", detail: "" }))] };
}

beforeEach(() => clearHuntSourceCache());

describe("bug 1: internal-domain emails never leave the server in the abuse check", () => {
  it("does not send an internal target email (built-in internal TLD) to StopForumSpam", async () => {
    const fetchImpl = vi.fn(async () => json({ success: 1 }));
    const result = await checkAbuseReports(report("email", "someone@corp.internal"), { fetchImpl, env: { ABUSECH_AUTH_KEY: "k" } });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result.sources.find(s => s.name === "StopForumSpam")?.message).not.toMatch(/1 username\/email diperiksa/);
    expect(result.sources.some(s => s.status === "blocked" && /internal/i.test(s.message))).toBe(true);
  });
  it("drops emails of INTERNAL_DOMAINS but still checks the public ones", async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request) => json({ success: 1, emailhash: [{ value: md5("p@gmail.com"), appears: 0 }] }));
    const input = report("username", "person", ["staff@instansi.go.id", "p@gmail.com"]);
    const result = await checkAbuseReports(input, { fetchImpl, env: { INTERNAL_DOMAINS: "instansi.go.id" } });
    expect(fetchImpl).toHaveBeenCalledOnce();
    const url = String(fetchImpl.mock.calls[0]![0]);
    expect(url).not.toContain(md5("staff@instansi.go.id"));
    expect(url).toContain(md5("p@gmail.com"));
  });
});

describe("bug 2: site-wide footer/nav contacts are not the account owner's", () => {
  it("ignores tel:/mailto: links inside <footer>, <nav> and <head>", () => {
    const page = `<html><head><link href="mailto:webmaster@other.example"></head><body>
      <nav><a href="mailto:press@other.example">Press</a></nav>
      <main><h1>player</h1><a href="mailto:player@example.org">mail me</a></main>
      <footer><span>Phone:</span> <a href="tel:+8224559903">+82 2-455-9903</a></footer></body></html>`;
    expect(extractContactsFromHtml(page, "https://op.gg/lol/summoners/player").map(c => c.value)).toEqual(["player@example.org"]);
  });
});

describe("bug 3: DNS MX outcomes are reflected on the domain node", () => {
  const fetchImpl = vi.fn(async () => new Response(null, { status: 404 }));
  const fresh = () => report("email", "a@example.com");
  const domainDetail = (r: IdentityReport) => r.nodes.find(n => n.kind === "domain")!.detail;

  it("treats a Null MX (RFC 7505) as a domain that accepts no email", async () => {
    const r = fresh();
    const { sources } = await expandEmail(r, "target", "a@example.com", { fetchImpl, resolveMx: async () => [{ exchange: "", priority: 0 }] });
    expect(domainDetail(r)).toMatch(/tidak memiliki record MX/);
    expect(domainDetail(r)).toMatch(/Null MX/);
    expect(sources.find(s => s.name === "DNS MX")?.status).toBe("empty");
  });
  it.each(["ENODATA", "ENOTFOUND"])("marks the domain node when the resolver throws %s", async (code) => {
    const r = fresh();
    const resolveMx = async () => { throw Object.assign(new Error(code), { code }); };
    await expandEmail(r, "target", "a@example.com", { fetchImpl, resolveMx });
    expect(domainDetail(r)).toMatch(/tidak memiliki record MX/);
  });
  it("lets the trust score raise the 'no MX' scam signal from a real resolver outcome", async () => {
    const r = fresh();
    await expandEmail(r, "target", "a@example.com", { fetchImpl, resolveMx: async () => { throw Object.assign(new Error("x"), { code: "ENOTFOUND" }); } });
    r.abuse = { checked: 1, hits: [] };
    expect(assessIdentityTrust(r).risks.scam.signals.map(s => s.label)).toContain("Domain email tanpa MX");
  });
  it("keeps a DNS failure (not an answer) unmarked", async () => {
    const r = fresh();
    await expandEmail(r, "target", "a@example.com", { fetchImpl, resolveMx: async () => { throw Object.assign(new Error("x"), { code: "ECONNREFUSED" }); } });
    expect(domainDetail(r)).not.toMatch(/tidak memiliki record MX/);
  });
});

describe("bug 4: a failed StopForumSpam lookup never reads as a clean abuse record", () => {
  it("never states 'no abuse reports' when StopForumSpam failed but a domain source answered", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) => String(url).includes("stopforumspam") ? new Response("", { status: 503 })
      : String(url).includes("urlhaus") ? json({ query_status: "no_results" }) : json({ query_status: "no_result", data: "none" }));
    const result = await checkAbuseReports(report("email", "cs@company.example"), { fetchImpl, env: { ABUSECH_AUTH_KEY: "k" } });
    expect(result.abuse?.incomplete).toBe(true);
    const profile: IdentityNode = { id: "p", label: "p", kind: "profile", evidence: "published", source: "Gravatar", detail: "", url: "https://gravatar.com/p",
      availability: { status: "available", reason: "", checkedAt: "" } };
    result.nodes.push(profile);
    result.trust = assessIdentityTrust(result);
    expect(buildIdentityProfile(result).findings.map(f => f.text).join(" ")).not.toMatch(/Tidak ada laporan penyalahgunaan/);
    // The same graph with a complete check does state it.
    const complete = { ...result, abuse: { ...result.abuse!, incomplete: false } };
    expect(buildIdentityProfile(complete).findings.map(f => f.text).join(" ")).toMatch(/Tidak ada laporan penyalahgunaan/);
  });
  it("still flags a strong report as a scam indication even if another source failed", async () => {
    const r = report("email", "cs@company.example");
    r.abuse = { checked: 1, incomplete: true, hits: [{ subjectNodeId: "target", subject: "domain", source: "ThreatFox", strength: "strong", detail: "" }] };
    expect(assessIdentityTrust(r)).toMatchObject({ verdict: "scam_indication", risks: { scam: { score: 70, level: "tinggi" } } });
  });
});
