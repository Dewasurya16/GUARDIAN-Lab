import { describe, expect, it, vi } from "vitest";
import type { IdentityReport } from "@/features/identity-osint/types";
import { extractContactsFromHtml, handleFromProfileUrl, shortHash } from "@/lib/tools/contact-osint";
import { EXPANSION_LIMITS, pivotPublishedContacts } from "@/lib/tools/identity-pivot";
import { enrichAccountActivity } from "@/lib/tools/account-activity";
import { mergeExpansion } from "@/features/identity-osint/graph-merge";
import type { AccountRequest } from "@/lib/tools/public-account-request";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const html = (body: string) => ({ status: 200, contentType: "text/html", body: `<html><head><title>Profile</title></head><body>${body}</body></html>` });
const now = Date.parse("2026-12-01T00:00:00Z");

function usernameReport(profiles: { id: string; url: string; emails?: string[] }[]): IdentityReport {
  return { kind: "username", target: "person", checkedAt: "2026-12-01T00:00:00Z", sources: [], notices: [], searches: [],
    nodes: [{ id: "target", label: "person", kind: "target", evidence: "input", source: "Input", detail: "" },
      ...profiles.map(p => ({ id: p.id, label: p.id, kind: "profile" as const, evidence: "candidate" as const, source: "Maigret", detail: "", url: p.url,
        publishedContacts: (p.emails ?? []).map(value => ({ kind: "email" as const, value, field: "bio", sourceUrl: p.url })) }))],
    edges: profiles.map(p => ({ from: "target", to: p.id, label: "kandidat", evidence: "candidate" as const })) };
}

describe("contacts on arbitrary profile pages", () => {
  it("reads mailto/tel links and keyword numbers, but not the site's own address", () => {
    const contacts = extractContactsFromHtml(`<a href="mailto:Jane.Doe@example.org?subject=hi">mail</a> <a href="tel:+62 812-3456-7890">call</a>
      <p>WhatsApp: 0813 1111 2222 · dibuat 2019 · ID 1234567890</p><p>support@forum.example</p><script>var x="leak@example.net"</script>`, "https://forum.example/u/jane");
    expect(contacts.map(c => [c.kind, c.value, c.field])).toEqual([
      ["email", "jane.doe@example.org", "tautan email di halaman profil"],
      ["phone", "+6281234567890", "tautan telepon di halaman profil"],
      ["phone", "+6281311112222", "teks halaman profil"],
    ]);
  });
  it("treats a page listing many contacts as a directory", () => {
    expect(extractContactsFromHtml(["a", "b", "c", "d"].map(x => `<a href="mailto:${x}@example.org">${x}</a>`).join(""), "https://forum.example/members")).toEqual([]);
  });
  it("collects contacts from generic profile pages during enrichment", async () => {
    const report = usernameReport([{ id: "forum", url: "https://forum.example/u/person" }]);
    await enrichAccountActivity(report, { now, includeSocialProviders: false, request: async () => html(`<h1>person</h1><a href="mailto:person@example.org">email</a>`) });
    expect(report.nodes[1]?.publishedContacts?.map(c => c.value)).toEqual(["person@example.org"]);
  });
  it.each([
    ["https://github.com/Jane", "Jane"], ["https://mastodon.social/@jane", "jane"], ["https://forum.example/u/jane", "jane"],
    ["https://forum.example/profile.php?id=1", null], ["https://example.com/a/b/c", null],
  ])("reads the handle of %s", (url, handle) => expect(handleFromProfileUrl(url)).toBe(handle));
});

