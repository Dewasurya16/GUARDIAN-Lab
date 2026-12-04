import { describe, expect, it, vi } from "vitest";
import type { IdentityReport } from "@/features/identity-osint/types";
import { assessIdentityTrust } from "@/features/identity-osint/trust-score";
import { attachPublishedContacts } from "@/lib/tools/identity-pivot";
import { runUserScanner, startUserScanner, USER_SCANNER_LIMITS } from "@/lib/tools/user-scanner";

const base = (kind: IdentityReport["kind"], target: string): IdentityReport => ({
  kind, target, checkedAt: "2026-12-04T00:00:00Z", sources: [], notices: [], searches: [], edges: [],
  nodes: [{ id: "target", label: target, kind: "target", evidence: "input", source: "Input", detail: "" }],
});

/** Shape printed by scripts/user_scanner_lookup.py (trimmed from a real run on Gravatar's documented example). */
const emailScan = {
  engine: "user-scanner", version: "1.5.2.6", kind: "email", target: "beau@dentedreality.com.au", checked: 190, found: 5, registeredCount: 3, errors: 33,
  registered: [
    { site: "Quora", category: "Community", url: "https://www.quora.com" },
    { site: "Babbel", category: "Learning", url: "https://play.google.com/store/apps/details?id=com.babbel.mobile.android.en" },
    { site: "Gravatar", category: "Social", url: "https://gravatar.com/beau" },
  ],
  accounts: [
    { site: "Gravatar", category: "Social", url: "https://gravatar.com/beau", username: "beau", confidence: null, pivotSource: null, emails: [], phones: [], metadata: {} },
    { site: "Gravatar", category: "Social", url: "https://gravatar.com/beau", username: "beau", confidence: "confirmed", pivotSource: "handle from Gravatar (username)",
      emails: ["beau@automattic.com"], phones: ["+1 303 555 0100"], metadata: { fullname: "Beau Lebens", location: "Golden, CO" } },
    { site: "Github", category: "Dev", url: "https://github.com/beaulebens", username: "beaulebens", confidence: "confirmed", pivotSource: "verified from Gravatar (verified_accounts)",
      emails: [], phones: [], metadata: { name: "Beau Lebens", followers: "176", created_at: "2009-07-27T00:49:28Z" } },
    { site: "Leetcode", category: "Dev", url: "https://leetcode.com/u/beaulebens/", username: "beaulebens", confidence: "conflicting", pivotSource: null,
      emails: ["other@person.example.org"], phones: [], metadata: { fullname: "ken" } },
    { site: "Bad", category: "Dev", url: "javascript:alert(1)", username: "x", confidence: null, pivotSource: null, emails: [], phones: [], metadata: {} },
  ],
};

describe("user-scanner integration", () => {
  it("adds registered platforms, rated accounts and published emails/phones to the graph", async () => {
    const report = base("email", "beau@dentedreality.com.au");
    await runUserScanner(report, "target", "email", report.target, { enabled: true, run: async () => emailScan });
    const platforms = report.nodes.filter(n => n.kind === "platform").map(n => n.url);
    expect(platforms).toEqual(["https://quora.com/", "https://babbel.com/", "https://gravatar.com/"]); // app-store link → site host
    const github = report.nodes.find(n => n.url === "https://github.com/beaulebens")!;
    expect(github).toMatchObject({ kind: "profile", evidence: "published", userScanner: { confidence: "confirmed" }, availability: { status: "available" } });
    expect(report.edges.find(e => e.to === github.id)).toMatchObject({ from: "target", evidence: "published" });
    const conflicting = report.nodes.find(n => n.url?.includes("leetcode"))!;
    expect(conflicting).toMatchObject({ evidence: "candidate" }); expect(conflicting.availability).toBeUndefined();
    expect(conflicting.publishedContacts).toBeUndefined(); // contacts of a contradicting account are not followed
    expect(report.nodes.some(n => n.url?.startsWith("javascript"))).toBe(false);
    expect(report.nodes.filter(n => n.url === "https://gravatar.com/beau")).toHaveLength(1);
    expect(report.nodes.find(n => n.url === "https://gravatar.com/beau")!.userScanner!.confidence).toBe("confirmed"); // best-rated duplicate wins
    expect(report.userScanner!.runs[0]).toMatchObject({ status: "ok", registered: 3, emails: 1, phones: 1 });
    // Published contacts become email/phone nodes linked to the account that published them.
    attachPublishedContacts(report);
    expect(report.nodes.find(n => n.label === "beau@automattic.com")).toMatchObject({ kind: "email", evidence: "published" });
    expect(report.nodes.find(n => n.kind === "phone_info")?.label).toBe("+13035550100");
    expect(report.sources[0]!.message).toContain("1 email dan 1 nomor diambil dari metadata profil");
  });

  it("feeds the trust score (confirmations, consistency, footprint)", async () => {
    const report = base("email", "beau@dentedreality.com.au");
    await runUserScanner(report, "target", "email", report.target, { enabled: true, run: async () => emailScan });
    report.abuse = { checked: 1, hits: [] };
    const trust = assessIdentityTrust(report);
    expect(trust.counts).toMatchObject({ confirmedAccounts: 2, conflictingAccounts: 1, registeredPlatforms: 3, footprintChecks: 1 });
    expect(trust.factors.find(f => f.key === "registration_footprint")!.score).toBe(45);
  });

  it("respects the per-request budget, de-duplicates targets and reports a missing install", async () => {
    const report = base("username", "jane");
    const run = vi.fn(async () => ({ ...emailScan, kind: "email" }));
    const opts = { enabled: true, run };
    await Promise.all(["a@x.com", "b@x.com", "c@x.com", "a@x.com"].map(e => runUserScanner(report, "target", "email", e, opts)));
    expect(run).toHaveBeenCalledTimes(USER_SCANNER_LIMITS.emails);
    expect(report.userScanner!.skipped).toBe(1);
    const missing = base("username", "jane");
    await runUserScanner(missing, "target", "username", "jane", { enabled: true, run: async () => { throw new Error("USER_SCANNER_NOT_INSTALLED"); } });
    expect(missing.sources[0]).toMatchObject({ name: "user-scanner (username)", status: "blocked" });
    expect(missing.userScanner!.runs[0]!.status).toBe("missing");
  });

  it("is off when disabled by the request or the environment", async () => {
    const report = base("username", "jane");
    const run = vi.fn(async () => emailScan);
    await runUserScanner(report, "target", "username", "jane", { enabled: false, run });
    vi.stubEnv("USER_SCANNER_ENABLED", "false");
    expect(startUserScanner("username", "jane", { enabled: true, run })).toBeUndefined();
    vi.unstubAllEnvs();
    expect(run).not.toHaveBeenCalled(); expect(report.userScanner).toBeUndefined();
  });

  it("rejects malformed scanner output instead of trusting it", async () => {
    const report = base("username", "jane");
    await runUserScanner(report, "target", "username", "jane", { enabled: true, run: async () => ({ engine: "other", accounts: "x" }) });
    expect(report.sources[0]).toMatchObject({ status: "unavailable" });
    expect(report.nodes).toHaveLength(1);
  });
});
