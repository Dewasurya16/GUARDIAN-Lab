import { z } from "zod";
import { aiveneDecide, decideConfirmation, decideDictation } from "@/lib/assistant/decisions";
import { guardAssistant, noStore } from "@/lib/assistant/route-guard";

export const runtime = "nodejs";

const Body = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("confirm"), utterance: z.string().trim().min(1).max(300), action: z.string().trim().min(1).max(120) }),
  z.object({ kind: z.literal("dictation"), utterance: z.string().trim().min(1).max(300), field: z.string().trim().min(1).max(120) }),
]);

/** Nara's decisions (d1.3-ultra) for utterances the client's regexes could not decide. `null`: undecided. */
export async function POST(request: Request) {
  const guard = await guardAssistant(request, "decide", 30);
  if (!guard.ok) return guard.response;
  let body: unknown;
  try { body = await request.json(); } catch { body = null; }
  const parsed = Body.safeParse(body);
  if (!parsed.success) return Response.json({ error: "Data tidak valid." }, { status: 422, headers: noStore });
  if (!process.env.AI_AIVENE?.trim()) return Response.json({ decision: null }, { headers: noStore });
  const input = parsed.data, decide = aiveneDecide();
  const decision = input.kind === "confirm"
    ? await decideConfirmation(decide, { utterance: input.utterance, action: input.action })
    : await decideDictation(decide, { utterance: input.utterance, field: input.field });
  return Response.json({ decision }, { headers: noStore });
}
