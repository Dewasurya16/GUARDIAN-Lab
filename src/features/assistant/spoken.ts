/**
 * Pure helpers (browser + server) for turning speech-to-text output into input values.
 * Speech recognisers write "contoh titik com", "nama et gmail titik com", "garis bawah".
 */
export function spokenToSymbols(text: string): string {
  return text
    .replace(/\s+(?:titik\s+dua)\s+/gi, ":")
    .replace(/\s+(?:titik|dot)\s+/gi, ".")
    .replace(/\s+(?:garis\s+bawah|underscore)\s+/gi, "_")
    .replace(/\s+(?:tanda\s+hubung|strip)\s+/gi, "-")
    .replace(/\s+(?:garis\s+miring|slash)\s+/gi, "/")
    .replace(/\s+(?:at|et|add)\s+(?=[a-z0-9-]+\.[a-z]{2,})/gi, "@");
}

const NUMBER_WORDS: Record<string, string> = { nol: "0", kosong: "0", satu: "1", dua: "2", tiga: "3", empat: "4", lima: "5", enam: "6", tujuh: "7", delapan: "8", sembilan: "9", plus: "+", tambah: "+" };

/**
 * Format one dictated utterance for a given input type. Identifier-like fields (email, URL, tel,
 * username-ish) lose spaces; free text keeps them and gets a capital letter.
 */
export function formatDictation(type: string, label: string, raw: string): string {
  const said = raw.trim();
  if (!said) return "";
  const t = type.toLowerCase(), l = label.toLowerCase();
  if (t === "tel" || /telepon|nomor|phone|hp\b|whatsapp/.test(l)) {
    return said.toLowerCase().split(/\s+/).map(w => NUMBER_WORDS[w] ?? w).join("").replace(/[^\d+]/g, "");
  }
  const symbols = spokenToSymbols(` ${said} `).trim();
  if (t === "email" || t === "url" || /e-?mail|url|domain|host|ip\b|username|pengguna|hash|sha|tautan|link|target/.test(l)) {
    return symbols.replace(/\s+/g, "").replace(/[.,]$/, "").toLowerCase();
  }
  if (t === "number") return symbols.replace(/[^\d.,-]/g, "");
  return symbols.charAt(0).toUpperCase() + symbols.slice(1);
}

/** Voice editing commands understood while dictating into a field. */
export type DictationCommand = "clear" | "undo_word" | "newline" | "next" | "previous" | "done" | null;
export function dictationCommand(utterance: string): DictationCommand {
  const u = utterance.trim().toLowerCase().replace(/[.!?]+$/, "");
  if (/^(hapus semua|kosongkan|bersihkan)( kolom( ini)?)?$/.test(u)) return "clear";
  if (/^(hapus|hapus kata terakhir|undo|batalkan kata)$/.test(u)) return "undo_word";
  if (/^(baris baru|enter|paragraf baru)$/.test(u)) return "newline";
  if (/^(kolom|isian) (berikutnya|selanjutnya)$|^(berikutnya|selanjutnya|next)$/.test(u)) return "next";
  if (/^(kolom|isian) sebelumnya$|^sebelumnya$/.test(u)) return "previous";
  if (/^(selesai|sudah|cukup|oke|ok)( dikte| mengisi| isi)?$|^(keluar|berhenti) (dari )?dikte$/.test(u)) return "done";
  return null;
}

/** An utterance that should go to the assistant instead of into the field. */
// "nara" stays as an alias: the assistant was called Nara before, and old habits should keep working.
export const COMMAND_PREFIX = /^(dian|nara|asisten|perintah)[,\s]+/i;
