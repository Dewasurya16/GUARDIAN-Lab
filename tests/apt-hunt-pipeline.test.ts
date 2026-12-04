import { afterEach, describe, expect, it, vi } from "vitest";
import type { OsintPhishingResult } from "@/features/osint-phishing/types";
import type { HybridRouterConfig } from "@/lib/ai/hybrid-router";
import { normalizeIndicator } from "@/lib/tools/apt-indicator";
import { createLocalHunt } from "@/lib/tools/apt-matcher";
import { clearHuntSourceCache } from "@/lib/tools/hunt-sources";
import { correlateCandidates, runStagedHunt, validateHypothesis } from "@/lib/tools/apt-hunt-pipeline";

const APT_IP = "103.159.133.205"; // present in the APT Mapping workbook
const env = { ABUSECH_AUTH_KEY: "private-key" };
const routerConfig = {} as HybridRouterConfig;
const dns = (a: string[]) => ({ dns: { a, aaaa: [] } }) as unknown as OsintPhishingResult;
const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });
const threatfoxHit = (ioc: string) => vi.fn(async (url: string) => url.includes("threatfox")
  ? json({ query_status: "ok", data: [{ id: "77", ioc, ioc_type: "ip", malware_printable: "ShadowPad", first_seen: "2026-11-01 12:00:00 UTC" }] })
  : json({ query_status: "no_results" }));
const base = { classification: "public_ioc" as const, routerConfig };
afterEach(() => clearHuntSourceCache());

function directReport() {
  const report = createLocalHunt(normalizeIndicator(APT_IP)!);
  report.evidence.push({ id: "threatfox:9", sourceId: "threatfox", indicator: APT_IP, relation: "exact_report", summary: "Dilaporkan.", observedAt: null, fetchedAt: "2026-12-01T00:00:00Z", malwareFamily: "ShadowPad" });
  return report;
}

describe("staged APT hunt", () => {
  it("pivots a resolved IP, finds the group, but caps an indirect DNS link at rendah", async () => {
    const report = createLocalHunt(normalizeIndicator("example.com")!);
    expect(report.aptMatches).toEqual([]);
    const fetchImpl = threatfoxHit(APT_IP);
    const result = await runStagedHunt(report, dns([APT_IP, "10.0.0.1"]), { ...base, externalAllowed: true, includeAi: false, deps: { env, fetchImpl: fetchImpl as unknown as typeof fetch, cache: false } });
    expect(result.pivots).toHaveLength(1); // private 10.0.0.1 is never pivoted
    expect(result.pivots[0]).toMatchObject({ indicator: APT_IP, reported: true, newAptMatches: 1 });
    expect(result.candidates[0]).toMatchObject({ relations: ["dns_resolution"], cap: "rendah" });
    expect(result.malwareFamilies).toEqual(["ShadowPad"]);
    expect(result.estimate).toMatchObject({ basis: "deterministic", confidence: "rendah", actorId: result.candidates[0]!.actorId });
    expect(result.stages.map(s => s.id)).toEqual(["seed", "pivot", "correlate", "ai", "estimate"]);
    expect(report.evidence.some(e => e.id.startsWith("pivot-0:threatfox:"))).toBe(true);
  });

  it("allows sedang only for a direct match corroborated by a current report; never tinggi", () => {
    const [candidate] = correlateCandidates(directReport());
    expect(candidate).toMatchObject({ cap: "sedang", corroboratingSources: ["threatfox"] });
    expect(candidate!.evidenceIds).toContain("threatfox:9");
    const uncorroborated = correlateCandidates(createLocalHunt(normalizeIndicator(APT_IP)!));
    expect(uncorroborated[0]!.cap).toBe("rendah");
  });

  it("clamps AI confidence, drops invented evidence, and demotes actors outside the candidates", async () => {
    const report = directReport();
    const [candidate] = correlateCandidates(report);
    let seen = "";
    const result = await runStagedHunt(report, dns([]), { ...base, externalAllowed: true, includeAi: true, synthesize: async payload => {
      seen = payload.system + payload.prompt;
      return { summary: "Ringkasan https://evil.example/x", gaps: ["Tidak ada laporan vendor."], nextSteps: ["Periksa passive DNS."],
        primary: { actorId: candidate!.actorId, label: candidate!.actorName, confidence: "tinggi", basis: "evidence", rationale: "Cocok langsung.", evidenceIds: ["threatfox:9", "fake:1"], counterEvidence: [] },
        alternatives: [{ actorId: "apt41", label: "APT41", confidence: "sedang", basis: "evidence", rationale: "ShadowPad sering dipakai.", evidenceIds: ["threatfox:9"], counterEvidence: ["Malware dibagi banyak kelompok."] }] };
    } });
    expect(seen).toContain("DATA TIDAK TEPERCAYA");
    const [primary, alt] = result.ai.hypotheses;
    expect(primary).toMatchObject({ confidence: "sedang", evidenceIds: ["threatfox:9"], basis: "evidence" });
    expect(primary!.adjusted).toMatch(/diturunkan/);
    expect(alt).toMatchObject({ actorId: null, basis: "model_knowledge", confidence: "rendah" });
    expect(result.ai.summary).not.toContain("evil.example");
    expect(result.estimate).toMatchObject({ basis: "ai_validated", confidence: "sedang", actorId: candidate!.actorId });
  });

  it("an evidence-basis hypothesis without valid citations becomes model knowledge at rendah", () => {
    const h = validateHypothesis({ actorId: null, label: "X", confidence: "sedang", basis: "evidence", rationale: "r", evidenceIds: ["nope"], counterEvidence: [] }, [], new Set());
    expect(h).toMatchObject({ basis: "model_knowledge", confidence: "rendah", evidenceIds: [] });
  });

  it("falls back to the deterministic estimate when the model fails or returns garbage", async () => {
    const result = await runStagedHunt(directReport(), dns([]), { ...base, externalAllowed: true, includeAi: true, synthesize: async () => ({ nope: true }) });
    expect(result.ai.status).toBe("unavailable");
    expect(result.estimate).toMatchObject({ basis: "deterministic", confidence: "sedang" });
    expect(result.stages.find(s => s.id === "ai")!.status).toBe("failed");
  });

  it("does no external pivot or AI when external lookups are blocked", async () => {
    const fetchImpl = vi.fn(); const synthesize = vi.fn();
    const result = await runStagedHunt(createLocalHunt(normalizeIndicator("example.com")!), dns([APT_IP]),
      { ...base, externalAllowed: false, includeAi: true, synthesize, deps: { env, fetchImpl } });
    expect(fetchImpl).not.toHaveBeenCalled(); expect(synthesize).not.toHaveBeenCalled();
    expect(result.estimate).toMatchObject({ actorId: null, label: "Belum dapat diatribusikan", basis: "none" });
  });

  it("strips the random boundary out of untrusted evidence so data cannot close the fence", async () => {
    const report = directReport();
    let prompt = "";
    await runStagedHunt(report, dns([]), { ...base, externalAllowed: true, includeAi: true, synthesize: async payload => {
      prompt = payload.prompt; throw new Error("stop");
    } });
    const boundary = /<<<DATA-([0-9a-f]{24})>>>/.exec(prompt)![1]!;
    expect(prompt.split(boundary)).toHaveLength(3); // only the opening and closing markers
  });
});
