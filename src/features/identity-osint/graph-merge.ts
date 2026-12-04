import type { IdentityEdge, IdentityNode, IdentityReport, IdentitySource, InstagramBotDetection } from "./types";
import { canonicalAccountUrl } from "@/lib/tools/identity-merge";
import { assessIdentityTrust } from "./trust-score";
import { addObservation, markCombinedCorroboration } from "./graph-evidence";

/** Node ids derived from the entity itself (hash of email, phone, URL, handle) are shared across searches. */
const STABLE_ID = /^(?:email|phone|phoneinfo|domain|linked|report|username|platform|place)-[a-f0-9]{12}$/;

export function mergeSources(sources: IdentitySource[]): IdentitySource[] {
  const groups = new Map<string, IdentitySource[]>();
  for (const source of sources) groups.set(source.name, [...(groups.get(source.name) ?? []), source]);
  return [...groups].map(([name, list]) => {
    const has = (s: IdentitySource["status"]) => list.some(item => item.status === s);
    const status: IdentitySource["status"] = has("ok") ? (has("limited") || has("unavailable") ? "limited" : "ok") : list.every(i => i.status === "empty") ? "empty" : has("limited") ? "limited" : has("unavailable") ? "unavailable" : has("empty") ? "empty" : "blocked";
    return { name, status, message: [...new Set(list.map(i => i.message))].join(" ") };
  });
}

/** Prefer a usable result to a failed/incomplete result, then the newer observation. */
export function preferInstagramDetection(current?: InstagramBotDetection, incoming?: InstagramBotDetection) {
  if (!current || !incoming) return current ?? incoming;
  const rank = (result: InstagramBotDetection) => result.status === "ok" ? (result.botScore === null ? 2 : 3) : result.status === "error" ? 0 : 1;
  const difference = rank(incoming) - rank(current);
  return difference > 0 || (difference === 0 && Date.parse(incoming.sampledAt) > Date.parse(current.sampledAt)) ? incoming : current;
}

/** Nodes a analyst can search from: usernames, emails and phone numbers that are not the search input. */
export function isExpandable(node: IdentityNode): boolean {
  return node.kind === "username" || node.kind === "email" || (node.kind === "phone_info" && node.evidence !== "metadata");
}
export function expansionKind(node: IdentityNode): "username" | "email" | "phone" {
  return node.kind === "username" ? "username" : node.kind === "email" ? "email" : "phone";
}

/**
 * Merge a follow-up search into an existing graph. The follow-up's target becomes `anchorId`;
 * the same account URL or the same email/phone/handle collapses into one node.
 */
export function mergeExpansion(base: IdentityReport, addition: IdentityReport, anchorId: string): IdentityReport {
  const out: IdentityReport = structuredClone(base);
  const round = (out.expansions?.length ?? 0) + 1;
  const before = out.nodes.length;
  const ids = new Map<string, string>();
  const profileKey = (node: IdentityNode) => { try { return node.kind === "profile" && node.url ? canonicalAccountUrl(node.url) : undefined; } catch { return undefined; } };
  const profiles = new Map(out.nodes.flatMap(n => { const key = profileKey(n); return key ? [[key, n.id] as const] : []; }));
  const target = out.nodes.find(n => n.kind === "target");
  const targetKind = out.kind === "phone" ? "phone_info" : out.kind;

  for (const node of addition.nodes) {
    const key = profileKey(node);
    const rootMatch = target && node.kind === targetKind && STABLE_ID.test(node.id) &&
      node.label.toLowerCase() === target.label.toLowerCase();
    const id = node.kind === "target" ? anchorId
      : rootMatch ? target.id
      : (key && profiles.get(key)) || (STABLE_ID.test(node.id) ? node.id : `x${round}-${node.id}`);
    ids.set(node.id, id);
    if (node.kind === "target") continue;
    const existing = out.nodes.find(n => n.id === id);
    if (existing) {
      existing.availability ??= node.availability;
      existing.activity ??= node.activity;
      existing.botAssessment ??= node.botAssessment;
      existing.activityStatus ??= node.activityStatus;
      existing.instagramBot = preferInstagramDetection(existing.instagramBot, node.instagramBot);
      existing.userScanner ??= node.userScanner;
      for (const contact of node.publishedContacts ?? []) {
        existing.publishedContacts ??= [];
        if (!existing.publishedContacts.some(c => c.kind === contact.kind && c.value === contact.value &&
          c.field === contact.field && c.sourceUrl === contact.sourceUrl)) existing.publishedContacts.push(contact);
      }
      if (existing.evidence === "candidate" && node.evidence === "published") existing.evidence = "published";
      continue;
    }
    out.nodes.push({ ...node, id });
    if (key) profiles.set(key, id);
  }
  const edges: IdentityEdge[] = addition.edges.flatMap(e => {
    const from = ids.get(e.from), to = ids.get(e.to);
    return from && to && from !== to ? [{ ...e, from, to }] : [];
  });
  for (const edge of edges) addObservation(out.edges, edge);

  out.sources = mergeSources([...out.sources, ...addition.sources]);
  out.notices = [...new Set([...out.notices, ...addition.notices])];
  for (const search of addition.searches) if (!out.searches.some(s => s.url === search.url)) out.searches.push(search);
  if (addition.abuse) {
    const hits = addition.abuse.hits.map(h => ({ ...h, subjectNodeId: ids.get(h.subjectNodeId) ?? h.subjectNodeId }));
    out.abuse = { checked: (out.abuse?.checked ?? 0) + addition.abuse.checked, hits: [...(out.abuse?.hits ?? []), ...hits] };
  }
  out.expansions = [...(out.expansions ?? []), { nodeId: anchorId, kind: addition.kind, target: addition.target, checkedAt: addition.checkedAt, addedNodes: out.nodes.length - before }];
  markCombinedCorroboration(out);
  out.trust = assessIdentityTrust(out);
  return out;
}
