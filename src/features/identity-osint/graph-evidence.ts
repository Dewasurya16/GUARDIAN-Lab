import type { IdentityEdge, IdentityReport } from "./types";

/** Keep distinct observations for a pair; repeated scans of one observation refresh its timestamp. */
export function addObservation(edges: IdentityEdge[], edge: IdentityEdge): void {
  if (edge.from === edge.to) return;
  const existing = edges.find(item => item.from === edge.from && item.to === edge.to &&
    item.evidence === edge.evidence && item.label === edge.label && item.sourceUrl === edge.sourceUrl);
  if (!existing) edges.push(edge);
  else if (edge.checkedAt && (!existing.checkedAt || edge.checkedAt > existing.checkedAt)) existing.checkedAt = edge.checkedAt;
}

/** A published path can support an association, not verify ownership of the identifiers. */
export function markCombinedCorroboration(report: IdentityReport): void {
  if (!report.combined) return;
  const root = report.nodes.find(node => node.kind === "target");
  if (!root) {
    report.combined.corroborated = [];
    return;
  }
  // Shared usernames, registration platforms and business/email domains give context, not a link between identities.
  const admissible = new Map(report.nodes
    .filter(node => node.id === root.id || node.kind === "email" ||
      (node.kind === "phone_info" && node.evidence !== "metadata") ||
      (node.kind === "profile" && node.userScanner?.confidence !== "conflicting"))
    .map(node => [node.id, node]));
  const neighbors = new Map<string, string[]>();
  for (const edge of report.edges) {
    if (!admissible.has(edge.from) || !admissible.has(edge.to)) continue;
    // The entry point for a username search may be a candidate profile. All subsequent hops need published evidence.
    const usernameSeed = report.kind === "username" && edge.evidence === "candidate" &&
      edge.from === root.id && admissible.get(edge.to)?.kind === "profile";
    if (edge.evidence !== "published" && !usernameSeed) continue;
    for (const [from, to] of [[edge.from, edge.to], [edge.to, edge.from]] as const) {
      const adjacent = neighbors.get(from) ?? [];
      adjacent.push(to);
      neighbors.set(from, adjacent);
    }
  }
  const visited = new Set([root.id]);
  const queue = [root.id];
  for (const id of queue) {
    for (const next of neighbors.get(id) ?? []) {
      if (visited.has(next)) continue;
      visited.add(next);
      queue.push(next);
    }
  }
  report.combined.corroborated = report.combined.inputs.filter(input => visited.has(input.nodeId)).map(input => input.nodeId);
}
