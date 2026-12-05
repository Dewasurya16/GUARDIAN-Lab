import { describe, expect, it } from "vitest";
import { flowStreams, towerLayout } from "@/components/command-center/flow-math";

describe("flowStreams", () => {
  it("splits the particle pool in proportion to scan counts and keeps the dangerous share", () => {
    const streams = flowStreams(
      [
        { module: "web_security", count: 30, dangerous: 15 },
        { module: "malware_scan", count: 10, dangerous: 0 },
      ],
      80,
    );
    expect(streams).toEqual([
      { module: "web_security", particles: 60, dangerousParticles: 30 },
      { module: "malware_scan", particles: 20, dangerousParticles: 0 },
    ]);
  });

  it("gives a busy-enough minimum to small modules and nothing to idle ones", () => {
    const streams = flowStreams(
      [
        { module: "web_security", count: 500, dangerous: 0 },
        { module: "qr_phishing", count: 1, dangerous: 1 },
        { module: "os_hardening", count: 0, dangerous: 0 },
      ],
      100,
    );
    const byModule = Object.fromEntries(streams.map((stream) => [stream.module, stream]));
    expect(byModule.qr_phishing).toEqual({ module: "qr_phishing", particles: 3, dangerousParticles: 3 });
    expect(byModule.os_hardening!.particles).toBe(0);
    expect(streams.reduce((sum, stream) => sum + stream.particles, 0)).toBeLessThanOrEqual(100);
  });

  it("marks at least one particle dangerous when a module has any dangerous scan", () => {
    const [stream] = flowStreams([{ module: "web_security", count: 1000, dangerous: 1 }], 50);
    expect(stream!.dangerousParticles).toBe(1);
  });
});

describe("towerLayout", () => {
  it("lines towers up in one row behind the orbit, left to right, so none hides another", () => {
    const towers = towerLayout(5, true);
    expect(towers).toHaveLength(5);
    expect(new Set(towers.map((tower) => tower.z)).size).toBe(1);
    expect(towers[0]!.z).toBeLessThan(-4);
    expect(towers.map((tower) => tower.x)).toEqual([...towers.map((tower) => tower.x)].sort((a, b) => a - b));
  });

  it("spreads the row wider on wide screens than on phones", () => {
    const spread = (wide: boolean) => {
      const xs = towerLayout(5, wide).map((tower) => tower.x);
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(spread(true)).toBeGreaterThan(spread(false));
  });
});
