import { afterEach, describe, expect, it, vi } from "vitest";
import type { IdentityReport } from "@/features/identity-osint/types";
import { TOOL_PRESETS } from "@/features/identity-osint/tools";

// Every stage is replaced by a recorder; the test is which stages the selected tools start, in what order.
const seen = vi.hoisted(() => ({
  events: [] as string[],
  calls: {} as Record<string, unknown[]>,
  /** ms the account wave (location without contact sources) takes before it ends. */
  accountWaveMs: 0,
}));
const record = (name: string, options?: unknown) => { (seen.calls[name] ??= []).push(options); seen.events.push(name); };
vi.mock("@/lib/tools/identity-osint", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/tools/identity-osint")>(),
  lookupIdentity: async (input: { target: string }, options: unknown): Promise<IdentityReport> => {
    record("lookup", options);
    return { kind: "username", target: input.target, checkedAt: "2026-12-07T00:00:00Z", edges: [], sources: [], searches: [], notices: [],
      nodes: [{ id: "target", label: input.target, kind: "target", evidence: "input", source: "Input", detail: "" },
        { id: "tk", label: "TikTok", kind: "profile", evidence: "candidate", source: "Maigret", detail: "", url: "https://www.tiktok.com/@jane" }] };
  },
}));
vi.mock("@/lib/tools/account-activity", () => ({ enrichAccountActivity: async (_r: IdentityReport, o: unknown) => record("enrich", o) }));
vi.mock("@/lib/tools/identity-pivot", () => ({
  pivotPublishedContacts: async (report: IdentityReport, o: unknown) => { record("pivot:start", o); await new Promise(r => setTimeout(r, 50)); seen.events.push("pivot:end"); return report; },
  attachPublishedContacts: (_r: IdentityReport, o: unknown) => { record("attach", o); return 0; },
}));
vi.mock("@/lib/tools/abuse-reports", () => ({ checkAbuseReports: async (_r: IdentityReport, o: unknown) => record("abuse", o) }));
vi.mock("@/lib/tools/instagram-bot-detector", () => ({ detectInstagramBots: async (_r: IdentityReport, o: unknown) => record("bot", o) }));
vi.mock("@/lib/tools/google-maps-places", () => ({ lookupMapsPlaces: async (_r: IdentityReport, o: unknown) => record("maps", o) }));
vi.mock("@/lib/tools/apify-location", () => ({
  profileLocationsWithApify: async (r: IdentityReport, o: { sources?: string[] }) => {
    record(`loc:${o.sources?.join(",")}`, o);
    const accountWave = !o.sources?.includes("whatsapp");
    if (accountWave && seen.accountWaveMs) await new Promise(res => setTimeout(res, seen.accountWaveMs));
    r.sources.push({ name: "Lokasi TikTok (Apify)", status: "ok", message: accountWave ? "wave 1" : "wave 2" });
    if (accountWave) seen.events.push("loc1:end");
  },
}));
vi.mock("@/lib/ai/identity-profiler", () => ({ profileIdentityWithAi: async (_r: IdentityReport, o: unknown) => { record("ai", o); return undefined; } }));

const { runIdentityAnalysis } = await import("@/lib/tools/identity-analysis");
const called = (name: string) => (seen.calls[name] ?? []).length;

