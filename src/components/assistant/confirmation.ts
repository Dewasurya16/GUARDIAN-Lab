/** Instant local reading of a spoken confirmation; anything unclear goes to the decision model (d1.3-ultra). */
export const YES = /^(ya|iya|yes|oke|ok|lanjut|lanjutkan|jalankan|tekan|benar|betul|silakan|boleh)\b/i;
export const NO = /^(tidak|nggak|ngga|enggak|engga|gak|ga|jangan|batal|batalkan|stop|cancel|bukan|nanti)\b/i;
/** "tidak apa-apa / gak apa-apa, jalankan" is a yes in disguise: let the decision model read it. */
const NOT_A_REFUSAL = /^(tidak|nggak|ngga|enggak|engga|gak|ga) apa/;
/** Doubt anywhere in the answer ("ya… eh nanti dulu") is never a yes. */
const DOUBT = /\b(nanti|jangan|batal|batalkan|tunggu|cancel)\b/i;

export function classifyConfirmation(utterance: string): "yes" | "no" | "ask-d1" {
  const text = utterance.toLowerCase().replace(/[.,!?…]+/g, " ").replace(/\s+/g, " ").trim();
  if (NO.test(text) && !NOT_A_REFUSAL.test(text)) return "no";
  if (DOUBT.test(text)) return "no";
  if (YES.test(text) && text.split(" ").length <= 3) return "yes";
  return "ask-d1";
}

/** While dictating, an utterance with one of these verbs may be a command; only then is the decision model asked. */
export const DICTATION_COMMAND_HINT = /\b(buka|jalankan|periksa|cek|cari|tampilkan|tolong|pindah|tutup|kembali|gulir|bacakan|analisis)\b/i;
