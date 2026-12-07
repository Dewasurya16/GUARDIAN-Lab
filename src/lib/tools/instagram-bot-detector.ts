import { z } from "zod";
import type { IdentityNode, IdentityReport, InstagramBotDetection } from "@/features/identity-osint/types";
import { apifyFailureSource, runApifyActor } from "./apify-runs";
import { loadSocialProviderConfig, socialAccountFromUrl, type SocialProviderConfig } from "./social-provider-activity";
export { REASON_LABELS } from "@/features/identity-osint/instagram-bot-labels";

/**
 * Instagram bot / fake-account screening with the Apify actor automation-lab/instagram-bot-detector
 * (https://apify.com/automation-lab/instagram-bot-detector — same actor exposed by mcp.apify.com).
 * Flow: POST /v2/acts/{actor}/runs → GET /v2/actor-runs/{runId} until finished → GET /v2/datasets/{id}/items.
 * One run checks every Instagram account in the graph (max INSTAGRAM_BOT_LIMIT), no login. The actor's
 * transparent rule-based model returns a 0–1 bot score, risk level, likely-bot flag, evidence confidence
 * and reason tags, from public profile metadata and up to 6 recent posts. Pay-per-event (~$0.005 per run
 * + ~$0.0006 per profile), capped by APIFY_MAX_TOTAL_CHARGE_USD.
 */
export const INSTAGRAM_BOT_ACTOR = "automation-lab~instagram-bot-detector";
export const INSTAGRAM_BOT_LIMIT = 5;
const SOURCE = "Apify / automation-lab~instagram-bot-detector" as const;

const num = z.number().finite().nullable().optional().catch(null);
const Row = z.object({
  username: z.string().max(60), status: z.string().max(40).optional(),
  followers: num, following: num, postsCount: num, engagementRate: num, followerFollowingRatio: num, recentPostsSampled: num, avgLikes: num, avgComments: num, displayName: z.string().max(200).nullable().optional().catch(null),
  isVerified: z.boolean().nullable().optional().catch(null), isPrivate: z.boolean().nullable().optional().catch(null), hasDefaultProfilePic: z.boolean().nullable().optional().catch(null),
  botScore: z.number().min(0).max(1).nullable().optional().catch(null), riskLevel: z.string().max(20).nullable().optional(), isLikelyBot: z.boolean().nullable().optional().catch(null),
  confidence: z.number().min(0).max(1).nullable().optional().catch(null), reasonTags: z.array(z.string().max(60)).max(30).optional().catch([]),
  postFrequencySignals: z.array(z.string().max(60)).max(20).optional().catch([]), sampledAt: z.string().max(40).optional(),
});


/** skipAccounts: profile node ids an earlier wave already considered; not checked again, counted toward INSTAGRAM_BOT_LIMIT. */
export interface InstagramBotOptions { config?: SocialProviderConfig; signal?: AbortSignal; fetchImpl?: typeof fetch; now?: number; skipAccounts?: ReadonlySet<string> }

function toDetection(row: z.infer<typeof Row>, now: number): InstagramBotDetection {
  const status = row.status === "ok" ? "ok" : /not.?found|missing|does.?not.?exist/i.test(row.status ?? "") ? "not_found" : row.isPrivate ? "private" : row.status ? "error" : "ok";
  const risk = (row.riskLevel ?? "").toLowerCase();
  return {
    status, botScore: row.botScore == null ? null : Math.round(row.botScore * 100),
    riskLevel: risk === "low" || risk === "medium" || risk === "high" ? risk : null,
    isLikelyBot: row.isLikelyBot ?? null, confidence: row.confidence ?? null, reasonTags: [...new Set([...(row.reasonTags ?? []), ...(row.postFrequencySignals ?? [])])].slice(0, 12), displayName: row.displayName?.trim().slice(0, 120) || null,
    metrics: { followers: row.followers ?? null, following: row.following ?? null, postsCount: row.postsCount ?? null, engagementRate: row.engagementRate ?? null,
      followerFollowingRatio: row.followerFollowingRatio ?? null, recentPostsSampled: row.recentPostsSampled ?? null, avgLikes: row.avgLikes ?? null, avgComments: row.avgComments ?? null, isVerified: row.isVerified ?? null,
      isPrivate: row.isPrivate ?? null, hasDefaultProfilePic: row.hasDefaultProfilePic ?? null },
    sampledAt: row.sampledAt && !Number.isNaN(Date.parse(row.sampledAt)) ? new Date(row.sampledAt).toISOString() : new Date(now).toISOString(), source: SOURCE,
  };
}

