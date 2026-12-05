import { assistantModels, assistantVoiceEnabled, createAiveneTranscription } from "@/lib/ai/aivene";
import { hedged } from "@/lib/assistant/hedge";
import { guardAssistant, noStore } from "@/lib/assistant/route-guard";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";

/** 15 s of 16 kHz mono 16-bit PCM is ~480 KB; 600 KiB leaves room for the header and a slower clock. */
const MAX_RECORDING_BYTES = 600 * 1024;
/** When the recording is sent a second time (see hedge.ts). */
const STT_HEDGE_MS = 3000;

const isWav = (bytes: Uint8Array) => bytes.length > 44
  && String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" && String.fromCharCode(...bytes.subarray(8, 12)) === "WAVE";

/** Nara's hearing: one WAV recording transcribed by the STT model (gemini-3.5-transcribe), in Indonesian. */
export async function POST(request: Request) {
  const guard = await guardAssistant(request, "transcribe", 30);
  if (!guard.ok) return guard.response;
  if (!assistantVoiceEnabled()) return Response.json({ error: "Transkripsi server tidak aktif." }, { status: 503, headers: noStore });
  const tooLarge = () => Response.json({ error: "Rekaman terlalu panjang (maks. 15 detik)." }, { status: 413, headers: noStore });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_RECORDING_BYTES) return tooLarge();
  let bytes: Uint8Array;
  try { bytes = new Uint8Array(await request.arrayBuffer()); } catch { return Response.json({ error: "Rekaman tidak valid." }, { status: 422, headers: noStore }); }
  if (bytes.length > MAX_RECORDING_BYTES) return tooLarge();
  if (!isWav(bytes)) return Response.json({ error: "Rekaman harus berformat WAV." }, { status: 415, headers: noStore });
  const { stt } = assistantModels();
  try {
    // Usually 0.6–1.9 s; a call that hangs at the provider is sent again after STT_HEDGE_MS, the first answer wins.
    const text = await hedged(signal => createAiveneTranscription(bytes, { model: stt, language: "id",
      signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]) }), Number(process.env.ASSISTANT_STT_HEDGE_MS) || STT_HEDGE_MS);
    return Response.json({ text: text.slice(0, 800) }, { headers: noStore });
  } catch (error) {
    logger.warn({ model: stt, error: error instanceof Error ? error.name : "unknown" }, "Assistant transcription failed");
    return Response.json({ error: "Layanan transkripsi tidak tersedia." }, { status: 502, headers: noStore });
  }
}