describe("multi-hop expansion", () => {
  it.each([
    ["email", "person@example.org"],
    ["phone", "+6281234567890"],
  ] as const)("reuses the %s root and follows other contacts from the linked profile", async (kind, target) => {
    const report = usernameReport([{ id: "gh", url: "https://github.com/person", emails: ["other@example.org", "private@corp.internal"] }]);
    report.kind = kind;
    report.target = target;
    report.nodes[0]!.label = target;
    const profile = report.nodes[1]!;
    profile.publishedContacts!.push(
      { kind, value: target, field: "bio", sourceUrl: profile.url! },
      { kind, value: target, field: "kolom profil", sourceUrl: profile.url! },
    );
    const fetchImpl = vi.fn<typeof fetch>(async input => new URL(String(input)).hostname === "api.gravatar.com"
      ? new Response(null, { status: 404 })
      : json({ total_count: 0, items: [] }));
    await pivotPublishedContacts(report, { fetchImpl, internalDomains: ["corp.internal"], resolveMx: async () => [], now });

    expect(report.nodes.filter(node => node.label === target)).toHaveLength(1);
    expect(report.nodes.some(node => node.label === "private@corp.internal")).toBe(false);
    expect(report.edges.filter(edge => edge.from === "gh" && edge.to === "target").map(edge => edge.label))
      .toEqual(expect.arrayContaining([expect.stringContaining("bio"), expect.stringContaining("kolom profil")]));
    expect(report.pivot).toMatchObject({ emails: 1, phones: 0, skipped: 0 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("follows email → linked account → its contacts → next email, and joins shared handles", async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.hostname === "api.gravatar.com") return json({ profile_url: "https://gravatar.com/jane", verified_accounts: [{ service_label: "Forum", url: "https://forum.example/u/jane" }] });
      return json({ total_count: 0, items: [] });
    });
    const request = vi.fn<AccountRequest>(async url => url.includes("forum.example") ? html(`<a href="mailto:jane.b@example.org">mail</a>`) : html("<p>Gravatar</p>"));
    const report = usernameReport([{ id: "gh", url: "https://github.com/person", emails: ["jane@example.org"] }]);
    await pivotPublishedContacts(report, { fetchImpl, request, resolveMx: async () => [], now });

    expect(report.pivot).toMatchObject({ emails: 2, depth: 2, inspected: 2 });
    const forum = report.nodes.find(n => n.url === "https://forum.example/u/jane")!;
    expect(forum.availability?.status).toBe("available");
    const second = report.nodes.find(n => n.kind === "email" && n.label === "jane.b@example.org")!;
    expect(report.edges).toContainEqual(expect.objectContaining({ from: forum.id, to: second.id, evidence: "published" }));
    // Gravatar and the forum both use the handle "jane": one username node, two edges.
    const jane = report.nodes.filter(n => n.kind === "username");
    expect(jane.map(n => n.label)).toEqual(["jane"]);
    expect(report.edges.filter(e => e.to === jane[0]!.id)).toHaveLength(2);
    expect(new Set(report.sources.map(s => s.name)).size).toBe(report.sources.length);
  });
  it("keeps the location of a GitHub account found during expansion", async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => new URL(String(input)).hostname === "api.gravatar.com"
      ? json({ profile_url: "https://gravatar.com/jane", verified_accounts: [{ service_label: "GitHub", url: "https://github.com/janedev" }] })
      : json({ total_count: 0, items: [] }));
    const api = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    const request = vi.fn<AccountRequest>(async url => url.startsWith("https://api.github.com/users/janedev")
      ? api(url.includes("/events") ? [] : { login: "janedev", location: "Makassar" }) : html("<p>Gravatar</p>"));
    const report = usernameReport([{ id: "gh", url: "https://github.com/person", emails: ["jane@example.org"] }]);
    await pivotPublishedContacts(report, { fetchImpl, request, resolveMx: async () => [], now });
    const found = report.nodes.find(n => n.url === "https://github.com/janedev")!;
    expect(found.locationSignals).toEqual([{ kind: "profile_location", value: "Makassar", source: "GitHub (lokasi profil)" }]);
  });
  it("does not call the expansion cut short when only the background email footprint outlived its budget", async () => {
    // The 40 s pivot budget runs out while the user-scanner email scan (its own budget) is still going.
    const realTimeout = AbortSignal.timeout.bind(AbortSignal);
    const budget = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockImplementation(ms => (ms === EXPANSION_LIMITS.timeoutMs ? budget.signal : realTimeout(ms)));
    const fetchImpl = vi.fn(async (input: string | URL | Request) => new URL(String(input)).hostname === "api.gravatar.com" ? new Response(null, { status: 404 }) : json({ total_count: 0, items: [] }));
    const run = vi.fn(async () => { await new Promise(resolve => setTimeout(resolve, 30)); budget.abort(); return { error: "late" }; });
    const report = usernameReport([{ id: "gh", url: "https://github.com/person", emails: ["jane@example.org"] }]);
    await pivotPublishedContacts(report, { fetchImpl, request: async () => html("<p>x</p>"), resolveMx: async () => [], now, userScanner: { enabled: true, run } });
    expect(run).toHaveBeenCalled();
    const pivot = report.sources.find(s => s.name === "Pivot kontak profil")!;
    expect(pivot.status).toBe("ok");
    expect(pivot.message).not.toMatch(/batas waktu/);
  });
  it("does not call paid providers or inspect beyond the depth limit", async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => new URL(String(input)).hostname === "api.gravatar.com"
      ? json({ profile_url: "https://gravatar.com/jane", verified_accounts: [{ service_label: "X", url: "https://x.com/jane" }] })
      : json({ total_count: 0, items: [] }));
    const request = vi.fn<AccountRequest>(async () => html(""));
    const report = usernameReport([{ id: "gh", url: "https://github.com/person", emails: ["jane@example.org"] }]);
    await pivotPublishedContacts(report, { fetchImpl, request, resolveMx: async () => [], now });
    expect(request.mock.calls.map(([url]) => url).some(url => url.includes("x.com"))).toBe(false);
    expect(report.nodes.some(n => n.url === "https://x.com/jane")).toBe(true);
  });
});

