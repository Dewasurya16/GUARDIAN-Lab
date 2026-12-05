/**
 * How Nara's spoken text is cut into parts for the TTS model. Shared by the browser (which asks for audio part by part)
 * and the server (which knows the app's fixed parts, to reuse their audio), so both cut the same text the same way.
 */

/** A first sentence longer than this is cut at a comma: TTS time grows with length (~1.5 s short, ~3 s long). */
const LONG_FIRST = 60;
/** Each side of that cut keeps at least this many characters. */
const MIN_PIECE = 20;

/**
 * Sentences, so the first one plays while the rest are still being made. A tiny opener ("Baik.") rides with the next
 * sentence; at most three parts. Splits only where whitespace follows the punctuation, so "contoh.com" stays whole.
 */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  for (const part of text.replace(/\s+/g, " ").trim().split(/(?<=[.!?…])\s+/).filter(Boolean)) {
    const last = out.at(-1);
    if (last !== undefined && (last.length < 12 || out.length >= 3)) out[out.length - 1] = `${last} ${part}`;
    else out.push(part);
  }
  const first = out[0];
  if (first && first.length > LONG_FIRST) {
    const comma = [...first.matchAll(/[,;]\s/g)].map(m => m.index!).find(i => i + 1 >= MIN_PIECE && first.length - i - 2 >= MIN_PIECE);
    if (comma !== undefined) {
      out.splice(0, 1, first.slice(0, comma + 1), first.slice(comma + 2));
      if (out.length > 3) out.splice(2, out.length - 2, out.slice(2).join(" "));
    }
  }
  return out.map(s => s.slice(0, 500));
}
