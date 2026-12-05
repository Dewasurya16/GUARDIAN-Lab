import { z } from "zod";
import { assistantModels, assistantVoiceEnabled, createAiveneSpeech } from "@/lib/ai/aivene";
import { guardAssistant, noStore } from "@/lib/assistant/route-guard";
import { isSharedPhrase, readSavedVoice, saveVoice } from "@/lib/assistant/voice-cache";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";

const Body = z.object({ text: z.string().trim().min(1).max(500) });

/**
 * Short sentences repeat a lot ("Saya buka Log Audit.", "Katakan ya atau batal."): keep their audio, and share one
 * TTS call between identical requests in flight. Keyed per analyst so response timing cannot reveal what Nara
 * said to someone else. Failures are not kept.
 */
const CACHE_MAX = 40, CACHE_TEXT_MAX = 160;
const spoken = new Map<string, Promise<ArrayBuffer>>();
function speak(key: string, text: string, model: string, voice: string): Promise<ArrayBuffer> {
  const cached = spoken.get(key);
  if (cached) { spoken.delete(key); spoken.set(key, cached); return cached; } // most recently used last
  const audio = createAiveneSpeech(text, { model, voice, signal: AbortSignal.timeout(15_000) });
  if (text.length > CACHE_TEXT_MAX) return audio;
  spoken.set(key, audio);
  audio.catch(() => { if (spoken.get(key) === audio) spoken.delete(key); });
  while (spoken.size > CACHE_MAX) spoken.delete(spoken.keys().next().value!);
  return audio;
}

/** Nara's fixed phrases (voice-cache.ts): one audio for every analyst, read from disk or made once and saved. */
const shared = new Map<string, Promise<ArrayBuffer>>(); // bounded by the number of fixed phrases
function speakShared(key: string, text: string, model: string, voice: string): Promise<ArrayBuffer> {
  const cached = shared.get(key);
  if (cached) return cached;
  const audio = (async () => {
    const saved = await readSavedVoice(key);
    if (saved) return saved;
    const made = await createAiveneSpeech(text, { model, voice, signal: AbortSignal.timeout(15_000) });
    await saveVoice(key, made);
    return made;
  })();
  shared.set(key, audio);
  audio.catch(() => { if (shared.get(key) === audio) shared.delete(key); });
  return audio;
}

/** Nara's voice: the reply text spoken by the TTS model (gemini-3.8-flash-lite-tts), as WAV. */
export async function POST(request: Request) {
  const guard = await guardAssistant(request, "speech", 40);
  if (!guard.ok) return guard.response;
  if (!assistantVoiceEnabled()) return Response.json({ error: "Suara server tidak aktif." }, { status: 503, headers: noStore });
  let body: unknown;
  try { body = await request.json(); } catch { body = null; }
  const parsed = Body.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Teks kosong atau terlalu panjang (maks. 500 karakter)." }, { status: 422, headers: noStore });
  const { tts, voice } = assistantModels();
  try {
    const text = parsed.data.text;
    const audio = await (isSharedPhrase(text)
      ? speakShared(JSON.stringify(["shared", tts, voice, text]), text, tts, voice)
      : speak(JSON.stringify([guard.userId, tts, voice, text]), text, tts, voice));
    // A copy, so a cached buffer is never handed to (and detached by) a response stream.
    return new Response(audio.slice(0), { headers: { ...noStore, "Content-Type": "audio/wav" } });
  } catch (error) {
    logger.warn({ model: tts, error: error instanceof Error ? error.name : "unknown" }, "Assistant speech failed");
    return Response.json({ error: "Layanan suara tidak tersedia." }, { status: 502, headers: noStore });
  }
}
