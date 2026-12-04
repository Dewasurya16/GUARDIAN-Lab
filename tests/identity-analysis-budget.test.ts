import { describe, expect, it, vi } from "vitest";
import type { IdentityReport } from "@/features/identity-osint/types";

// The gathering stages are slow external lookups in production; here they only report the signal they got.
const seen = vi.hoisted(() => ({ pivotStopped: false, abuseAborted: null as boolean | null, aiAborted: null as boolean | null }));
const waitForAbort = (signal: AbortSignal | undefined, limitMs: number) => new Promise<boolean>(resolve => {
  if (signal?.aborted) return resolve(true);
  const timer = setTimeout(() => resolve(false), limitMs);
  signal?.addEventListener("abort", () => { clearTimeout(timer); resolve(true); });
});
vi.mock("@/lib/tools/identity-osint", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/tools/identity-osint")>(),
  lookupIdentity: async (input: { target: string }): Promise<IdentityReport> => ({ kind: "username", target: input.target, checkedAt: "2026-12-05T00:00:00Z",
    nodes: [{ id: "target", label: input.target, kind: "target", evidence: "input", source: "Input", detail: "" }], edges: [], sources: [], searches: [], notices: [] }),
}));
vi.mock("@/lib/tools/account-activity", () => ({ enrichAccountActivity: async () => undefined }));
vi.mock("@/lib/tools/identity-pivot", () => ({
  // A pivot that would run on (like a user-scanner email scan) until its signal tells it to stop.
  pivotPublishedContacts: async (report: IdentityReport, options: { signal?: AbortSignal }) => { seen.pivotStopped = await waitForAbort(options.signal, 1500); return report; },
}));
vi.mock("@/lib/tools/abuse-reports", () => ({ checkAbuseReports: async (_report: IdentityReport, options: { signal?: AbortSignal }) => { seen.abuseAborted = !!options.signal?.aborted; } }));
vi.mock("@/lib/ai/identity-profiler", () => ({ profileIdentityWithAi: async (_report: IdentityReport, options: { signal?: AbortSignal }) => { seen.aiAborted = !!options.signal?.aborted; return undefined; } }));

const { runIdentityAnalysis, FINAL_STAGE_RESERVE_MS } = await import("@/lib/tools/identity-analysis");

describe("identity analysis time budget", () => {
  it("stops gathering early so abuse reports and AI still run inside the caller's budget", async () => {
    const request = new AbortController(); // the caller's own signal, still live at the end
    const started = Date.now();
    await runIdentityAnalysis({ target: "jane", includeAi: true, includeSocialProviders: false, includeRegistrations: false },
      { signal: request.signal, budgetMs: FINAL_STAGE_RESERVE_MS + 60 });
    expect(seen.pivotStopped).toBe(true);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(seen.abuseAborted).toBe(false);
    expect(seen.aiAborted).toBe(false);
  });
});
