import { assistantVoiceEnabled } from "@/lib/ai/aivene";
import { guardAssistant, noStore } from "@/lib/assistant/route-guard";

export const runtime = "nodejs";

/** Whether the client should use server speech and transcription, or the browser's own engines. */
export async function GET(request: Request) {
  const guard = await guardAssistant(request, "voice", 30);
  if (!guard.ok) return guard.response;
  return Response.json({ server: assistantVoiceEnabled() }, { headers: noStore });
}
