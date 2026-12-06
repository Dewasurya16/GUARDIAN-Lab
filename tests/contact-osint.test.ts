import { describe, expect, it, vi } from "vitest";
import type { IdentityReport } from "@/features/identity-osint/types";
import { extractPublishedContacts, mergeSources, phoneMetadata, resolveMxWithFallback } from "@/lib/tools/contact-osint";
import { pivotPublishedContacts } from "@/lib/tools/identity-pivot";
import { lookupIdentity } from "@/lib/tools/identity-osint";
import { enrichAccountActivity } from "@/lib/tools/account-activity";

const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** Routes mocked public API calls by origin; anything else fails the test. */
function api(handlers: { gravatar?: () => Response; github?: (q: string) => Response }) {
  return vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.hostname === "api.gravatar.com") return handlers.gravatar?.() ?? new Response(null, { status: 404 });
    if (url.hostname === "api.github.com" && url.pathname === "/search/users") return handlers.github?.(url.searchParams.get("q")!) ?? jsonResponse({ total_count: 0, items: [] });
    throw new Error(`Unexpected request ${url.href}`);
  });
}

function usernameReport(profiles: { id: string; url: string; contacts: { kind: "email" | "phone"; value: string }[] }[]): IdentityReport {
  return {
    kind: "username", target: "person", checkedAt: "2026-12-01T00:00:00Z", sources: [], notices: [], searches: [],
    nodes: [{ id: "target", label: "person", kind: "target", evidence: "input", source: "Input", detail: "Target" },
      ...profiles.map(p => ({ id: p.id, label: p.id, kind: "profile" as const, evidence: "candidate" as const, source: "Maigret", detail: "Candidate", url: p.url,
        publishedContacts: p.contacts.map(c => ({ ...c, field: "bio", sourceUrl: p.url })) }))],
    edges: profiles.map(p => ({ from: "target", to: p.id, label: "kandidat", evidence: "candidate" as const })),
  };
}

describe("published contact extraction", () => {
  it("keeps literal emails and valid numbers only", () => {
    const contacts = extractPublishedContacts([
      { field: "bio", text: "Kontak: Jane.Doe@Example.com · WA 0812-3456-7890 · sejak 2019 · 123456" },
      { field: "email", text: "12345+person@users.noreply.github.com" },
      { field: "notes", text: "ops@soc.internal noreply@example.com" },
    ], "https://github.com/person", { internalDomains: ["soc.internal"] });
    expect(contacts).toEqual([
      { kind: "email", value: "jane.doe@example.com", field: "bio", sourceUrl: "https://github.com/person" },
      { kind: "phone", value: "+6281234567890", field: "bio", sourceUrl: "https://github.com/person" },
    ]);
  });
  it("decodes HTML profile text such as Mastodon notes", () => {
    expect(extractPublishedContacts([{ field: "bio", text: "<p>mail: me&#64;example.org</p>" }], "https://mastodon.social/@me")[0]?.value).toBe("me@example.org");
  });
  it("derives offline phone metadata and rejects invalid numbers", () => {
    expect(phoneMetadata("081234567890")).toMatchObject({ e164: "+6281234567890", country: "ID", typeLabel: "Seluler" });
    expect(phoneMetadata("+1 555")).toBeNull();
  });
});

