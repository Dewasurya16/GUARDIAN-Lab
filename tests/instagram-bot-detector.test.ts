import { describe, expect, it, vi } from "vitest";
import type { IdentityNode, IdentityReport } from "@/features/identity-osint/types";
import { assessIdentityTrust } from "@/features/identity-osint/trust-score";
import { detectInstagramBots, INSTAGRAM_BOT_ACTOR, INSTAGRAM_BOT_LIMIT, instagramCandidates } from "@/lib/tools/instagram-bot-detector";

const profile = (id: string, url: string, extra: Partial<IdentityNode> = {}): IdentityNode => ({ id, label: id, kind: "profile", evidence: "candidate", source: "Maigret", detail: "", url,
  availability: { status: "available", reason: "", checkedAt: "" }, ...extra });
const report = (nodes: IdentityNode[]): IdentityReport => ({ kind: "username", target: "jane", checkedAt: "", sources: [], notices: [], searches: [], edges: [],
  nodes: [{ id: "target", label: "jane", kind: "target", evidence: "input", source: "Input", detail: "" }, ...nodes], abuse: { checked: 1, hits: [] } });
const config = { apifyToken: "apify_test_token", apifyMaxChargeUsd: 0.05 };

/** Row shape from a real run of the actor (trimmed). */
const row = (username: string, botScore: number, extra: object = {}) => ({ username, profileUrl: `https://www.instagram.com/${username}/`, status: "ok", followers: 120, following: 4100, postsCount: 2,
  isPrivate: false, isVerified: false, hasDefaultProfilePic: true, recentPostsSampled: 2, engagementRate: 0.001, followerFollowingRatio: 0.03,
  botScore, riskLevel: botScore >= 0.7 ? "high" : botScore >= 0.4 ? "medium" : "low", isLikelyBot: botScore >= 0.7, confidence: 0.8,
  reasonTags: ["default_profile_pic", "high_following_ratio"], sampledAt: "2026-12-04T03:30:55.939Z", ...extra });
const RUN = { id: "BfDhurmX2VVKgJxY8", defaultDatasetId: "rglG1BszfMHCB94aG" };
/** Mock of the Actor Runs API: start run → (poll run) → dataset items. */
const ok = (rows: object[], statuses: string[] = ["SUCCEEDED"]) => {
  let i = 0;
  return vi.fn<typeof fetch>(async input => {
    const url = String(input);
    if (url.includes("/datasets/")) return new Response(JSON.stringify(rows), { status: 200 });
    if (url.includes("/abort")) return new Response("{}", { status: 200 });
    return new Response(JSON.stringify({ data: { ...RUN, status: statuses[Math.min(i++, statuses.length - 1)] } }), { status: url.includes("/acts/") ? 201 : 200 });
  });
};

