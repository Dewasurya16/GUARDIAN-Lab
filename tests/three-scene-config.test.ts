import { describe, expect, it } from "vitest";
import {
  clampPointerParallax,
  computeSmoothBlendFactor,
  createOrbitalModuleNodes,
} from "@/components/three/scene-math";

describe("Three.js Tactical Scene Math (src/components/three/scene-math.ts)", () => {
  it("generates 4 finite 3D orbital nodes matching the 4 GUARDIANS security modules", () => {
    const nodes = createOrbitalModuleNodes(2.4);

    expect(nodes).toHaveLength(4);
    expect(nodes.map((n) => n.moduleKey)).toEqual([
      "osint-phishing",
      "malware-scan",
      "web-security",
      "network-anomaly",
    ]);

    for (const node of nodes) {
      const dist = Math.hypot(node.position[0], node.position[1], node.position[2]);
      expect(Number.isFinite(dist)).toBe(true);
      expect(dist).toBeGreaterThan(1.5);
      expect(dist).toBeLessThan(3.5);
    }
  });

  it("clamps pointer parallax coordinates safely within max tilt radians", () => {
    const clamped = clampPointerParallax(5, -8, 0.35);
    expect(clamped.rotX).toBe(-0.35);
    expect(clamped.rotY).toBe(0.35);

    const safeNan = clampPointerParallax(Number.NaN, Number.POSITIVE_INFINITY, 0.35);
    expect(safeNan).toEqual({ rotX: 0, rotY: 0 });
  });

  it("computes bounded exponential blend factors for frame-rate-independent 3D theme transitions", () => {
    const step20ms = computeSmoothBlendFactor(20, 6.2);
    expect(step20ms).toBeGreaterThan(0.08);
    expect(step20ms).toBeLessThan(0.18);

    // Clamps giant background-tab wake spikes to 100ms
    expect(computeSmoothBlendFactor(5000, 6.2)).toBeCloseTo(
      computeSmoothBlendFactor(100, 6.2),
      6,
    );

    expect(computeSmoothBlendFactor(0)).toBe(0);
    expect(computeSmoothBlendFactor(-16)).toBe(0);
    expect(computeSmoothBlendFactor(Number.NaN)).toBe(0);
  });
});
