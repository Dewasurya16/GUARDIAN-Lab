/**
 * Retries for requests that failed before any response arrived. Some networks reset a large share of new
 * HTTPS connections (measured on 2026-12-06 in development: about half of new TLS connections to Supabase and
 * Cloudflare-hosted APIs were reset during the handshake, while an established connection kept working).
 * A single failed attempt then reads as "not logged in" or "source unavailable".
 *
 * Only use this for idempotent requests (reads, lookups): a reset can arrive after the server already acted.
 */

/** Connection failures worth another attempt. undici reports them as TypeError("fetch failed") with a coded cause. */
const RETRYABLE = new Set(["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE", "EAI_AGAIN", "UND_ERR_SOCKET", "UND_ERR_CONNECT_TIMEOUT"]);

export function isNetworkError(error: unknown): boolean {
  if (!(error instanceof TypeError)) return false;
  const cause = (error as { cause?: { code?: unknown; errors?: { code?: unknown }[] } }).cause;
  if (RETRYABLE.has(String(cause?.code))) return true;
  // Happy eyeballs: every address failed, reported as an AggregateError with one error per address.
  return Array.isArray(cause?.errors) && cause.errors.length > 0 && cause.errors.every(item => RETRYABLE.has(String(item?.code)));
}

export const pause = (ms: number, signal?: AbortSignal | null) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) return reject(signal.reason);
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener("abort", () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
});

export interface RetryOptions { attempts?: number; baseDelayMs?: number }

/** fetch that repeats a request whose connection failed (reset, refused, timed out); responses are never retried. */
export async function fetchWithRetry(fetchImpl: typeof fetch, input: Parameters<typeof fetch>[0], init?: RequestInit, options: RetryOptions = {}): Promise<Response> {
  const attempts = options.attempts ?? 3, baseDelayMs = options.baseDelayMs ?? 250;
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetchImpl(input, init);
    } catch (error) {
      if (attempt >= attempts || !isNetworkError(error) || init?.signal?.aborted) throw error;
      await pause(baseDelayMs * attempt, init?.signal);
    }
  }
}
