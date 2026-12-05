import { describe, expect, it } from "vitest";
import { createSpeechDetector, downsample, encodeWav } from "@/components/assistant/voice-capture";
import { classifyConfirmation, DICTATION_COMMAND_HINT } from "@/components/assistant/confirmation";

/** Feed `levels` 100 ms apart starting at `t0`; returns every state and the next time. */
const feed = (detector: ReturnType<typeof createSpeechDetector>, levels: number[], t0 = 0) => {
  const states = levels.map((level, i) => detector.push(level, t0 + i * 100));
  return { states, last: states.at(-1), next: t0 + levels.length * 100 };
};
const repeat = (level: number, count: number) => Array.from({ length: count }, () => level);

describe("encodeWav", () => {
  it("writes 16-bit mono PCM with a RIFF/WAVE header, clamping samples", () => {
    const buffer = encodeWav(new Float32Array([0, 1, -1, 2]), 16000), view = new DataView(buffer);
    expect(buffer.byteLength).toBe(52);
    const text = (at: number) => String.fromCharCode(...new Uint8Array(buffer, at, 4));
    expect(text(0)).toBe("RIFF"); expect(text(8)).toBe("WAVE"); expect(text(12)).toBe("fmt "); expect(text(36)).toBe("data");
    expect(view.getUint16(22, true)).toBe(1); expect(view.getUint32(24, true)).toBe(16000); expect(view.getUint16(34, true)).toBe(16);
    expect([0, 1, 2, 3].map(i => view.getInt16(44 + i * 2, true))).toEqual([0, 32767, -32768, 32767]);
  });
});

describe("downsample", () => {
  it("averages each window down to the target rate", () => {
    const out = downsample(Float32Array.from({ length: 48 }, (_, i) => i), 48000, 16000);
    expect(out.length).toBe(16); expect(out[0]).toBe(1); expect(out[15]).toBe(46);
  });
  it("leaves audio already at or below the target rate alone", () => {
    const input = new Float32Array([1, 2]);
    expect(downsample(input, 16000, 16000)).toBe(input);
  });
});

describe("speech detector", () => {
  it("ends a turn after speech and 1.2 s of quiet", () => {
    const d = createSpeechDetector();
    const quiet = feed(d, repeat(0.005, 10));
    expect(quiet.last).toBe("waiting");
    const talk = feed(d, repeat(0.2, 5), quiet.next);
    expect(talk.last).toBe("speaking");
    // Last loud frame at talk.next - 100; quiet frames follow every 100 ms.
    const pause = feed(d, repeat(0.005, 11), talk.next);
    expect(pause.last).toBe("speaking"); // a 1.1 s pause between words keeps listening
    expect(feed(d, [0.005], pause.next).last).toBe("done");
  });
  it("keeps a turn alive through a soft word ending", () => {
    const d = createSpeechDetector();
    const talk = feed(d, [0.005, ...repeat(0.2, 5)]);
    const soft = feed(d, repeat(0.015, 15), talk.next); // 0.75 × the 0.02 start threshold
    expect(soft.states).not.toContain("done");
    const after = feed(d, repeat(0.005, 12), soft.next);
    expect(after.states.slice(0, -1)).not.toContain("done");
    expect(after.last).toBe("done");
  });
  it("a 1.0 s pause between words keeps listening", () => {
    const d = createSpeechDetector();
    const { states } = feed(d, [0.005, ...repeat(0.2, 5), ...repeat(0.005, 10), ...repeat(0.2, 5)]);
    expect(states).not.toContain("done");
  });
  it("honours a shorter wait for the rest of a sentence", () => {
    const d = createSpeechDetector({ waitMs: 5000 });
    expect(feed(d, repeat(0.005, 51)).last).toBe("silent");
  });
  it("adapts to a steady noisy room instead of hearing speech forever", () => {
    const d = createSpeechDetector();
    const { states, last } = feed(d, repeat(0.03, 90));
    expect(states).not.toContain("speaking");
    expect(last).toBe("silent");
  });
  it("ignores a single click", () => {
    const d = createSpeechDetector();
    const { states } = feed(d, [0.005, 0.005, 0.3, ...repeat(0.005, 15)]);
    expect(states).not.toContain("done");
    expect(states.at(-1)).toBe("waiting");
  });
  it("stops a recording at fifteen seconds", () => {
    const d = createSpeechDetector();
    const { states } = feed(d, [0.005, ...repeat(0.2, 152)]);
    expect(states.at(-1)).toBe("done");
    expect(states.indexOf("done")).toBeGreaterThan(140);
  });
});

describe("spoken confirmation", () => {
  it("accepts a short yes and refuses a no", () => {
    expect(classifyConfirmation("ya")).toBe("yes");
    expect(classifyConfirmation("iya jalankan")).toBe("yes");
    expect(classifyConfirmation("batal")).toBe("no");
  });
  it("treats a yes followed by doubt as no", () => {
    expect(classifyConfirmation("ya eh nanti dulu deh")).toBe("no");
  });
  it("hears everyday Indonesian refusals as no", () => {
    for (const no of ["nggak", "gak usah", "enggak jadi", "ga dulu", "ngga"]) expect(classifyConfirmation(no), no).toBe("no");
  });
  it("does not read 'gak apa-apa' as a refusal", () => {
    expect(classifyConfirmation("gak apa-apa, jalankan")).toBe("ask-d1");
    expect(classifyConfirmation("nggak apa apa lanjut")).toBe("ask-d1");
  });
  it("leaves the rest to the decision model", () => {
    expect(classifyConfirmation("ya tapi saya mau cek dulu kolomnya")).toBe("ask-d1");
    expect(classifyConfirmation("gas aja")).toBe("ask-d1");
    expect(classifyConfirmation("tidak apa-apa, jalankan")).toBe("ask-d1");
  });
  it("hints a command while dictating", () => {
    expect(DICTATION_COMMAND_HINT.test("buka halaman insiden")).toBe(true);
    expect(DICTATION_COMMAND_HINT.test("server utama kantor pusat")).toBe(false);
  });
});