describe("Apify instagram-bot-detector", () => {
  it("picks Instagram accounts only, strongest evidence first, skipping contradicting ones", () => {
    const r = report([profile("gh", "https://github.com/jane"), profile("ig1", "https://instagram.com/jane_candidate"),
      profile("ig2", "https://www.instagram.com/jane.real/", { evidence: "published" }),
      profile("ig3", "https://instagram.com/other", { userScanner: { site: "Instagram", username: "other", confidence: "conflicting", pivotSource: null, metadata: {} } })]);
    expect(instagramCandidates(r).map(c => c.handle)).toEqual(["jane.real", "jane_candidate"]);
  });

  it("checks all accounts in one actor run and attaches scores to the nodes", async () => {
    const r = report([profile("ig1", "https://instagram.com/jane_bot"), profile("ig2", "https://instagram.com/jane")]);
    const fetchImpl = ok([row("jane_bot", 0.82, { postFrequencySignals: ["many_recent_posts_in_short_window"] }), row("jane", 0.16, { isVerified: true, hasDefaultProfilePic: false, reasonTags: ["verified_account"], displayName: "Jane Doe", avgLikes: 120, avgComments: 4.5 })]);
    await detectInstagramBots(r, { config, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(2); // start run (finished within waitForFinish) + dataset
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toContain(`/v2/acts/${INSTAGRAM_BOT_ACTOR}/runs?`);
    expect(String(url)).not.toContain("token="); // token only in the Authorization header
    expect(String(fetchImpl.mock.calls[1]![0])).toContain(`/v2/datasets/${RUN.defaultDatasetId}/items`);
    expect(String(url)).toContain("maxTotalChargeUsd=0.05");
    expect(JSON.parse(String(init!.body))).toEqual({ usernames: ["jane_bot", "jane"], maxProfiles: 2, maxRecentPosts: 6 });
    expect((init!.headers as Record<string, string>).Authorization).toBe("Bearer apify_test_token");
    expect(r.nodes.find(n => n.id === "ig1")!.instagramBot).toMatchObject({ status: "ok", botScore: 82, riskLevel: "high", isLikelyBot: true, confidence: 0.8 });
    expect(r.nodes.find(n => n.id === "ig2")!.instagramBot).toMatchObject({ botScore: 16, riskLevel: "low", isLikelyBot: false, metrics: { isVerified: true } });
    expect(r.nodes.find(n => n.id === "ig1")!.instagramBot!.reasonTags).toContain("many_recent_posts_in_short_window"); // postFrequencySignals merged
    expect(r.nodes.find(n => n.id === "ig2")!.instagramBot).toMatchObject({ displayName: "Jane Doe", metrics: { avgLikes: 120 } });
    expect(r.sources[0]).toMatchObject({ name: "Deteksi bot Instagram (Apify)", status: "ok" });
    expect(r.sources[0]!.message).toContain("1 terindikasi bot");
  });

  it("feeds the trust score: factor and bot verdict", async () => {
    const r = report([profile("ig1", "https://instagram.com/jane_bot"), profile("gh", "https://github.com/jane")]);
    await detectInstagramBots(r, { config, fetchImpl: ok([row("jane_bot", 0.82)]) });
    const trust = assessIdentityTrust(r);
    expect(trust.factors.find(f => f.key === "instagram_bot")!.score).toBe(18); // likely bot → 100 − 82 (max 30)
    expect(trust.counts).toMatchObject({ instagramChecked: 1, instagramLikelyBots: 1 });
    expect(trust.verdict).toBe("bot_indication"); // the only account assessed for automation is a likely bot
    const clean = report([profile("ig1", "https://instagram.com/jane"), profile("gh", "https://github.com/jane")]);
    await detectInstagramBots(clean, { config, fetchImpl: ok([row("jane", 0.1, { isLikelyBot: false })]) });
    expect(assessIdentityTrust(clean).factors.find(f => f.key === "instagram_bot")!.score).toBe(100); // no bot found → full score
    const medium = report([profile("ig1", "https://instagram.com/jane")]);
    await detectInstagramBots(medium, { config, fetchImpl: ok([row("jane", 0.5, { isLikelyBot: false })]) });
    expect(assessIdentityTrust(medium).factors.find(f => f.key === "instagram_bot")!.score).toBe(50); // medium risk → 100 − botScore
    expect(assessIdentityTrust(clean).verdict).not.toBe("bot_indication");
  });

  it("caps the batch, reports a missing token, quota errors and malformed output without failing the search", async () => {
    const many = report(Array.from({ length: 7 }, (_, i) => profile(`ig${i}`, `https://instagram.com/user${i}`)));
    const fetchImpl = ok([]);
    await detectInstagramBots(many, { config, fetchImpl });
    expect(JSON.parse(String(fetchImpl.mock.calls[0]![1]!.body)).usernames).toHaveLength(INSTAGRAM_BOT_LIMIT);

    const noKey = report([profile("ig", "https://instagram.com/jane")]);
    const never = vi.fn();
    await detectInstagramBots(noKey, { config: {}, fetchImpl: never as unknown as typeof fetch });
    expect(never).not.toHaveBeenCalled(); expect(noKey.sources[0]).toMatchObject({ status: "blocked" });

    const quota = report([profile("ig", "https://instagram.com/jane")]);
    await detectInstagramBots(quota, { config, fetchImpl: async () => new Response("{}", { status: 402 }) });
    expect(quota.sources[0]).toMatchObject({ status: "limited" }); expect(quota.nodes[1]!.instagramBot).toBeUndefined();

    const junk = report([profile("ig", "https://instagram.com/jane")]);
    await detectInstagramBots(junk, { config, fetchImpl: async () => new Response("not json", { status: 201 }) });
    expect(junk.sources[0]).toMatchObject({ status: "unavailable" });
  });

  it("polls GET /actor-runs/{runId} until the run finishes, and reports failed runs", async () => {
    const r = report([profile("ig", "https://instagram.com/jane")]);
    const fetchImpl = ok([row("jane", 0.2)], ["RUNNING", "RUNNING", "SUCCEEDED"]);
    await detectInstagramBots(r, { config, fetchImpl });
    const urls = fetchImpl.mock.calls.map(c => String(c[0]));
    expect(urls.filter(u => u.includes(`/v2/actor-runs/${RUN.id}?waitForFinish=`))).toHaveLength(2);
    expect(r.nodes[1]!.instagramBot!.botScore).toBe(20);
    expect(r.sources[0]!.message).toContain(`run ${RUN.id}`);

    const failed = report([profile("ig", "https://instagram.com/jane")]);
    const failing = ok([], ["FAILED"]);
    await detectInstagramBots(failed, { config, fetchImpl: failing });
    expect(failed.sources[0]).toMatchObject({ status: "unavailable" });
    expect(failed.sources[0]!.message).toContain("status FAILED");
    expect(failing.mock.calls.some(c => String(c[0]).includes("/datasets/"))).toBe(false);
  });

  it("does nothing without Instagram accounts or when disabled by the server", async () => {
    const fetchImpl = vi.fn();
    const r = report([profile("gh", "https://github.com/jane")]);
    await detectInstagramBots(r, { config, fetchImpl: fetchImpl as unknown as typeof fetch });
    vi.stubEnv("INSTAGRAM_BOT_DETECTOR", "false");
    await detectInstagramBots(report([profile("ig", "https://instagram.com/jane")]), { config, fetchImpl: fetchImpl as unknown as typeof fetch });
    vi.unstubAllEnvs();
    expect(fetchImpl).not.toHaveBeenCalled(); expect(r.sources).toEqual([]);
  });
});

describe("second wave of the bot detector", () => {
  const ig = (n: number) => profile(`ig${n}`, `https://instagram.com/ig${n}`);

  it("checks only new accounts, within what is left of the limit", async () => {
    const r = report([1, 2, 3, 4, 5, 6].map(ig));
    const fetchImpl = ok([]);
    await detectInstagramBots(r, { config, fetchImpl, skipAccounts: new Set(["ig1", "ig2", "ig3", "ig4"]) });
    expect(JSON.parse(String(fetchImpl.mock.calls[0]![1]!.body)).usernames).toEqual(["ig5"]);
  });

  it("makes no call when every account was handled", async () => {
    const fetchImpl = ok([]);
    await detectInstagramBots(report([ig(1)]), { config, fetchImpl, skipAccounts: new Set(["ig1"]) });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