describe("identity pipeline follows the selected tools", () => {
  afterEach(() => { seen.events.length = 0; seen.accountWaveMs = 0; for (const key of Object.keys(seen.calls)) delete seen.calls[key]; });

  it("starts the abuse check and the contact wave when the pivot ends, without waiting for the account wave", async () => {
    seen.accountWaveMs = 200; // longer than the 50 ms pivot
    await runIdentityAnalysis({ target: "jane", tools: [...TOOL_PRESETS.full] });
    const end = seen.events.indexOf("loc1:end");
    expect(seen.events.indexOf("pivot:end")).toBeLessThan(end);
    expect(seen.events.indexOf("abuse")).toBeLessThan(end);
    expect(seen.events.indexOf("loc:tiktok,youtube,linkedin,email-linkedin,whatsapp,telegram")).toBeLessThan(end);
  });

  it("merges the rows both waves add for the same source", async () => {
    const report = await runIdentityAnalysis({ target: "jane", tools: [...TOOL_PRESETS.full] });
    expect(report.sources.filter(s => s.name === "Lokasi TikTok (Apify)")).toHaveLength(1);
  });

  it("starts the account-based Apify actors while the pivot runs and the contact-based ones after it", async () => {
    await runIdentityAnalysis({ target: "jane", tools: [...TOOL_PRESETS.full] });
    const accountWave = seen.events.indexOf("loc:tiktok,youtube,linkedin");
    const contactWave = seen.events.indexOf("loc:tiktok,youtube,linkedin,email-linkedin,whatsapp,telegram");
    expect(accountWave).toBeGreaterThanOrEqual(0);
    expect(accountWave).toBeLessThan(seen.events.indexOf("pivot:end"));
    expect(contactWave).toBeGreaterThan(seen.events.indexOf("pivot:end"));
    const second = seen.calls["loc:tiktok,youtube,linkedin,email-linkedin,whatsapp,telegram"]![0] as { skipAccounts?: Set<string> };
    expect(second.skipAccounts).toBeInstanceOf(Set);
    expect([...second.skipAccounts!]).toContain("tk");
    // The bot detector runs in both waves too; the second one skips what the first considered.
    expect(called("bot")).toBe(2);
    expect((seen.calls.bot![1] as { skipAccounts?: Set<string> }).skipAccounts).toBeInstanceOf(Set);
  });

  it("runs no paid actor and no AI for the fast preset, and records the selection", async () => {
    const report = await runIdentityAnalysis({ target: "jane", tools: [...TOOL_PRESETS.fast] });
    for (const name of ["bot", "maps", "ai", "attach"]) expect(called(name)).toBe(0);
    expect(seen.events.some(e => e.startsWith("loc:"))).toBe(false);
    expect(seen.calls["pivot:start"]![0]).toMatchObject({ lookupContacts: true });
    expect(report.tools).toEqual({ selected: [...TOOL_PRESETS.fast], preset: "fast" });
  });

  it("skips the profile check and pivot when not selected, but still links published contacts and checks abuse reports", async () => {
    await runIdentityAnalysis({ target: "jane", tools: ["maigret"] });
    expect(called("enrich")).toBe(0);
    expect(called("pivot:start")).toBe(0);
    expect(called("attach")).toBe(1);
    expect(called("abuse")).toBe(1);
  });

  it("asks the enrichment for Instagram/X only when the page check is left out", async () => {
    await runIdentityAnalysis({ target: "jane", tools: ["maigret", "instagram_x"] });
    expect(seen.calls.enrich![0]).toMatchObject({ inspectPages: false, includeSocialProviders: true });
  });

  it("passes the selection to the lookup and splits holehe from ignorant", async () => {
    await runIdentityAnalysis({ target: "jane", tools: ["maigret", "holehe"] });
    const options = seen.calls.lookup![0] as { tools: Set<string>; registrations: { enabled: boolean; email: boolean; phone: boolean }; userScanner: { enabled: boolean } };
    expect([...options.tools]).toEqual(["maigret", "holehe"]);
    expect(options.registrations).toMatchObject({ enabled: true, email: true, phone: false });
    expect(options.userScanner.enabled).toBe(false);
  });

  it("keeps unselected Instagram/X out of the result on picker requests only", async () => {
    await runIdentityAnalysis({ target: "jane", tools: [...TOOL_PRESETS.standard] });
    expect(seen.calls.enrich![0]).toMatchObject({ includeSocialProviders: false, skipUnselectedProviders: true });
    await runIdentityAnalysis({ target: "jane", includeSocialProviders: false });
    expect(seen.calls.enrich![1]).toMatchObject({ includeSocialProviders: false, skipUnselectedProviders: false });
  });

  it("records a legacy request (no tools) as the full preset", async () => {
    const report = await runIdentityAnalysis({ target: "jane" });
    expect(report.tools?.preset).toBe("full");
  });
});
