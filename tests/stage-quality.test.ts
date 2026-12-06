import { describe, expect, it } from "vitest";
import { resolveStageQuality, scrollFraction } from "@/components/three/scene-math";

describe("resolveStageQuality", () => {
  it("keeps the full scene on a fine-pointer machine with enough cores", () => {
    const q = resolveStageQuality({ devicePixelRatio: 1, coarsePointer: false, cores: 8 });
    expect(q.lite).toBe(false);
    expect(q.pixelRatio).toBe(1);
    expect(q.antialias).toBe(true);
    expect(q.frameIntervalMs).toBe(20);
    expect(q.fluidDetail).toBe(4);
    expect(q.starCount).toBe(320);
  });

  it("caps resolution and drops MSAA on high-density desktop screens", () => {
    const q = resolveStageQuality({ devicePixelRatio: 2, coarsePointer: false, cores: 8 });
    expect(q.lite).toBe(false);
    expect(q.pixelRatio).toBe(1.25);
    expect(q.antialias).toBe(false);
  });

  it("switches phones and tablets (coarse pointer) to the lite scene", () => {
    const q = resolveStageQuality({ devicePixelRatio: 3, coarsePointer: true, cores: 8 });
    expect(q.lite).toBe(true);
    expect(q.pixelRatio).toBe(1);
    expect(q.antialias).toBe(false);
    expect(q.frameIntervalMs).toBe(33);
    expect(q.fluidDetail).toBeLessThan(4);
    expect(q.starCount).toBeLessThan(320);
  });

  it("switches low-core machines to the lite scene even with a mouse", () => {
    expect(resolveStageQuality({ devicePixelRatio: 1, coarsePointer: false, cores: 4 }).lite).toBe(true);
  });

  it("treats an unknown core count as capable", () => {
    expect(resolveStageQuality({ devicePixelRatio: 1, coarsePointer: false, cores: undefined }).lite).toBe(false);
  });
});

describe("scrollFraction", () => {
  it("maps scroll position into 0..1", () => {
    expect(scrollFraction(0, 1000)).toBe(0);
    expect(scrollFraction(250, 1000)).toBe(0.25);
    expect(scrollFraction(1000, 1000)).toBe(1);
  });

  it("clamps overscroll and guards pages that cannot scroll", () => {
    expect(scrollFraction(-40, 1000)).toBe(0);
    expect(scrollFraction(1200, 1000)).toBe(1);
    expect(scrollFraction(10, 0)).toBe(1);
    expect(scrollFraction(0, 0)).toBe(0);
  });
});
