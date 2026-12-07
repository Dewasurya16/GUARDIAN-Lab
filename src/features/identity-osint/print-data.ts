import { mergeSources, preferInstagramDetection } from "@/features/identity-osint/graph-merge";
import { TRUST_VERSION, assessIdentityTrust, isCorroborated, isValidAccount, type TrustAssessment } from "@/features/identity-osint/trust-score";
import type { IdentityNode, IdentityReport } from "@/features/identity-osint/types";

/**
 * The assessment to print. One stored under the current rules is used as is; an older one (which may list
 * factors that were since removed) is scored again. A report that was never assessed prints none.
 */
export function trustForPrint(report: IdentityReport): TrustAssessment | null {
  if (report.trust?.version === TRUST_VERSION) return report.trust;
  return report.abuse || report.trust ? assessIdentityTrust(report) : null;
}
import { canonicalAccountUrl } from "@/lib/tools/identity-merge";

const labelKey = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();

function findingKey(node: IdentityNode, reportKind: IdentityReport["kind"]) {
  const kind = node.kind === "target" ? reportKind === "phone" ? "phone_info" : reportKind : node.kind;
  if (kind === "profile") {
    if (node.url && /^https?:\/\//i.test(node.url)) {
      try { return "account:" + canonicalAccountUrl(node.url); } catch { /* no comparable URL */ }
    }
  } else if (kind === "place" && node.place) {
    try {
      const url = new URL(node.place.mapsUrl);
      const placeId = url.searchParams.get("query_place_id");
      return "place:" + (placeId ?? url.href);
    } catch { /* no comparable listing */ }
  } else if (kind === "phone_info" && node.evidence !== "metadata" && /^\+?[\d\s().-]+$/.test(node.label)) {
    const digits = node.label.replace(/\D/g, "");
    if (digits) return "phone:" + (node.label.trim().startsWith("+") ? "+" : "") + digits;
  } else if (["email", "username", "platform", "domain"].includes(kind)) {
    return kind + ":" + labelKey(node.label);
  }
  return "node:" + node.id;
}

function strongerNode(a: IdentityNode, b: IdentityNode) {
  const strength = (node: IdentityNode) => node.kind === "target" ? 4 : node.evidence === "input" ? 3
    : isCorroborated(node) ? 2 : node.evidence === "published" || isValidAccount(node) ? 1 : 0;
  return strength(b) > strength(a) ? b : a;
}

/** Print a single row for the same finding, retaining contributing sources and the best available evidence. */
export function prepareIdentityReportForPrint(report: IdentityReport): IdentityReport {
  const groups = new Map<string, { node: IdentityNode; sources: Set<string> }>();
  const keysById = new Map<string, string>();
  for (const incoming of report.nodes) {
    const key = findingKey(incoming, report.kind);
    keysById.set(incoming.id, key);
    const group = groups.get(key);
    if (!group) { groups.set(key, { node: incoming, sources: new Set([incoming.source]) }); continue; }
    const current = group.node;
    const best = strongerNode(current, incoming);
    const other = best === current ? incoming : current;
    group.sources.add(incoming.source);
    group.node = {
      ...best,
      source: [...group.sources].join(" · "),
      userScanner: best.userScanner ?? other.userScanner,
      availability: best.availability?.status === "available" ? best.availability : other.availability ?? best.availability,
      activity: best.activity ?? other.activity,
      activityStatus: best.activityStatus ?? other.activityStatus,
      botAssessment: best.botAssessment?.score != null ? best.botAssessment : other.botAssessment ?? best.botAssessment,
      instagramBot: preferInstagramDetection(current.instagramBot, incoming.instagramBot),
    };
  }
  const idFor = (id: string) => groups.get(keysById.get(id) ?? "")?.node.id ?? id;
  const hits = new Map<string, NonNullable<IdentityReport["abuse"]>["hits"][number]>();
  for (const hit of report.abuse?.hits ?? []) {
    const subjectNodeId = idFor(hit.subjectNodeId);
    const key = JSON.stringify([subjectNodeId, hit.source, hit.subject, hit.detail, hit.lastSeen ?? "", hit.url ?? ""]);
    const previous = hits.get(key);
    if (!previous || (previous.strength === "weak" && hit.strength === "strong")) hits.set(key, { ...hit, subjectNodeId });
  }
  const edges: IdentityReport["edges"] = [];
  const edgeKeys = new Set<string>();
  for (const edge of report.edges) {
    const from = idFor(edge.from), to = idFor(edge.to);
    const key = JSON.stringify([from, to, edge.label, edge.evidence, edge.sourceUrl]);
    if (from === to || edgeKeys.has(key)) continue;
    edgeKeys.add(key);
    edges.push({ ...edge, from, to });
  }
  return {
    ...report,
    nodes: [...groups.values()].map(({ node }) => node),
    edges,
    sources: mergeSources(report.sources),
    notices: [...new Set(report.notices ?? [])],
    abuse: report.abuse ? { ...report.abuse, hits: [...hits.values()] } : undefined,
  };
}

/** Keep only coarse, self-reported places. Phone prefixes and account matches are not locations of a person. */
export function publicProfileRegions(nodes: IdentityNode[]) {
  const regions = new Map<string, { value: string; sources: Set<string> }>();
  const add = (raw: string | undefined, source: string) => {
    const value = raw?.trim();
    if (!value || value.length > 80 || !/^[\p{L}\p{M} .,'’()-]+$/u.test(value) ||
        /\b(?:jl|jalan|gang|blok|rumah|street|road|avenue|apartment)\b/i.test(value)) return;
    const key = labelKey(value);
    const region = regions.get(key) ?? { value, sources: new Set<string>() };
    region.sources.add(source);
    regions.set(key, region);
  };
  for (const node of nodes) {
    const scanned = node.userScanner;
    if (node.kind !== "profile" || scanned?.confidence === "conflicting") continue;
    if (scanned) for (const field of ["city", "region", "country", "location"]) add(scanned.metadata[field], scanned.site);
    // Stated by the account (profile field) or its platform (country); geotags are places visited, not stated.
    for (const signal of node.locationSignals ?? []) if (signal.kind === "profile_location" || signal.kind === "platform_country") add(signal.value, signal.source);
  }
  return [...regions.values()].map(region => ({ value: region.value, sources: [...region.sources] }));
}
