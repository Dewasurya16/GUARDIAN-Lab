import type { OrbitCase } from "@/features/command-center/stats";
import type { ScanSeverity } from "@/features/scan-history/summarize";
import type { SecurityModule } from "@/lib/schemas/security";

// Client-safe copy of the range presets; stats.ts pulls in node:crypto through the cases types.
export const COMMAND_RANGE_OPTIONS = [7, 14, 30] as const;
export type CommandRangeOption = (typeof COMMAND_RANGE_OPTIONS)[number];

export const SEVERITY_ORDER: readonly ScanSeverity[] = ["low", "medium", "high", "critical"];

export const SEVERITY_LABEL: Record<ScanSeverity, string> = {
  low: "Rendah",
  medium: "Sedang",
  high: "Tinggi",
  critical: "Kritis",
};

/** Ring order from the core outward; one ring per source module. */
export const ORBIT_RINGS: readonly SecurityModule[] = [
  "osint_phishing",
  "malware_scan",
  "web_security",
  "os_hardening",
  "network_anomaly",
];

export const ORBIT_BASE_RADIUS = 1.65;
export const ORBIT_RING_GAP = 0.42;

const NODE_SIZE: Record<ScanSeverity, number> = { low: 0.07, medium: 0.09, high: 0.12, critical: 0.16 };
// Height above the ring plane: the 3D axis carries severity, so critical cases read as "rising" threats.
const NODE_ELEVATION: Record<ScanSeverity, number> = { low: 0, medium: 0.22, high: 0.48, critical: 0.8 };


/** Whole-number axis ticks from zero, stepping by 1, 2 or 5 times a power of ten. */
export function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / magnitude;
  const factor = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  const step = Math.max(1, factor * magnitude);
  const top = Math.ceil(max / step) * step;
  return Array.from({ length: top / step + 1 }, (_, i) => i * step);
}

export interface SegmentShare<K extends string> {
  key: K;
  value: number;
  share: number;
  label: string;
}

/** Parts of one whole, in input order; a zero part draws nothing. */
export function segmentShares<K extends string>(parts: Array<{ key: K; value: number }>): Array<SegmentShare<K>> {
  const total = parts.reduce((sum, part) => sum + part.value, 0);
  if (total <= 0) return [];
  return parts
    .filter((part) => part.value > 0)
    .map((part) => ({ ...part, share: part.value / total, label: `${Math.round((part.value / total) * 100)}%` }));
}

export interface OrbitNodeLayout {
  id: string;
  ring: number;
  radius: number;
  angle: number;
  size: number;
  elevation: number;
}

export function orbitLayout(cases: OrbitCase[]): OrbitNodeLayout[] {
  const ringOf = (module: SecurityModule) => {
    const index = ORBIT_RINGS.indexOf(module);
    return index === -1 ? ORBIT_RINGS.length - 1 : index;
  };
  const perRing = new Map<number, number>();
  for (const record of cases) {
    const ring = ringOf(record.sourceModule);
    perRing.set(ring, (perRing.get(ring) ?? 0) + 1);
  }
  const seen = new Map<number, number>();
  return cases.map((record) => {
    const ring = ringOf(record.sourceModule);
    const index = seen.get(ring) ?? 0;
    seen.set(ring, index + 1);
    const count = perRing.get(ring) ?? 1;
    return {
      id: record.id,
      ring,
      radius: ORBIT_BASE_RADIUS + ring * ORBIT_RING_GAP,
      // Offset each ring so nodes on neighbouring rings do not line up radially.
      angle: ring * 0.9 + (Math.PI * 2 * index) / count,
      size: NODE_SIZE[record.severity],
      elevation: NODE_ELEVATION[record.severity],
    };
  });
}

export interface IndicatorLink {
  from: string;
  to: string;
  indicator: string;
}

/** Links cases that share an indicator as a chain (a-b, b-c), so n related cases draw n-1 arcs, not n². */
export function indicatorLinks(cases: OrbitCase[]): IndicatorLink[] {
  const groups = new Map<string, string[]>();
  for (const record of cases) {
    const indicator = record.indicator?.trim().toLowerCase();
    if (!indicator) continue;
    const ids = groups.get(indicator) ?? [];
    ids.push(record.id);
    groups.set(indicator, ids);
  }
  const links: IndicatorLink[] = [];
  for (const [indicator, ids] of groups) {
    for (let i = 1; i < ids.length; i += 1) links.push({ from: ids[i - 1]!, to: ids[i]!, indicator });
  }
  return links;
}

/** Ids of the other cases sharing this case's indicator, in link order. */
export function relatedIds(links: IndicatorLink[], id: string): string[] {
  const indicator = links.find((link) => link.from === id || link.to === id)?.indicator;
  if (!indicator) return [];
  const ids = new Set(links.filter((link) => link.indicator === indicator).flatMap((link) => [link.from, link.to]));
  ids.delete(id);
  return [...ids];
}

const DAY_LABEL = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });

/** "2026-12-05" (already a WIB calendar day) to "5 Des". */
export function formatDayLabel(dayKey: string): string {
  const date = new Date(`${dayKey}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? dayKey : DAY_LABEL.format(date);
}

export function easeOutCubic(t: number): number {
  const clamped = Math.min(Math.max(t, 0), 1);
  return 1 - (1 - clamped) ** 3;
}