describe("email and phone lookups", () => {
  it("joins Gravatar-linked and GitHub email accounts into one profile node", async () => {
    const fetchImpl = api({
      gravatar: () => jsonResponse({ profile_url: "https://gravatar.com/jane", display_name: "Jane", verified_accounts: [{ service_label: "GitHub", url: "https://github.com/Jane" }, { service_label: "Hidden", url: "https://x.com/jane", is_hidden: true }] }),
      github: () => jsonResponse({ total_count: 1, items: [{ login: "jane", html_url: "https://github.com/jane" }] }),
    });
    const report = await lookupIdentity({ target: "Jane@Example.com" }, { fetchImpl, resolveMx: async () => [{ exchange: "mx.example.com", priority: 10 }] });
    expect(report.kind).toBe("email");
    expect(report.target).toBe("jane@example.com");
    const github = report.nodes.filter(n => n.url && new URL(n.url).hostname === "github.com");
    expect(github).toHaveLength(1);
    expect(report.edges.filter(e => e.to === github[0]!.id).map(e => e.from).sort()).toEqual([report.nodes.find(n => n.source === "Gravatar")!.id, "target"].sort());
    expect(report.nodes.some(n => n.url === "https://x.com/jane")).toBe(false);
    expect(report.nodes.find(n => n.kind === "domain")?.detail).toContain("mx.example.com");
    expect(report.sources.map(s => [s.name, s.status])).toEqual(expect.arrayContaining([["Gravatar", "ok"], ["GitHub (email publik)", "ok"], ["DNS MX", "ok"]]));
  });
  it("reports provider rate limits as limited, not empty", async () => {
    const fetchImpl = api({ gravatar: () => new Response(null, { status: 429 }), github: () => new Response(null, { status: 403 }) });
    const report = await lookupIdentity({ target: "a@example.com" }, { fetchImpl, resolveMx: async () => [] });
    expect(report.sources.filter(s => s.name !== "DNS MX").every(s => s.status === "limited")).toBe(true);
  });
  it("retries Gravatar and GitHub when the first connection to each is reset", async () => {
    const reset = () => Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } });
    const handlers = api({ gravatar: () => new Response(null, { status: 404 }), github: () => jsonResponse({ total_count: 0, items: [] }) });
    const seen = new Set<string>();
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const host = new URL(String(input)).hostname;
      if (!seen.has(host)) { seen.add(host); throw reset(); }
      return handlers(input);
    });
    const report = await lookupIdentity({ target: "a@example.com" }, { fetchImpl: fetchImpl as unknown as typeof fetch, resolveMx: async () => [] });
    expect(report.sources.filter(s => s.name === "Gravatar" || s.name === "GitHub (email publik)").map(s => [s.name, s.status]))
      .toEqual(expect.arrayContaining([["Gravatar", "empty"], ["GitHub (email publik)", "empty"]]));
  });
  it("asks public DNS servers for MX records only when the system resolver cannot be reached", async () => {
    const records = [{ exchange: "mx.example.com", priority: 10 }];
    const refused = Object.assign(new Error("queryMx ECONNREFUSED example.com"), { code: "ECONNREFUSED" });
    const fallback = vi.fn(async () => records);
    await expect(resolveMxWithFallback("example.com", { system: async () => { throw refused; }, fallback })).resolves.toEqual(records);
    expect(fallback).toHaveBeenCalledWith("example.com");
    // "No MX record" is an answer, not a failure: it is never asked again elsewhere.
    const noData = Object.assign(new Error("queryMx ENODATA example.com"), { code: "ENODATA" });
    const unused = vi.fn(async () => records);
    await expect(resolveMxWithFallback("example.com", { system: async () => { throw noData; }, fallback: unused })).rejects.toBe(noData);
    expect(unused).not.toHaveBeenCalled();
  });
  it("describes phone numbers offline without any network request", async () => {
    const fetchImpl = vi.fn();
    const report = await lookupIdentity({ target: "0812 3456 7890", kind: "phone" }, { fetchImpl });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(report.target).toBe("+6281234567890");
    expect(report.nodes.find(n => n.kind === "phone_info")?.detail).toContain("Indonesia");
    expect(report.searches.map(s => s.url)).toContain("https://wa.me/6281234567890");
  });
  it("marks invalid phone numbers as empty", async () => {
    const report = await lookupIdentity({ target: "+1 555 0000", kind: "phone" });
    expect(report.sources[0]).toMatchObject({ name: "Metadata nomor", status: "empty" });
    expect(report.nodes).toHaveLength(1);
  });
});

