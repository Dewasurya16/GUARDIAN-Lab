import { afterEach, describe, expect, it, vi } from "vitest";
import type { IdentityReport } from "@/features/identity-osint/types";

// External, paid or slow stages are replaced; the pipeline's own wiring (opt-in, signal, internal domains) is what is tested.
const seen = vi.hoisted(() => ({ location: [] as { internalDomains?: string[]; signal?: AbortSignal }[] }));
vi.mock("@/lib/tools/identity-osint", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/tools/identity-osint")>(),
  lookupIdentity: async (input: { target: string }): Promise<IdentityReport> => ({ kind: "username", target: input.target, checkedAt: "2026-12-06T00:00:00Z",
    nodes: [{ id: "target", label: input.target, kind: "target", evidence: "input", source: "Input", detail: "" }], edges: [], sources: [], searches: [], notices: [] }),
}));
vi.mock("@/lib/tools/account-activity", () => ({ enrichAccountActivity: async () => undefined }));
vi.mock("@/lib/tools/identity-pivot", () => ({ pivotPublishedContacts: async (report: IdentityReport) => report }));
vi.mock("@/lib/tools/abuse-reports", () => ({ checkAbuseReports: async () => undefined }));
vi.mock("@/lib/tools/instagram-bot-detector", () => ({ detectInstagramBots: async () => undefined }));
vi.mock("@/lib/tools/google-maps-places", () => ({ lookupMapsPlaces: async () => undefined }));
vi.mock("@/lib/tools/apify-location", () => ({ profileLocationsWithApify: async (_report: IdentityReport, options: { internalDomains?: string[]; signal?: AbortSignal }) => { seen.location.push(options); } }));

const { runIdentityAnalysis } = await import("@/lib/tools/identity-analysis");

describe("location profiling stage in the identity pipeline", () => {
  afterEach(() => { seen.location.length = 0; vi.unstubAllEnvs(); });

  it("runs with the paid-provider opt-in, the caller's signal and the internal domains", async () => {
    vi.stubEnv("INTERNAL_DOMAINS", "intra.go.id");
    const request = new AbortController();
    await runIdentityAnalysis({ target: "jane", includeSocialProviders: true, includeAi: false, includeRegistrations: false }, { signal: request.signal });
    // Two waves: account-based actors alongside the pivot, then everything the pivot may have added.
    expect(seen.location).toHaveLength(2);
    for (const call of seen.location) {
      expect(call.internalDomains).toContain("intra.go.id");
      expect(call.signal).toBe(request.signal);
    }
  });

  it("does not spend Apify credits when paid providers are off", async () => {
    await runIdentityAnalysis({ target: "jane", includeSocialProviders: false, includeAi: false, includeRegistrations: false });
    expect(seen.location).toHaveLength(0);
  });
});
