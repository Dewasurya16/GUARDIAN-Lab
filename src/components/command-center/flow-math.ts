import type { GuardiansTheme } from "@/components/theme/theme-config";
import type { ScanSeverity, ScanSummaryModule } from "@/features/scan-history/summarize";

export interface OrbitPalette {
  background: string;
  grid: string;
  ring: string;
  core: string;
  coreInner: string;
  sweep: string;
  link: string;
  dust: string;
  tower: string;
  flowSafe: string;
  flowDanger: string;
  severity: Record<ScanSeverity, string>;
  /** Enables luminous tactical hologram rendering (additive blending + UnrealBloomPass). */
  glow: boolean;
}

/**
 * Viewport palettes per theme. Both themes render as live luminous tactical consoles
 * (terracotta ember in Dark Mode, deep pine-emerald in Light Mode) so bloom lands on
 * critical cases and active flows stay vivid in either mode.
 */
export const ORBIT_THEMES: Record<GuardiansTheme, OrbitPalette> = {
  dark: {
    background: "#0b0a09",
    grid: "#3a322c",
    ring: "#4a3f37",
    core: "#e0765f",
    coreInner: "#ffb59f",
    sweep: "#e0765f",
    link: "#f2c14e",
    dust: "#8c7b6d",
    tower: "#5e5048",
    flowSafe: "#b9a998",
    flowDanger: "#ff9478",
    severity: { low: "#8a5a4e", medium: "#c96f5b", high: "#ff9478", critical: "#ffc4b6" },
    glow: true,
  },
  light: {
    background: "#07140f",
    grid: "#1c4334",
    ring: "#285d48",
    core: "#2ec987",
    coreInner: "#96fad0",
    sweep: "#2ec987",
    link: "#a6f7ce",
    dust: "#558c75",
    tower: "#245240",
    flowSafe: "#52a884",
    flowDanger: "#7ef7bf",
    severity: { low: "#2e7356", medium: "#3db382", high: "#7ef7bf", critical: "#c4ffe4" },
    glow: true,
  },
};

export interface ModuleFlowInput {
  module: ScanSummaryModule;
  count: number;
  dangerous: number;
}

export interface FlowStream {
  module: ScanSummaryModule;
  particles: number;
  dangerousParticles: number;
}

// A module with even one scan keeps a visible trickle, so a quiet stream never reads as "no scans".
const MIN_PARTICLES = 3;

/** Shares a fixed particle pool between module streams in proportion to their scan counts. */
export function flowStreams(modules: ModuleFlowInput[], pool: number): FlowStream[] {
  const total = modules.reduce((sum, entry) => sum + entry.count, 0);
  if (total <= 0) return modules.map((entry) => ({ module: entry.module, particles: 0, dangerousParticles: 0 }));

  const particles = modules.map((entry) => (entry.count > 0 ? Math.max(MIN_PARTICLES, Math.round((pool * entry.count) / total)) : 0));
  let excess = particles.reduce((sum, value) => sum + value, 0) - pool;
  while (excess > 0) {
    let largest = -1;
    particles.forEach((value, index) => {
      if (value > MIN_PARTICLES && (largest === -1 || value > particles[largest]!)) largest = index;
    });
    if (largest === -1) break;
    particles[largest]! -= 1;
    excess -= 1;
  }

  return modules.map((entry, index) => {
    const share = particles[index]!;
    const rounded = entry.count > 0 ? Math.round((share * entry.dangerous) / entry.count) : 0;
    const dangerousParticles = Math.min(share, entry.dangerous > 0 ? Math.max(1, rounded) : 0);
    return { module: entry.module, particles: share, dangerousParticles };
  });
}

export interface TowerSpot {
  x: number;
  z: number;
}

const TOWER_ROW_Z = -5.4;

/**
 * Where the module towers (flow stage 1) stand: one row behind the orbit, so the flow reads back to front
 * (towers, then the core, then the cases nearest the camera) and no tower hides another in perspective.
 * Wide viewports get a wider row.
 */
export function towerLayout(count: number, wide: boolean): TowerSpot[] {
  const spread = wide ? 8.4 : 5;
  return Array.from({ length: count }, (_, index) => ({
    x: count > 1 ? (index / (count - 1) - 0.5) * spread : 0,
    z: TOWER_ROW_Z,
  }));
}