describe("username → contact pivot", () => {
  it("merges a contact shared by two accounts and links accounts found through it", async () => {
    const fetchImpl = api({ github: () => jsonResponse({ total_count: 1, items: [{ login: "person", html_url: "https://github.com/person" }] }) });
    const report = usernameReport([
      { id: "gh", url: "https://github.com/person", contacts: [{ kind: "email", value: "p@example.com" }] },
      { id: "masto", url: "https://mastodon.social/@person", contacts: [{ kind: "email", value: "p@example.com" }, { kind: "phone", value: "+6281234567890" }] },
    ]);
    await pivotPublishedContacts(report, { fetchImpl, resolveMx: async () => [] });
    const email = report.nodes.filter(n => n.kind === "email");
    expect(email).toHaveLength(1);
    expect(report.edges.filter(e => e.to === email[0]!.id).map(e => e.from).sort()).toEqual(["gh", "masto"]);
    // GitHub search returns the already-found account: link it, do not duplicate it.
    expect(report.nodes.filter(n => n.url === "https://github.com/person")).toHaveLength(1);
    expect(report.edges).toContainEqual(expect.objectContaining({ from: email[0]!.id, to: "gh", evidence: "published" }));
    expect(report.nodes.find(n => n.kind === "phone_info")?.label).toBe("+6281234567890");
    expect(report.pivot).toMatchObject({ emails: 1, phones: 1, skipped: 0, depth: 1, inspected: 0 });
    expect(fetchImpl.mock.calls.filter(([url]) => String(url).includes("api.github.com"))).toHaveLength(1);
    const names = report.sources.map(s => s.name);
    expect(new Set(names).size).toBe(names.length);
  });
  it("caps the fan-out and reports skipped contacts", async () => {
    const fetchImpl = api({});
    const report = usernameReport([{ id: "gh", url: "https://github.com/person", contacts: Array.from({ length: 10 }, (_, i) => ({ kind: "email" as const, value: `p${i}@example.com` })) }]);
    await pivotPublishedContacts(report, { fetchImpl, resolveMx: async () => [] });
    expect(report.pivot).toMatchObject({ emails: 8, phones: 0, skipped: 2 });
    expect(fetchImpl.mock.calls.filter(([url]) => String(url).includes("api.github.com"))).toHaveLength(8);
  });
  it("records an empty pivot without calling providers when there are no new contacts", async () => {
    const fetchImpl = vi.fn();
    const report = usernameReport([{ id: "gh", url: "https://github.com/person", contacts: [] }]);
    await pivotPublishedContacts(report, { fetchImpl });
    expect(report.sources[0]).toMatchObject({ name: "Pivot kontak profil", status: "empty" });
    const email = { ...usernameReport([{ id: "gh", url: "https://github.com/person", contacts: [{ kind: "email", value: "p@example.com" }] }]), kind: "email" as const, target: "p@example.com" };
    email.nodes[0]!.label = email.target;
    await pivotPublishedContacts(email, { fetchImpl });
    expect(email.sources[0]).toMatchObject({ name: "Pivot kontak profil", status: "empty" });
    expect(email.edges).toContainEqual(expect.objectContaining({ from: "gh", to: "target", evidence: "published" }));
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it("collects the public GitHub profile email during account enrichment", async () => {
    const report = usernameReport([{ id: "gh", url: "https://github.com/person", contacts: [] }]);
    await enrichAccountActivity(report, { now: Date.parse("2026-12-01T00:00:00Z"), includeSocialProviders: false, request: async url => url.endsWith("/events/public?per_page=100")
      ? { status: 200, contentType: "application/json", body: "[]" }
      : { status: 200, contentType: "application/json", body: JSON.stringify({ login: "person", created_at: "2020-01-01T00:00:00Z", email: "Person@Example.com", bio: "call +62 812-3456-7890" }) } });
    expect(report.nodes[1]?.publishedContacts?.map(c => c.value)).toEqual(["person@example.com", "+6281234567890"]);
  });
});

describe("source aggregation", () => {
  it("combines repeated provider results into one status", () => {
    expect(mergeSources([{ name: "Gravatar", status: "ok", message: "a" }, { name: "Gravatar", status: "unavailable", message: "b" }, { name: "DNS MX", status: "empty", message: "c" }]))
      .toEqual([{ name: "Gravatar", status: "limited", message: "a b" }, { name: "DNS MX", status: "empty", message: "c" }]);
  });
});
