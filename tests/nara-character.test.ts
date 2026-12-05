import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { encodeWav } from "@/components/assistant/voice-capture";
import { cueForReply, NARA_POSES, poseFor } from "@/components/assistant/nara/pose";
import { levelAt, micLevel, smoothLevel, wavEnvelope } from "@/components/assistant/nara/voice-level";
import { NaraCharacter } from "@/components/assistant/nara/nara-character";

const state = (over: Partial<Parameters<typeof poseFor>[0]> = {}) => poseFor({ status: "off", dictating: false, pending: false, cue: null, ...over });

describe("Dian's pose follows the voice session", () => {
  it("rests when the assistant is off, but still waves goodbye or apologises", () => {
    expect(state()).toBe("idle");
    expect(state({ cue: "bye" })).toBe("bye");
    expect(state({ cue: "sorry" })).toBe("sorry");
    expect(state({ cue: "point" })).toBe("idle");
    // Reactions while no conversation runs: a new result, a new critical case, the morning offer.
    expect(state({ cue: "alert" })).toBe("alert");
    expect(state({ cue: "happy" })).toBe("happy");
    expect(state({ cue: "think" })).toBe("think");
    expect(state({ cue: "greet" })).toBe("greet");
  });
  it("listens with a hand at the ear, types while dictating, and asks while a 'ya/batal' is pending", () => {
    expect(state({ status: "listening" })).toBe("listen");
    expect(state({ status: "listening", dictating: true })).toBe("type");
    expect(state({ status: "listening", pending: true })).toBe("ask");
    expect(state({ status: "speaking", pending: true })).toBe("ask");
    // the microphone reopening between Dian's question and the answer must not flash the idle pose
    expect(state({ status: "starting", pending: true })).toBe("ask");
    expect(state({ status: "listening", cue: "point" })).toBe("listen"); // listening always shows
  });
  it("shows the gesture of the last command while thinking or talking, then thinks and talks", () => {
    expect(state({ status: "speaking", cue: "point" })).toBe("point");
    expect(state({ status: "starting", cue: "greet" })).toBe("greet");
    expect(state({ status: "thinking" })).toBe("think");
    expect(state({ status: "speaking" })).toBe("talk");
    expect(state({ status: "starting" })).toBe("idle");
  });
});

describe("the gesture for each kind of reply", () => {
  it("maps what the assistant did to a gesture", () => {
    expect(cueForReply({ end: true })).toBe("bye");
    expect(cueForReply({ flagged: true })).toBe("sorry");
    expect(cueForReply({ reply: "Maaf, saya belum mengerti." })).toBe("sorry");
    expect(cueForReply({ tool: { status: "error" } })).toBe("sorry");
    expect(cueForReply({ tool: { status: "job" } })).toBe("scan");
    expect(cueForReply({ pageFill: { fields: [{ id: "f1" }] } })).toBe("type");
    expect(cueForReply({ focus: { id: "f1" } })).toBe("type");
    expect(cueForReply({ action: { type: "fill" } })).toBe("type");
    expect(cueForReply({ action: { type: "open" } })).toBe("point");
    expect(cueForReply({ press: { id: "c1" } })).toBe("point");
    expect(cueForReply({ results: [{ id: "x" }] })).toBe("point");
    expect(cueForReply({ memory: { saved: ["x"] } })).toBe("happy");
    expect(cueForReply({ tool: { status: "ok" } })).toBe("happy");
    expect(cueForReply({ reply: "Baik." })).toBeNull();
  });
  it("leaves a run proposal to the pending confirmation (ask)", () => {
    expect(cueForReply({ run: { id: "a1" }, pageFill: { fields: [{ id: "f1" }] } })).toBeNull();
  });
});

describe("voice level", () => {
  it("measures a WAV's loudness over time, loudest frame = 1", () => {
    const rate = 16_000, loud = Float32Array.from({ length: rate / 10 }, (_, i) => 0.5 * Math.sin(i / 3)), quiet = new Float32Array(rate / 10);
    const samples = new Float32Array(loud.length + quiet.length); samples.set(loud); samples.set(quiet, loud.length);
    const envelope = wavEnvelope(encodeWav(samples, rate), 50)!;
    expect(envelope.frameMs).toBe(50);
    expect(envelope.levels.map(v => Math.round(v * 10) / 10)).toEqual([1, 1, 0, 0]);
    expect(levelAt(envelope, 20)).toBeCloseTo(1, 1);
    expect(levelAt(envelope, 160)).toBe(0);
    expect(levelAt(envelope, 9_999)).toBe(0);
  });
  it("gives up on bytes that are not 16-bit PCM WAV", () => {
    expect(wavEnvelope(new Uint8Array([1, 2, 3]).buffer)).toBeNull();
  });
  it("turns microphone loudness into 0–1 and moves up faster than down", () => {
    expect(micLevel(0.005)).toBe(0);
    expect(micLevel(0.1)).toBeGreaterThan(0.5);
    expect(micLevel(2)).toBe(1);
    expect(smoothLevel(0, 1) - 0).toBeGreaterThan(1 - smoothLevel(1, 0));
  });
});

describe("Dian character", () => {
  it("draws every pose as a self-contained, decorative SVG in the Kejaksaan-style uniform", () => {
    for (const pose of NARA_POSES) {
      const html = renderToStaticMarkup(React.createElement(NaraCharacter, { pose, talking: false }));
      expect(html, pose).toContain(`data-pose="${pose}"`);
      expect(html).toContain('aria-hidden="true"');
      expect(html).toContain(">DIAN<"); // name tag
      expect(html).toContain("#5b3a2e"); // coklat tua, PDH Kejaksaan (PERJA 2/2018 lampiran I)
      expect(html).not.toMatch(/(?:href|src)="(?:https?:)?\/\//); // no external assets
    }
  });
  it("opens its mouth with the voice only while talking", () => {
    expect(renderToStaticMarkup(React.createElement(NaraCharacter, { pose: "talk", talking: true }))).toContain('class="nara-mouth-talk"');
    expect(renderToStaticMarkup(React.createElement(NaraCharacter, { pose: "idle", talking: false }))).not.toContain('class="nara-mouth-talk"');
  });
});
