import { describe, expect, it } from "vitest";
import { IDLE_ACTS, IDLE_ACT_POSE, idleGapMs, nextIdleAct } from "@/components/assistant/nara/pose";

describe("Dian idle acts", () => {
  it("never repeats the previous act", () => {
    for (const previous of IDLE_ACTS) {
      for (const r of [0, 0.25, 0.5, 0.75, 0.9999]) expect(nextIdleAct(previous, () => r)).not.toBe(previous);
    }
  });

  it("can reach every act", () => {
    const seen = new Set(Array.from({ length: 50 }, (_, i) => nextIdleAct(null, () => i / 50)));
    expect([...seen].sort()).toEqual([...IDLE_ACTS].sort());
  });

  it("waits 6 to 12 seconds between acts and keeps each act short", () => {
    expect(idleGapMs(() => 0)).toBe(6000);
    expect(idleGapMs(() => 0.9999)).toBeLessThan(12000);
    for (const act of IDLE_ACTS) expect(IDLE_ACT_POSE[act].ms).toBeLessThanOrEqual(3000);
  });
});

describe("Dian talking gestures", () => {
  it("changes gesture without repeating and can reach each one", async () => {
    const { TALK_GESTURES, nextTalkGesture, talkGestureMs } = await import("@/components/assistant/nara/pose");
    for (const previous of TALK_GESTURES) for (const r of [0, 0.5, 0.9999]) expect(nextTalkGesture(previous, () => r)).not.toBe(previous);
    expect(new Set(Array.from({ length: 60 }, (_, i) => nextTalkGesture(null, () => i / 60))).size).toBe(TALK_GESTURES.length);
    for (const r of [0, 0.5, 0.9999]) expect(talkGestureMs(() => r)).toBeGreaterThanOrEqual(1400);
    for (const r of [0, 0.5, 0.9999]) expect(talkGestureMs(() => r)).toBeLessThanOrEqual(2800);
  });
});

describe("speech nod", () => {
  it("rises smoothly instead of jumping, ignores onsets closer than the gap, and settles back to rest", async () => {
    const { NOD_REST, NOD_GAP_MS, nodStep } = await import("@/components/assistant/nara/voice-level");
    let nod = nodStep(NOD_REST, true, 1000);
    expect(nod.value).toBeGreaterThan(0);
    expect(nod.value).toBeLessThan(0.5); // no jump in one frame
    for (let t = 1016; t < 1100; t += 16) nod = nodStep(nod, false, t);
    expect(nod.value).toBeGreaterThan(0.5);
    const kickAt = nod.kickAt;
    nod = nodStep(nod, true, 1000 + NOD_GAP_MS - 50); // too soon: ignored
    expect(nod.kickAt).toBe(kickAt);
    nod = nodStep(nod, true, 1000 + NOD_GAP_MS + 10);
    expect(nod.kickAt).toBe(1000 + NOD_GAP_MS + 10);
    for (let t = 2000; t < 4000; t += 16) nod = nodStep(nod, false, t);
    expect(nod.value).toBe(0);
  });
});

describe("calm level", () => {
  it("follows loudness slowly, so the head does not shake with every sound", async () => {
    const { calmLevel } = await import("@/components/assistant/nara/voice-level");
    expect(calmLevel(0, 1)).toBeLessThan(0.1);
    let v = 0;
    for (let i = 0; i < 120; i++) v = calmLevel(v, i % 2 ? 1 : 0); // loudness flipping every frame
    expect(v).toBeGreaterThan(0.35);
    expect(v).toBeLessThan(0.65);
  });
});
