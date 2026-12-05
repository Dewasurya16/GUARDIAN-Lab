/** Loudness (0–1) that makes Dian move: the user's voice while she listens, her own voice while she talks. */

export interface Envelope { frameMs: number; levels: number[] }

/** Loudness of a 16-bit PCM WAV per `frameMs`, scaled so the loudest frame is 1; null for anything else. */
export function wavEnvelope(buffer: ArrayBuffer, frameMs = 40): Envelope | null {
  if (buffer.byteLength < 44) return null;
  const view = new DataView(buffer), tag = (at: number) => String.fromCharCode(...new Uint8Array(buffer, at, 4));
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;
  let channels = 0, rate = 0, bits = 0, dataAt = -1, dataSize = 0;
  for (let at = 12; at + 8 <= buffer.byteLength;) {
    const id = tag(at), size = view.getUint32(at + 4, true);
    if (id === "fmt ") { channels = view.getUint16(at + 10, true); rate = view.getUint32(at + 12, true); bits = view.getUint16(at + 22, true); }
    if (id === "data") { dataAt = at + 8; dataSize = Math.min(size, buffer.byteLength - dataAt); break; }
    at += 8 + size + (size % 2);
  }
  if (bits !== 16 || !channels || !rate || dataAt < 0) return null;
  const perFrame = Math.max(1, Math.round((rate * frameMs) / 1000)) * channels;
  const samples = Math.floor(dataSize / 2), levels: number[] = [];
  for (let start = 0; start < samples; start += perFrame) {
    let sum = 0; const end = Math.min(samples, start + perFrame);
    for (let i = start; i < end; i++) { const v = view.getInt16(dataAt + i * 2, true) / 32768; sum += v * v; }
    levels.push(Math.sqrt(sum / (end - start)));
  }
  const peak = Math.max(...levels, 1e-6);
  return { frameMs, levels: levels.map(v => v / peak) };
}

export const levelAt = (envelope: Envelope, ms: number) => envelope.levels[Math.floor(ms / envelope.frameMs)] ?? 0;

/** Microphone RMS (speech is roughly 0.03–0.3) to 0–1; room noise below 0.01 is silence. */
export const micLevel = (rms: number) => Math.min(1, Math.max(0, (rms - 0.01) * 8));

/** One animation-frame step: rise quickly with a syllable, fall back slowly. */
export const smoothLevel = (previous: number, target: number) => previous + (target - previous) * (target > previous ? 0.6 : 0.18);

/** Gentle nod when the voice starts again after a pause. */
export interface NodState { target: number; value: number; kickAt: number }
export const NOD_REST: NodState = { target: 0, value: 0, kickAt: -Infinity };
/** Nods closer together than this read as shaking, not stressing a word. */
export const NOD_GAP_MS = 350;

/** One frame of the nod: an onset lifts the target, the value eases toward it (no jump), and the target fades. */
export function nodStep(state: NodState, onset: boolean, now: number): NodState {
  const kick = onset && now - state.kickAt >= NOD_GAP_MS;
  const target = kick ? 1 : state.target * 0.9;
  const value = state.value + (target - state.value) * 0.22;
  return { target: target < 0.005 ? 0 : target, value: value < 0.005 && target < 0.005 ? 0 : value, kickAt: kick ? now : state.kickAt };
}

/** Loudness slowed down a lot, for the head tilt: it follows how loud a phrase is, not every syllable. */
export const calmLevel = (previous: number, target: number) => previous + (target - previous) * 0.06;