/** Instagram profile nodes worth checking, strongest evidence first. Contradicting accounts are skipped. */
export function instagramCandidates(report: IdentityReport): { node: IdentityNode; handle: string }[] {
  const rank = (n: IdentityNode) => (n.evidence === "published" ? 0 : n.userScanner?.confidence === "likely" ? 1 : n.availability?.status === "available" ? 2 : 3);
  const seen = new Set<string>();
  return report.nodes.filter(n => n.kind === "profile" && n.url && n.userScanner?.confidence !== "conflicting").sort((a, b) => rank(a) - rank(b)).flatMap(node => {
    const account = socialAccountFromUrl(node.url!);
    if (account?.platform !== "instagram" || seen.has(account.handle.toLowerCase())) return [];
    seen.add(account.handle.toLowerCase());
    return [{ node, handle: account.handle }];
  });
}

/** Run the detector for the Instagram accounts in the graph and attach results to their nodes. */
export async function detectInstagramBots(report: IdentityReport, options: InstagramBotOptions = {}): Promise<void> {
  if (process.env.INSTAGRAM_BOT_DETECTOR === "false") return;
  const all = instagramCandidates(report);
  const skip = options.skipAccounts;
  const done = skip ? Math.min(INSTAGRAM_BOT_LIMIT, all.filter(c => skip.has(c.node.id)).length) : 0;
  const targets = all.filter(c => !skip?.has(c.node.id)).slice(0, INSTAGRAM_BOT_LIMIT - done);
  if (!targets.length) return;
  const name = "Deteksi bot Instagram (Apify)";
  const config = options.config ?? loadSocialProviderConfig();
  if (!config.apifyToken) {
    report.sources.push({ name, status: "blocked", message: "APIFY_API_TOKEN belum dikonfigurasi di server; deteksi bot Instagram tidak dijalankan." });
    return;
  }
  const now = options.now ?? Date.now();
  try {
    const { runId, items } = await runApifyActor(config.apifyToken, INSTAGRAM_BOT_ACTOR,
      { usernames: targets.map(t => t.handle), maxProfiles: targets.length, maxRecentPosts: 6 },
      { maxItems: targets.length, maxChargeUsd: config.apifyMaxChargeUsd ?? 0.05, signal: options.signal, fetchImpl: options.fetchImpl });
    const rows = items.map(r => Row.safeParse(r)).flatMap(r => r.success ? [r.data] : []);
    let found = 0, likely = 0;
    for (const target of targets) {
      const row = rows.find(r => r.username.toLowerCase() === target.handle.toLowerCase());
      if (!row) continue;
      const detection = toDetection(row, now);
      target.node.instagramBot = detection;
      // The actor fetched the public profile: the account exists (counts as a valid account).
      if (detection.status === "ok" && target.node.availability?.status !== "available")
        target.node.availability = { status: "available", reason: "Profil publik dibaca oleh Apify instagram-bot-detector.", checkedAt: detection.sampledAt };
      if (detection.status === "ok") found++;
      if (detection.isLikelyBot) likely++;
    }
    report.sources.push({ name, status: found ? (all.length > targets.length ? "limited" : "ok") : "empty",
      message: `${found} dari ${targets.length} akun Instagram dinilai oleh actor ${INSTAGRAM_BOT_ACTOR} (run ${runId}); ${likely} terindikasi bot/akun palsu.${all.length > targets.length ? ` ${all.length - targets.length} akun lain tidak diperiksa (batas ${INSTAGRAM_BOT_LIMIT}).` : ""} Model berbasis aturan dari metadata publik dan ≤6 posting terbaru; bukan bukti identitas atau pelanggaran.` });
  } catch (error) {
    report.sources.push(apifyFailureSource(name, "Deteksi bot Instagram", error));
  }
}