describe("manual expansion merge", () => {
  it("anchors the follow-up on the clicked node and collapses shared accounts and contacts", () => {
    const usernameId = `username-${shortHash("jane")}`, emailId = `email-${shortHash("jane@example.org")}`;
    const base = usernameReport([{ id: "maigret-0", url: "https://github.com/jane" }]);
    base.nodes.push({ id: usernameId, label: "jane", kind: "username", evidence: "published", source: "Handle akun", detail: "" },
      { id: emailId, label: "jane@example.org", kind: "email", evidence: "published", source: "Profil publik", detail: "" });
    base.abuse = { checked: 1, hits: [] };
    const addition = usernameReport([{ id: "maigret-0", url: "https://www.github.com/Jane/" }, { id: "maigret-1", url: "https://forum.example/u/jane" }]);
    addition.target = "jane";
    addition.nodes.push({ id: emailId, label: "jane@example.org", kind: "email", evidence: "published", source: "Profil publik", detail: "" });
    addition.edges.push({ from: "maigret-1", to: emailId, label: "email dipublikasikan", evidence: "published" });
    addition.abuse = { checked: 1, hits: [{ subjectNodeId: "target", subject: "username", source: "StopForumSpam", strength: "weak", detail: "" }] };

    const merged = mergeExpansion(base, addition, usernameId);
    expect(merged.nodes.filter(n => n.url?.toLowerCase().includes("github.com/jane"))).toHaveLength(1);
    expect(merged.nodes.filter(n => n.id === emailId)).toHaveLength(1);
    expect(merged.edges).toContainEqual(expect.objectContaining({ from: usernameId, to: "maigret-0" }));
    expect(merged.edges).toContainEqual(expect.objectContaining({ from: usernameId, to: "x1-maigret-1" }));
    expect(merged.edges).toContainEqual(expect.objectContaining({ from: "x1-maigret-1", to: emailId }));
    expect(merged.abuse).toEqual({ checked: 2, hits: [expect.objectContaining({ subjectNodeId: usernameId })] });
    expect(merged.expansions).toEqual([expect.objectContaining({ nodeId: usernameId, target: "jane", addedNodes: 1 })]);
    expect(merged.trust?.version).toBe("trust-v6");
    expect(base.expansions).toBeUndefined();
  });
});

describe("pivot without the contact lookup", () => {
  it("still links and registration-checks published emails but does not call Gravatar/GitHub/DNS", async () => {
    const report = usernameReport([{ id: "p1", url: "https://forum.example/u/person", emails: ["x@example.com"] }]);
    const fetchImpl = vi.fn<typeof fetch>(async () => json({}, 404));
    const resolveMx = vi.fn(async () => []);
    const run = vi.fn(async () => ({ invalid: true }));
    await pivotPublishedContacts(report, { now, fetchImpl, resolveMx, lookupContacts: false, registrations: { enabled: true, run }, userScanner: false });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(resolveMx).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledTimes(1);
    expect(report.nodes.some(n => n.kind === "email" && n.label === "x@example.com")).toBe(true);
  });
});
