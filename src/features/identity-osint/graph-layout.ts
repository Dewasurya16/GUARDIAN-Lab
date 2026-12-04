import type { IdentityEdge, IdentityNode } from "./types";

export interface IdentityGraphPoint { x: number; y: number; depth: number }

/** Shortest-path layers keep shared nodes unique and terminate even for cyclic evidence. */
export function layoutIdentityGraph(nodes: IdentityNode[], edges: IdentityEdge[]) {
  const ids = new Set(nodes.map(node => node.id));
  const rootId = nodes.find(node => node.kind === "target")?.id ?? nodes[0]?.id;
  const neighbors = new Map<string, string[]>();
  for (const edge of edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to)) continue;
    for (const [from, to] of [[edge.from, edge.to], [edge.to, edge.from]]) {
      const next = neighbors.get(from!) ?? [];
      next.push(to!); neighbors.set(from!, next);
    }
  }
  const depths = new Map<string, number>();
  if (rootId) {
    depths.set(rootId, 0);
    const queue = [rootId];
    for (let i = 0; i < queue.length; i++) {
      const from = queue[i]!;
      for (const to of neighbors.get(from) ?? []) {
        if (depths.has(to)) continue;
        depths.set(to, depths.get(from)! + 1); queue.push(to);
      }
    }
  }
  // Preserve disconnected observations rather than silently hiding them.
  const disconnectedDepth = Math.max(0, ...depths.values()) + 1;
  const layers = new Map<number, IdentityNode[]>();
  for (const node of nodes) {
    const depth = depths.get(node.id) ?? disconnectedDepth;
    const layer = layers.get(depth) ?? [];
    layer.push(node); layers.set(depth, layer);
  }
  const height = Math.max(320, ...[...layers.values()].map(layer => layer.length * 140 + 80));
  const width = Math.max(640, (Math.max(0, ...layers.keys()) + 1) * 300 + 20);
  const points = new Map<string, IdentityGraphPoint>();
  for (const [depth, layer] of layers) {
    layer.forEach((node, index) => points.set(node.id, {
      x: 150 + depth * 300,
      y: (height - layer.length * 140) / 2 + index * 140 + 40,
      depth,
    }));
  }
  return { points, width, height, rootId };
}

export function identityEdgePath(start: IdentityGraphPoint, end: IdentityGraphPoint): string {
  if (start.x === end.x && start.y === end.y) {
    return `M ${start.x - 15} ${start.y - 15} C ${start.x - 90} ${start.y - 100}, ${start.x + 90} ${start.y - 100}, ${start.x + 15} ${start.y - 15}`;
  }
  if (start.x === end.x) {
    const controlX = start.x + 105;
    return `M ${start.x + 22} ${start.y} C ${controlX} ${start.y}, ${controlX} ${end.y}, ${end.x + 22} ${end.y}`;
  }
  const direction = end.x > start.x ? 1 : -1;
  const midX = (start.x + end.x) / 2;
  return `M ${start.x + direction * 22} ${start.y} C ${midX} ${start.y}, ${midX} ${end.y}, ${end.x - direction * 22} ${end.y}`;
}
