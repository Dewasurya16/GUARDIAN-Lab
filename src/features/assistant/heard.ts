/**
 * What Dian heard, made usable (browser + server, no DOM):
 * - `correctHeard` fixes known mishearings of the app's terms without touching values the user said;
 * - `isDangling` / `continuation` keep a sentence that stopped in the middle until the rest is said.
 */

/** Known mishearings → the app's terms. Whole words only, case-insensitive; the replacement is lower case. */
export const CORRECTIONS: [RegExp, string][] = [
  [/fishing|pishing|fising|pising|fisying/, "phishing"],
  [/malwer|mal wer|malwar|melwer/, "malware"],
  [/data (?:bris|brits|bridge|breech|brich|brit)/, "data breach"],
  [/jalan,?\s+kan/, "jalankan"],
  [/web sekuriti|web securiti|websekuriti/, "web security"],
  [/hardning|har dening/, "hardening"],
  [/e-mail/, "email"],
  // Measured on 2026-12-05 (gemini-3.5-transcribe): "cek phishing di email kantor" → "check fishing di email Canter",
  // "cek reputasi" → "Cek reputation".
  [/check/, "cek"],
  [/canter/, "kantor"],
  [/reputation/, "reputasi"],
].map(([pattern, to]) => [new RegExp(`(?<![\\p{L}\\p{N}.@/_-])(?:${(pattern as RegExp).source})(?![\\p{L}\\p{N}.@/_-])`, "giu"), to as string]);

/** Words that turn the neighbouring word into part of a spoken value ("fishing titik com", "username fishing"). */
const SYMBOL_WORDS = new Set(["titik", "dot", "et", "at", "garis", "strip", "underscore", "slash"]);
const NAMES_A_VALUE = new Set(["username", "akun", "user", "pengguna", "nama"]);
const wordBefore = (text: string, at: number) => /([\p{L}\p{N}]+)[^\p{L}\p{N}]*$/u.exec(text.slice(0, at))?.[1]?.toLowerCase() ?? "";
const wordAfter = (text: string, at: number) => /^[^\p{L}\p{N}]*([\p{L}\p{N}]+)/u.exec(text.slice(at))?.[1]?.toLowerCase() ?? "";

export function correctHeard(text: string): string {
  // "contoh .co.id" (a space the transcription put before the dot) → "contoh.co.id".
  let out = text.replace(/([\p{L}\p{N}]) \.(?=[a-z]{2,}\b)/giu, "$1.");
  for (const [pattern, to] of CORRECTIONS) {
    out = out.replace(pattern, (match: string, offset: number, whole: string) => {
      const before = wordBefore(whole, offset), after = wordAfter(whole, offset + match.length);
      return SYMBOL_WORDS.has(before) || SYMBOL_WORDS.has(after) || NAMES_A_VALUE.has(before) ? match : to;
    });
  }
  return out;
}

/** A sentence ending on one of these words was cut off: a connector, a word that introduces a value, or a verb without its object. */
const DANGLING = new Set([
  "dan", "lalu", "kemudian", "terus", "atau", "serta", "dengan", "untuk", "ke", "di", "dari", "yang", "pada", "buat",
  "titik", "et", "garis", "tanda", "domain", "email", "alamat", "nomor", "username", "akun", "url", "situs", "hash", "ip",
  // "Buka halaman" alone opened the home page in the browser check (2026-12-05): the page's name was still to come.
  "halaman",
  "periksa", "cek", "check", "cari", "buka", "isi", "scan", "pindai", "telusuri", "analisis", "tolong",
]);

export function isDangling(text: string): boolean {
  const last = text.trim().replace(/[.,!?…]+$/u, "").split(/\s+/).at(-1)?.toLowerCase() ?? "";
  return DANGLING.has(last);
}

/** How long Dian waits for the rest of a dangling sentence before acting on what she has. */
export const CONTINUE_WAIT_MS = 5000;
const MAX_PIECES = 3, MAX_LENGTH = 800;

/**
 * One more piece of speech. A dangling sentence is kept (Dian listens on) unless a confirmation or choice is pending
 * (`blocked`: short answers), three pieces were joined already, or the text is too long; otherwise it is handled.
 */
export function continuation(kept: { text: string; pieces: number } | null, utterance: string, blocked: boolean):
  { kind: "keep"; text: string; pieces: number } | { kind: "handle"; text: string } {
  // The transcription ends each piece with a full stop ("Periksa domain."); inside the joined sentence it goes.
  const text = (kept ? `${kept.text.trim().replace(/[.,!?…]+$/u, "")} ${utterance.trim()}` : utterance.trim()).trim();
  const pieces = (kept?.pieces ?? 0) + 1;
  if (!blocked && pieces < MAX_PIECES && text.length <= MAX_LENGTH && isDangling(text)) return { kind: "keep", text, pieces };
  return { kind: "handle", text: text.slice(0, MAX_LENGTH) };
}
