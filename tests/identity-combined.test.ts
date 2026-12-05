import { describe, expect, it, vi } from "vitest";
import { IdentityRequestSchema, lookupIdentity, markCombinedCorroboration } from "@/lib/tools/identity-osint";
import type { IdentityReport } from "@/features/identity-osint/types";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const result = (findings: object[]) => ({ version: "test", checked: findings.length, findings });
const fetchImpl = vi.fn(async (input: string | URL | Request) => {
  const url = new URL(String(input));
  if (url.hostname === "api.github.com") return json({ total_count: 1, items: [{ login: "jane", html_url: "https://github.com/jane" }] });
  return new Response(null, { status: 404 });
}) as unknown as typeof fetch;

describe("combined username + email + phone lookup", () => {
  it("does not infer ownership through a shared handle or another candidate hop", () => {
    const report: IdentityReport = {
      kind: "username", target: "jane", checkedAt: "2026-12-01", sources: [], searches: [], notices: [],
      nodes: [
        { id: "target", kind: "target", label: "jane", evidence: "input", source: "Input", detail: "" },
        { id: "social", kind: "profile", label: "Social", evidence: "candidate", source: "Sherlock", detail: "" },
        { id: "dev", kind: "profile", label: "Dev", evidence: "published", source: "Gravatar", detail: "" },
        { id: "handle", kind: "username", label: "shared", evidence: "published", source: "Handle akun", detail: "" },
        { id: "email", kind: "email", label: "jane@example.org", evidence: "input", source: "Input", detail: "" },
      ],
      edges: [
        { from: "target", to: "email", label: "input", evidence: "input" },
        { from: "target", to: "social", label: "username sama", evidence: "candidate" },
        { from: "social", to: "handle", label: "handle", evidence: "published" },
        { from: "dev", to: "handle", label: "handle", evidence: "published" },
        { from: "social", to: "dev", label: "profil mungkin sama", evidence: "candidate" },
        { from: "email", to: "dev", label: "email publik", evidence: "published" },
      ],
      combined: { inputs: [{ kind: "email", value: "jane@example.org", nodeId: "email" }], corroborated: [] },
    };
    markCombinedCorroboration(report);
    expect(report.combined?.corroborated).toEqual([]);

    report.edges.push({ from: "social", to: "email", label: "email di bio", evidence: "published" });
    markCombinedCorroboration(report);
    expect(report.combined?.corroborated).toEqual(["email"]);
  });

  it("puts all three inputs in one graph and marks only source-linked inputs as corroborated", async () => {
    const report = await lookupIdentity({ target: "jane", kind: "username", email: "Jane@Example.com", phone: "0812 3456 7890" }, {
      fetchImpl, resolveMx: async () => [],
      run: async () => result([{ site: "GitHub", url: "https://github.com/jane", status: "Claimed" }]), runSherlock: async () => result([]),
    });
    const email = report.nodes.find(n => n.kind === "email")!;
    const phone = report.nodes.find(n => n.kind === "phone_info" && n.evidence === "input")!;
    expect(email).toMatchObject({ label: "jane@example.com", evidence: "input" });
    expect(phone.label).toBe("+6281234567890");
    expect(report.edges.filter(e => e.from === "target" && e.evidence === "input").map(e => e.to).sort()).toEqual([email.id, phone.id].sort());
    // The GitHub account found by username is the same node the email search links to.
    expect(report.nodes.filter(n => n.kind === "profile" && n.url?.includes("github.com"))).toHaveLength(1);
    markCombinedCorroboration(report);
    expect(report.combined).toMatchObject({ inputs: [{ kind: "email" }, { kind: "phone" }], corroborated: [email.id] });
  });

  it("starts the extra email's user-scanner run together with the username engines, not after them", async () => {
    // Each scan takes minutes in production; run one after the other they exceed the request budget.
    const events: string[] = [];
    const scan = vi.fn(async (kind: "username" | "email", value: string) => {
      events.push(`scan:${kind}`);
      return { engine: "user-scanner", version: "t", kind, target: value, checked: 1, found: 0, registeredCount: 0, errors: 0, accounts: [], registered: [] };
    });
    const report = await lookupIdentity({ target: "jane", kind: "username", email: "jane@example.com" }, {
      fetchImpl, resolveMx: async () => [],
      run: async () => { await new Promise(resolve => setTimeout(resolve, 30)); events.push("maigret:done"); return result([]); },
      runSherlock: async () => result([]),
      userScanner: { enabled: true, run: scan },
    });
    expect(events.indexOf("scan:email")).toBeGreaterThan(-1);
    expect(events.indexOf("scan:email")).toBeLessThan(events.indexOf("maigret:done"));
    expect(scan).toHaveBeenCalledTimes(2);
    expect(report.userScanner?.runs.map(r => `${r.kind}:${r.status}`).sort()).toEqual(["email:ok", "username:ok"]);
  });

  it("rejects a second value of the primary kind and invalid extras", () => {
    expect(IdentityRequestSchema.safeParse({ target: "a@b.com", email: "c@d.com" }).success).toBe(false);
    expect(IdentityRequestSchema.safeParse({ target: "jane", email: "not-an-email" }).success).toBe(false);
    expect(IdentityRequestSchema.safeParse({ target: "jane", phone: "12" }).success).toBe(false);
    expect(IdentityRequestSchema.safeParse({ target: "jane", email: "", phone: "" }).success).toBe(true);
  });
});
