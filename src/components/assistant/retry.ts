/**
 * Calls `attempt` now, then every `everyMs` until it returns true or `waitMs` has passed. Used to wait for a form that
 * a page draws after it opens: on a slow load (measured: a first compile, 2026-12-05) it can come seconds later.
 */
export function retryUntil(
  attempt: () => boolean,
  { everyMs = 300, waitMs = 6000 }: { everyMs?: number; waitMs?: number } = {},
  schedule: (fn: () => void, ms: number) => void = (fn, ms) => { window.setTimeout(fn, ms); },
): void {
  const step = (waited: number) => {
    if (attempt() || waited + everyMs > waitMs) return;
    schedule(() => step(waited + everyMs), everyMs);
  };
  step(0);
}
