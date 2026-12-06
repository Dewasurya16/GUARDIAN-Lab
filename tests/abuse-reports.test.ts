import crypto from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IdentityReport } from "@/features/identity-osint/types";
import { checkAbuseReports } from "@/lib/tools/abuse-reports";
import { clearHuntSourceCache } from "@/lib/tools/hunt-sources";

const md5 = (v: string) => crypto.createHash("md5").update(v).digest("hex");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function report(kind: IdentityReport["kind"], target: string, emails: string[] = []): IdentityReport {
  return { kind, target, checkedAt: "2026-12-01T00:00:00Z", sources: [], notices: [], searches: [], edges: [],
    nodes: [{ id: "target", label: target, kind: "target", evidence: "input", source: "Input", detail: "" },
      ...emails.map((e, i) => ({ id: `email-${i}`, label: e, kind: "email" as const, evidence: "published" as const, source: "Profil publik", detail: "" }))] };
}

beforeEach(() => clearHuntSourceCache());

describe("abuse report check", () => {
  it("sends emails only as hashes and maps username/email hits into the graph", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      expect(String(url)).not.toContain("p@gmail.com");
      return json({ success: 1, username: [{ value: "person", appears: 1, frequency: 3, confidence: 40, lastseen: "2026-11-01 10:00:00" }], emailhash: [{ value: md5("p@gmail.com"), appears: 1, frequency: 12, confidence: 90 }] });
    });
    const result = await checkAbuseReports(report("username", "person", ["p@gmail.com"]), { fetchImpl, env: {} });
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(String(fetchImpl.mock.calls[0]![0])).toContain(md5("p@gmail.com"));
    expect(result.abuse?.hits.map(h => [h.subject, h.strength])).toEqual([["username", "weak"], ["email", "strong"]]);
    expect(result.abuse?.checked).toBe(2);
    const reportNodes = result.nodes.filter(n => n.kind === "report");
    expect(reportNodes).toHaveLength(2);
    expect(result.edges).toContainEqual(expect.objectContaining({ from: "email-0", to: reportNodes[1]!.id, evidence: "published" }));
    expect(result.abuse?.hits[0]?.lastSeen).toBe("2026-11-01T10:00:00.000Z");
  });
  it("does not treat a failed lookup as a clean result", async () => {
    const result = await checkAbuseReports(report("username", "person"), { fetchImpl: vi.fn(async () => new Response("", { status: 503 })), env: {} });
    expect(result.abuse).toEqual({ checked: 0, hits: [], incomplete: true });
    expect(result.sources.find(s => s.name === "StopForumSpam")?.status).toBe("unavailable");
    expect(result.nodes.some(n => n.kind === "report")).toBe(false);
  });
  it("retries StopForumSpam and the domain lookups when the first connection to each host is reset", async () => {
    const reset = () => Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } });
    const seen = new Set<string>();
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      const host = new URL(String(url)).hostname;
      if (!seen.has(host)) { seen.add(host); throw reset(); }
      return host.includes("urlhaus") ? json({ query_status: "no_results" }) : host.includes("threatfox") ? json({ query_status: "no_result", data: "none" })
        : json({ success: 1, username: [{ value: "person", appears: 0 }], emailhash: [{ value: md5("cs@company.example"), appears: 0 }] });
    });
    const result = await checkAbuseReports(report("username", "person", ["cs@company.example"]), { fetchImpl, env: { ABUSECH_AUTH_KEY: "k" } });
    expect(result.sources.find(s => s.name === "StopForumSpam")?.status).not.toBe("unavailable");
    expect(result.abuse?.incomplete).toBeFalsy();
    expect(result.sources.filter(s => /URLhaus/.test(s.name)).map(s => s.status)).not.toContain("unavailable");
  });
  it("flags disposable domains without querying threat intel for them or for webmail", async () => {
    const fetchImpl = vi.fn(async () => json({ success: 1, emailhash: [{ value: md5("x@mailinator.com"), appears: 0 }, { value: md5("y@gmail.com"), appears: 0 }] }));
    const result = await checkAbuseReports(report("email", "x@mailinator.com", ["y@gmail.com"]), { fetchImpl, env: { ABUSECH_AUTH_KEY: "k" } });
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(result.abuse?.hits).toEqual([expect.objectContaining({ source: "Domain sekali pakai", strength: "weak", subjectNodeId: "target" })]);
  });
  it("reports a malicious email domain from URLhaus when configured", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) => String(url).includes("urlhaus")
      ? json({ query_status: "ok", host: "bad-shop.example", urls: [{ id: 1, url: "https://bad-shop.example/a.exe", urlhaus_reference: "https://urlhaus.abuse.ch/url/1/" }] })
      : String(url).includes("threatfox") ? json({ query_status: "no_result", data: "none" })
      : json({ success: 1, emailhash: [{ value: md5("cs@bad-shop.example"), appears: 0 }] }));
    const result = await checkAbuseReports(report("email", "cs@bad-shop.example"), { fetchImpl, env: { ABUSECH_AUTH_KEY: "k" } });
    expect(result.abuse?.hits).toEqual([expect.objectContaining({ source: "URLhaus", subject: "domain", strength: "weak" })]);
    expect(result.abuse?.checked).toBe(2);
  });
  it("marks domain reputation blocked when no abuse.ch key is configured", async () => {
    const fetchImpl = vi.fn(async () => json({ success: 1, emailhash: [{ value: md5("cs@company.example"), appears: 0 }] }));
    const result = await checkAbuseReports(report("email", "cs@company.example"), { fetchImpl, env: {} });
    expect(result.sources.find(s => s.name.startsWith("URLhaus"))?.status).toBe("blocked");
    expect(result.abuse?.checked).toBe(1);
  });
  it("points phone targets to manual report checks without claiming a result", async () => {
    const result = await checkAbuseReports(report("phone", "+6281234567890"), { fetchImpl: vi.fn(), env: {} });
    expect(result.sources.find(s => s.name === "Laporan nomor telepon")?.status).toBe("unavailable");
    expect(result.searches.map(s => s.url)).toContain("https://cekrekening.id/home");
    expect(result.abuse?.checked).toBe(0);
  });
});
