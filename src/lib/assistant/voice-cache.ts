import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { ASSISTANT_FEATURES, ASSISTANT_PAGES, spokenName } from "@/features/assistant/catalog";
import { NUMBER_WORDS } from "@/features/assistant/choices";
import { ASSISTANT_PERSONA } from "@/features/assistant/persona";
import { GREETING_OPENINGS, THINKING_FILLERS } from "@/features/assistant/dian-speech";
import { MENU_REPLY, NOT_UNDERSTOOD, pickedArrival } from "@/features/assistant/phrases";
import { splitSentences } from "@/features/assistant/sentences";

/**
 * Dian's fixed phrases: the greeting, page announcements ("Halaman Log Audit terbuka."), confirmation prompts. Nothing in
 * them is personal, so their audio is shared by all analysts and kept on disk: after the first time they play at once,
 * also after a restart. Cut into the same parts the browser asks for (splitSentences), so the parts match exactly.
 */
const targets = [...ASSISTANT_PAGES, ...ASSISTANT_FEATURES];
/** Screen titles and the Indonesian names Dian says for them. */
const titles = [...new Set(targets.flatMap(t => [t.title, spokenName(t)]))];
const FIXED_TEXTS = [
  ASSISTANT_PERSONA.fallbackGreeting,
  ...GREETING_OPENINGS.map(opening => ASSISTANT_PERSONA.fallbackGreeting.replace(/^Halo,/, `${opening},`)),
  ...titles.flatMap(t => [`Halaman ${t} terbuka.`, `Halaman ${t} terbuka dan kolom sudah terisi. Ucapkan jalankan untuk memulai.`,
    `Saya buka ${t}.`, `${t} sudah terbuka.`, `Anda sekarang di halaman ${t}.`]),
  "Katakan ya untuk menjalankan, atau batal.", "Saya kabari saat selesai.", "Baik, dibatalkan.", "Baik.", "Baik, sudah saya ingat.",
  "Baik, sampai jumpa. Panggil saya lagi kapan saja.", "Sampai jumpa.", "Asisten suara dimatikan.",
  "Dikte selesai.", "Kolom dikosongkan.", "Baris baru.", "Kata terakhir dihapus.", "Perintah tidak berlaku untuk kolom ini.", "Tidak ada kolom lain.",
  "Tombol belum dapat ditekan. Periksa apakah semua kolom wajib sudah terisi.", "Tombol itu tidak dapat ditekan sekarang.", "Tombol itu tidak lagi tersedia.",
  "Proses selesai. Ucapkan bacakan hasil untuk ringkasannya.", "Proses masih berjalan lebih dari lima menit. Periksa halaman untuk status terbaru.",
  "Kembali ke halaman sebelumnya.", "Hasil lengkap terbuka.", "Silakan ucapkan apa yang ingin dilakukan.", "Maaf, saya belum mengerti.",
  "Asisten tidak dapat dihubungi. Coba lagi.",
  ...THINKING_FILLERS,
  // Spoken choices: the menu, the arrival after a pick, and the second ask.
  MENU_REPLY, NOT_UNDERSTOOD, ...targets.map(t => pickedArrival(t).say),
  ...NUMBER_WORDS.slice(1).map(n => `Maaf, sebutkan nomornya saja, satu sampai ${n}.`),
];
const SHARED = new Set(FIXED_TEXTS.flatMap(splitSentences));

/** Whether this part of a spoken text is one of Dian's fixed phrases. */
export const isSharedPhrase = (part: string): boolean => SHARED.has(part);

const voiceDir = () => process.env.ASSISTANT_VOICE_CACHE_DIR?.trim() || path.join(process.cwd(), ".data", "assistant", "voice");
const fileFor = (key: string) => path.join(voiceDir(), `${createHash("sha256").update(key).digest("hex").slice(0, 32)}.wav`);
const isWav = (bytes: Uint8Array) => bytes.length > 44 && String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF";

/** Audio saved earlier under this key, or null. */
export async function readSavedVoice(key: string): Promise<ArrayBuffer | null> {
  try {
    const bytes = await readFile(fileFor(key));
    return isWav(bytes) ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer : null;
  } catch { return null; }
}

/** Keep audio for next time. Best effort: when the disk is read-only or full, the audio is just made again later. */
export async function saveVoice(key: string, audio: ArrayBuffer): Promise<void> {
  try {
    await mkdir(voiceDir(), { recursive: true, mode: 0o700 });
    const file = fileFor(key), temp = `${file}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temp, new Uint8Array(audio));
    await rename(temp, file); // whole files only: a reader never sees half a write
  } catch { /* not kept */ }
}
