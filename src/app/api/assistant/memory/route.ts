import { getCurrentAnalystSession } from "@/lib/auth/session";
import { isSameOrigin } from "@/lib/http/same-origin";
import { assistantMemory } from "@/lib/assistant/memory";

export const runtime = "nodejs";
const noStore = { "Cache-Control": "no-store" };

async function authorize(request: Request): Promise<{ error: Response } | { userId: string }> {
  const check = await getCurrentAnalystSession();
  if (check.status !== "authenticated") return { error: Response.json({ error: "Login diperlukan." }, { status: check.status === "inactive" ? 403 : 401, headers: noStore }) };
  if (!isSameOrigin(request)) return { error: Response.json({ error: "Origin tidak sesuai." }, { status: 403, headers: noStore }) };
  return { userId: check.session.userId };
}

/** What the assistant remembers about the signed-in analyst. */
export async function GET(request: Request) {
  const auth = await authorize(request);
  if ("error" in auth) return auth.error;
  try { return Response.json({ facts: await assistantMemory().list(auth.userId) }, { headers: noStore }); }
  catch { return Response.json({ error: "Memori asisten tidak dapat dibaca." }, { status: 500, headers: noStore }); }
}

/** Clear all long-term memory for the signed-in analyst. */
export async function DELETE(request: Request) {
  const auth = await authorize(request);
  if ("error" in auth) return auth.error;
  try { return Response.json({ removed: await assistantMemory().forget(auth.userId, "semua") }, { headers: noStore }); }
  catch { return Response.json({ error: "Memori asisten tidak dapat dihapus." }, { status: 500, headers: noStore }); }
}
