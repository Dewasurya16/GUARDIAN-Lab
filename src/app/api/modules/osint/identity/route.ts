import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { recordCompletedScanJob } from "@/features/soc-workspace/scan-history";
import { parseJustification } from "@/features/identity-osint/justification";
import { IdentityRequestSchema } from "@/lib/tools/identity-osint";
import { runIdentityAnalysis } from "@/lib/tools/identity-analysis";

export const runtime = "nodejs";
export const maxDuration = 300;
// Leave time for provider cleanup, audit and a partial response before the platform cuts off the request.
const LOOKUP_BUDGET_MS = (maxDuration - 15) * 1000;
// Per-process resource guard; deployments with multiple instances
// should replace this with a shared limiter. Entries expire and are bounded.
const attempts = new Map<string, { count: number; until: number }>();
const active = new Set<string>();

export async function POST(request: Request) {
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(LOOKUP_BUDGET_MS)]);
  let activeUser: string | undefined;
  const requestId = `req_${crypto.randomUUID()}`;
  const replyError = (status: number, code: string, message: string) =>
    NextResponse.json({ error: { code, message, requestId } }, { status, headers: { "Cache-Control": "no-store" } });
  try {
    const session = await getCurrentAnalystSession();
    if (session.status === "unauthenticated") return session.reason === "unavailable"
      ? replyError(503, "SESSION_CHECK_UNAVAILABLE", "Server belum dapat memeriksa sesi login karena koneksi ke layanan login (Supabase) terputus. Coba lagi; Anda tidak perlu login ulang.")
      : replyError(401, "UNAUTHENTICATED", "Silakan login kembali.");
    if (session.status === "inactive") return replyError(403, "ACCOUNT_INACTIVE", session.message);
    let body: unknown;
    try { body = await request.json(); } catch { return replyError(422, "VALIDATION_ERROR", "Payload JSON tidak valid."); }
    const parsed = IdentityRequestSchema.safeParse(body);
    if (!parsed.success) return replyError(422, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Input tidak valid.");
    // Case reference and purpose are required for every search (UU PDP purpose limitation), checked before any lookup.
    const basis = parseJustification(body && typeof body === "object" ? (body as { justification?: unknown }).justification : undefined);
    if (!basis.ok) return replyError(422, "JUSTIFICATION_REQUIRED", basis.message);
    const now = Date.now();
    for (const [id, value] of attempts) if (value.until <= now) attempts.delete(id);
    const key = session.session.userId;
    if (active.has(key)) return replyError(429, "SCAN_IN_PROGRESS", "Pencarian Anda masih berjalan. Tunggu hasil sebelum memulai scan lain.");
    const entry = attempts.get(key) ?? { count: 0, until: now + 60_000 };
    if (entry.count >= 5 || (!attempts.has(key) && attempts.size >= 1000)) {
      return replyError(429, "RATE_LIMITED", "Batas 5 pencarian per menit tercapai. Tunggu satu menit.");
    }
    entry.count++;
    attempts.set(key, entry);
    active.add(key);
    activeUser = key;
    const data = { ...await runIdentityAnalysis(parsed.data, { signal, budgetMs: LOOKUP_BUDGET_MS }), justification: basis.value };
    await recordCompletedScanJob({
      module: "osint_phishing",
      queueName: "guardians-identity",
      jobId: requestId,
      requestedBy: session.session.userId,
      payload: { scanType: "identity_osint", kind: data.kind, target: data.target, justification: basis.value },
      result: { module: "osint_phishing", identityReport: data },
      autoFile: false,
    });
    // Retain an activity record, never the queried name, email, phone or returned contacts.
    await getSocWorkspaceRepository().appendAuditLog({
      actorId: session.session.userId, actorType: "user", action: "identity_osint_lookup",
      resourceType: "identity_lookup", resourceId: requestId, dataClassification: "internal_sensitive",
      modelProvider: data.ai?.provider ?? null, modelName: data.ai?.model ?? null,
      metadata: { caseRef: basis.value.caseRef, purpose: basis.value.purpose, kind: data.kind, tools: data.tools?.selected ?? null, toolPreset: data.tools?.preset ?? null, combinedInputs: data.combined?.inputs.map(i => i.kind) ?? [], combinedCorroborated: data.combined?.corroborated.length ?? 0, nodeCount: data.nodes.length, pivot: data.pivot ?? null, instagramBot: data.trust ? { checked: data.trust.counts.instagramChecked, likely: data.trust.counts.instagramLikelyBots } : null, userScanner: data.userScanner ? { runs: data.userScanner.runs.map(r => ({ kind: r.kind, status: r.status, found: r.found, registered: r.registered, emails: r.emails, phones: r.phones })), skipped: data.userScanner.skipped } : null, trust: data.trust ? { verdict: data.trust.verdict, score: data.trust.score } : null, abuseHits: data.abuse?.hits.length ?? 0, aiStatus: data.ai?.status ?? "disabled", sources: data.sources.map(({ name, status }) => ({ name, status })) },
    });
    return NextResponse.json({ requestId, data }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return replyError(500, "IDENTITY_LOOKUP_FAILED", "Pencarian belum dapat diselesaikan. Periksa koneksi server dan ketersediaan Maigret/Sherlock.");
  } finally {
    if (activeUser) active.delete(activeUser);
  }
}
