import { getCurrentAnalystSession } from "@/lib/auth/session";
import { isSameOrigin } from "@/lib/http/same-origin";

export const noStore = { "Cache-Control": "no-store" };

// Per-process limiter shared by the voice routes, keyed by route bucket and analyst.
const limits = new Map<string, { count: number; resetAt: number }>();

/** Signed-in analyst, same origin, and at most `perMinute` calls per analyst for this route. */
export async function guardAssistant(request: Request, bucket: string, perMinute: number): Promise<{ ok: true; userId: string } | { ok: false; response: Response }> {
  const deny = (status: number, error: string) => ({ ok: false as const, response: Response.json({ error }, { status, headers: noStore }) });
  const check = await getCurrentAnalystSession();
  if (check.status !== "authenticated") return deny(check.status === "inactive" ? 403 : 401, "Login diperlukan untuk memakai AI Assistant.");
  if (!isSameOrigin(request)) return deny(403, "Origin tidak sesuai.");
  const now = Date.now(), key = `${bucket}:${check.session.userId}`;
  const previous = limits.get(key);
  const entry = previous && previous.resetAt > now ? previous : { count: 0, resetAt: now + 60_000 };
  if (entry.count >= perMinute) return deny(429, `Batas ${perMinute} permintaan per menit tercapai. Tunggu sebentar.`);
  entry.count++; limits.set(key, entry);
  if (limits.size > 2000) for (const [id, e] of limits) if (e.resetAt <= now) limits.delete(id);
  return { ok: true, userId: check.session.userId };
}
