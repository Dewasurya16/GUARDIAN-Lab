/**
 * Pure audio helpers for server-side listening: find where the user starts and stops talking, then
 * package the recording as 16 kHz mono WAV for the transcription model. No DOM here (unit-tested in node).
 */

/** 16-bit PCM mono WAV with a 44-byte header. Samples outside [-1, 1] are clamped. */
export function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2), view = new DataView(buffer);
  const text = (at: number, value: string) => { for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i)); };
  text(0, "RIFF"); view.setUint32(4, 36 + samples.length * 2, true); text(8, "WAVE");
  text(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, "data"); view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]!));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

/** Average each window of `input` down to `toRate`. Audio already at or below the rate is returned as is. */
export function downsample(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate <= toRate) return input;
  const ratio = fromRate / toRate, out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * ratio), end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j]!;
    out[i] = sum / Math.max(1, end - start);
  }
  return out;
}

export function rms(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i]! * samples[i]!;
  return Math.sqrt(sum / Math.max(1, samples.length));
}

export type DetectorState = "waiting" | "speaking" | "done" | "silent";
export interface DetectorOptions {
  /** Lowest level that counts as speech, whatever the room. */
  minThreshold?: number;
  /** Quiet after speech that ends the turn. */
  silenceMs?: number;
  /** Once speaking, a level at or above this share of the start threshold still counts as speech (soft word endings). */
  keepRatio?: number;
  /** Longest recording, from the start of speech. */
  maxMs?: number;
  /** Give up when nobody speaks for this long. */
  waitMs?: number;
  /** Shorter bursts (a click, a cough) are ignored. */
  minSpeechMs?: number;
}

/**
 * Energy-based end-of-speech detection. The threshold follows the room's noise floor (an average of the
 * level while waiting), so steady background noise is not taken for speech. Once speaking, a lower level keeps the
 * turn alive, so a word ending softly is not taken for the end. Terminal states latch.
 */
export function createSpeechDetector(options: DetectorOptions = {}) {
  // 1.2 s of quiet ends a turn: at 0.8 s a pause in the middle of a sentence cut it off (user, 2026-12-05).
  const { minThreshold = 0.02, silenceMs = 1200, maxMs = 15_000, waitMs = 8000, minSpeechMs = 80, keepRatio = 0.6 } = options;
  let state: DetectorState = "waiting", floor: number | null = null, waitStart = 0, speechStart = 0, lastLoud = 0;
  return {
    push(level: number, now: number): DetectorState {
      if (state === "done" || state === "silent") return state;
      // The first reading seeds the noise floor, capped so a user already talking is still heard.
      if (floor === null) { floor = Math.min(level, minThreshold); waitStart = now; }
      const threshold = Math.max(minThreshold, floor * 2.5);
      if (state === "waiting") {
        if (level >= threshold) { state = "speaking"; speechStart = lastLoud = now; return state; }
        floor = floor * 0.95 + level * 0.05;
        if (now - waitStart >= waitMs) state = "silent";
        return state;
      }
      if (now - speechStart >= maxMs) return state = "done";
      if (level >= threshold * keepRatio) { lastLoud = now; return state; }
      if (now - lastLoud >= silenceMs) state = lastLoud - speechStart >= minSpeechMs ? "done" : "waiting";
      return state;
    },
  };
}
