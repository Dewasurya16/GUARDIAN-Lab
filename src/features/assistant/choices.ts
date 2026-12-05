/**
 * Spoken service choices (browser + server, no DOM). Dian reads numbered options ("Satu, pemeriksaan phishing.");
 * the answer is read here, without AI: a number, an ordinal or a name. Numbers are hard to mishear.
 */
export interface ChoiceOption { id: string; title: string; spoken: string }

export const NUMBER_WORDS = ["satu", "dua", "tiga", "empat", "lima", "enam", "tujuh"] as const;
const ORDINALS = ["pertama", "kedua", "ketiga", "keempat", "kelima", "keenam", "ketujuh"];
const CANCEL = new Set(["batal", "batalkan", "tidak", "nggak", "ngga", "enggak", "engga", "gak", "ga", "jangan"]);
const FILLER = new Set(["yang", "itu", "saja", "aja", "pilih", "pilihan", "nomor", "mau", "dong", "deh", "saya"]);

const plainWords = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
const capital = (word: string) => word[0]!.toUpperCase() + word.slice(1);

/** The numbers said (1-based): digits, number words, ordinals ("kedua", "ke dua", "kesatu"). */
function numbersIn(words: string[]): Set<number> {
  const found = new Set<number>();
  for (const word of words) {
    if (/^[1-7]$/.test(word)) found.add(Number(word));
    const n = (NUMBER_WORDS as readonly string[]).indexOf(word); // also "ke dua": the "ke" is just dropped
    if (n >= 0) found.add(n + 1);
    const ordinal = ORDINALS.indexOf(word);
    if (ordinal >= 0) found.add(ordinal + 1);
    if (word === "kesatu") found.add(1);
  }
  return found;
}

/** Which option the user picked (0-based), "cancel", or null when the answer is not clear. */
export function pickChoice(utterance: string, options: ChoiceOption[]): number | "cancel" | null {
  const words = plainWords(utterance);
  if (!words.length) return null;
  const numbers = numbersIn(words);
  if (numbers.size > 1) return null;
  if (numbers.size === 1) { const n = [...numbers][0]!; return n <= options.length ? n - 1 : null; }
  if (CANCEL.has(words[0]!)) return "cancel";
  const said = words.filter(w => w.length >= 4 && !FILLER.has(w));
  if (!said.length) return null;
  const matching = options.map((option, index) => ({ index, vocab: new Set(plainWords(`${option.title} ${option.spoken}`)) }))
    .filter(({ vocab }) => said.some(w => vocab.has(w)));
  return matching.length === 1 ? matching[0]!.index : null;
}

/** "Mau yang mana? Satu, X. Dua, Y. Sebutkan nomornya." */
export function choiceReply(options: ChoiceOption[], lead = "Mau yang mana?"): string {
  const listed = options.map((option, i) => `${capital(NUMBER_WORDS[i]!)}, ${option.spoken}.`).join(" ");
  return `${lead} ${listed} Sebutkan nomornya.`;
}

export type ChoiceStep = { kind: "pick"; index: number } | { kind: "cancel" } | { kind: "again"; reply: string } | { kind: "drop" };

/** The answer to pending choices: a pick, a cancel, one more ask after the first miss, then let the user move on. */
export function choiceStep(utterance: string, options: ChoiceOption[], misses: number): ChoiceStep {
  const pick = pickChoice(utterance, options);
  if (pick === "cancel") return { kind: "cancel" };
  if (pick !== null) return { kind: "pick", index: pick };
  if (misses === 0) return { kind: "again", reply: `Maaf, sebutkan nomornya saja, satu sampai ${NUMBER_WORDS[options.length - 1]}.` };
  return { kind: "drop" };
}
