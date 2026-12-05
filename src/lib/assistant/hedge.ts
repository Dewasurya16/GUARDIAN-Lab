/**
 * Run `task`; if it has not answered after `delayMs`, run it once more and take whichever answers first (the other is
 * aborted). A try that fails starts the second one at once. Rejects only when both tries fail.
 *
 * For calls that are usually quick but now and then hang at the provider: Aivene transcription answers in 0.6–1.9 s,
 * yet 2 of 15 calls in a voice test on 2026-12-05 took 8.5 and 11.2 s with nothing else running.
 */
export function hedged<T>(task: (signal: AbortSignal) => Promise<T>, delayMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const tries: AbortController[] = [];
    let failures = 0, settled = false;
    const finish = () => { settled = true; clearTimeout(timer); };
    const launch = () => {
      const controller = new AbortController();
      tries.push(controller);
      task(controller.signal).then(value => {
        if (settled) return;
        finish();
        for (const other of tries) if (other !== controller) other.abort();
        resolve(value);
      }, (error: unknown) => {
        if (settled) return;
        if (++failures === 2) { finish(); reject(error); }
        else if (tries.length === 1) { clearTimeout(timer); launch(); } // failed fast: try again now
      });
    };
    const timer = setTimeout(() => { if (!settled && tries.length === 1) launch(); }, delayMs);
    launch();
  });
}
