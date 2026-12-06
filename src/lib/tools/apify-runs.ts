import { z } from "zod";
import type { IdentitySource } from "@/features/identity-osint/types";

/**
 * Apify Actor Runs API, shared by the Instagram bot detector, the Google Maps lookup and location profiling:
 * POST /v2/acts/{actor}/runs → GET /v2/actor-runs/{runId} until finished → GET /v2/datasets/{id}/items.
 * The token comes from the server env and is sent in the Authorization header, never in the URL.
 * A run still going when the deadline hits is aborted so it stops consuming credits.
 *
 * Unreliable networks: the start request returns at once (waitForFinish=0) and the run is polled with short
 * waits, because some networks reset connections that stay silent for long (measured: a start request held open
 * for a slow actor was reset every time). Reads are retried on a connection reset; the start request is retried
 * once, so a reset can at worst start one extra run, still bounded by maxItems and maxTotalChargeUsd.
 */
const API = "https://api.apify.com/v2";
const TERMINAL = new Set(["SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"]);
/** Seconds the API may hold one poll open; short enough to survive networks that drop silent connections. */
const POLL_WAIT_SECS = 10;
/** Connection failures worth another attempt (undici reports them as TypeError("fetch failed") with a cause code). */
const RETRYABLE = new Set(["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE", "EAI_AGAIN", "UND_ERR_SOCKET", "UND_ERR_CONNECT_TIMEOUT"]);
export const isNetworkError = (error: unknown) => error instanceof TypeError && RETRYABLE.has(String((error as { cause?: { code?: unknown } }).cause?.code));
export const pause = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal.aborted) return reject(signal.reason);
  const timer = setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
});
const ApifyId = z.string().regex(/^[A-Za-z0-9]{8,32}$/);
const RunEnvelope = z.object({ data: z.object({ id: ApifyId, status: z.string().max(20), defaultDatasetId: ApifyId }) }).transform(e => e.data);

export class ApifyHttpError extends Error { constructor(readonly status: number, readonly runId?: string) { super(`HTTP ${status}`); } }
export class ApifyRunError extends Error { constructor(readonly status: string, readonly runId: string) { super(status); } }

export interface ApifyRunOptions {
  /** Hard cap on dataset items (also bounds pay-per-result cost). */
  maxItems: number;
  maxChargeUsd: number;
  /** Actor-side timeout in seconds. */
  timeoutSecs?: number;
  /** Whole-flow deadline in ms. */
  deadlineMs?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export async function runApifyActor(token: string, actor: string, input: unknown, options: ApifyRunOptions): Promise<{ runId: string; items: unknown[] }> {
  const signal = AbortSignal.any([AbortSignal.timeout(options.deadlineMs ?? 120_000), ...(options.signal ? [options.signal] : [])]);
  let runId: string | undefined;
  const call = async <T extends z.ZodTypeAny>(path: string, schema: T, init: { method?: "GET" | "POST"; body?: string; own?: boolean } = {}): Promise<z.output<T>> => {
    // Reads are idempotent (3 attempts); a start request at most twice; the abort request once.
    const attempts = init.own ? 1 : init.method === "POST" ? 2 : 3;
    let response: Response;
    for (let attempt = 1; ; attempt++) {
      try {
        response = await (options.fetchImpl ?? fetch)(`${API}${path}`, {
          method: init.method ?? "GET", redirect: "error", cache: "no-store", body: init.body,
          headers: { ...(init.body ? { "Content-Type": "application/json" } : {}), Accept: "application/json", Authorization: `Bearer ${token}` },
          signal: init.own ? AbortSignal.timeout(10_000) : signal,
        });
        break;
      } catch (error) {
        if (attempt >= attempts || !isNetworkError(error) || signal.aborted) throw error;
        await pause(300 * attempt, signal);
      }
    }
    if (!response.ok) { await response.body?.cancel(); throw new ApifyHttpError(response.status, runId); }
    const text = await response.text();
    if (text.length > 2_000_000) throw new Error("too large");
    return schema.parse(JSON.parse(text));
  };
  try {
    const params = new URLSearchParams({ timeout: String(options.timeoutSecs ?? 90), waitForFinish: "0", maxTotalChargeUsd: String(options.maxChargeUsd), maxItems: String(options.maxItems) });
    let run = await call(`/acts/${actor}/runs?${params}`, RunEnvelope, { method: "POST", body: JSON.stringify(input) });
    runId = run.id;
    // Polls until the run ends; the deadline (signal) stops a run that never does. The cap only guards a server
    // that answers polls at once without waiting.
    const maxPolls = Math.max(3, Math.ceil((options.deadlineMs ?? 120_000) / 2_000));
    for (let i = 0; !TERMINAL.has(run.status) && i < maxPolls; i++) run = await call(`/actor-runs/${run.id}?waitForFinish=${POLL_WAIT_SECS}`, RunEnvelope);
    if (run.status !== "SUCCEEDED") throw new ApifyRunError(run.status, run.id);
    const items = await call(`/datasets/${run.defaultDatasetId}/items?clean=true&format=json&limit=${options.maxItems}`, z.array(z.unknown()).max(Math.max(50, options.maxItems)));
    return { runId: run.id, items };
  } catch (error) {
    if (runId && !(error instanceof ApifyRunError)) await call(`/actor-runs/${runId}/abort`, z.unknown(), { method: "POST", own: true }).catch(() => undefined);
    if (error instanceof ApifyHttpError || error instanceof ApifyRunError) throw error;
    throw Object.assign(new Error("unavailable"), { runId });
  }
}

/** Source entry for a failed run. Failures are never reported as "nothing found". */
export function apifyFailureSource(name: string, label: string, error: unknown): IdentitySource {
  const runId = (error as { runId?: string })?.runId;
  const run = runId ? ` (run ${runId})` : "";
  if (error instanceof ApifyHttpError) {
    const reason = [401, 403].includes(error.status) ? "token Apify di env tidak diterima" : [402, 429].includes(error.status) ? "kredit/kuota Apify habis atau batas request tercapai" : `HTTP ${error.status}`;
    return { name, status: [402, 429].includes(error.status) ? "limited" : "unavailable", message: `${label} gagal${run} (${reason}). Ini bukan hasil nihil.` };
  }
  if (error instanceof ApifyRunError) return { name, status: "unavailable", message: `Run Actor berakhir dengan status ${error.status}${run}. Ini bukan hasil nihil.` };
  return { name, status: "unavailable", message: `${label} belum tersedia${run} (waktu habis, koneksi, atau format respons Actor). Hasil lain tetap dipertahankan.` };
}
