import { describe, expect, it } from "vitest";
import { retryUntil } from "@/components/assistant/retry";

/** A clock that runs scheduled calls in order, so no real time passes. */
function fakeClock() {
  let now = 0;
  const queue: { at: number; fn: () => void }[] = [];
  const schedule = (fn: () => void, ms: number) => { queue.push({ at: now + ms, fn }); };
  const run = () => { while (queue.length) { queue.sort((a, b) => a.at - b.at); const next = queue.shift()!; now = next.at; next.fn(); } return now; };
  return { schedule, run };
}

describe("retryUntil", () => {
  it("keeps looking for a field that a slow page draws after 2.5 s", () => {
    const clock = fakeClock();
    let calls = 0;
    retryUntil(() => ++calls * 300 > 2500, { everyMs: 300, waitMs: 6000 }, clock.schedule);
    clock.run();
    expect(calls).toBe(9);
  });
  it("gives up after the wait", () => {
    const clock = fakeClock();
    let calls = 0;
    retryUntil(() => { calls++; return false; }, { everyMs: 300, waitMs: 6000 }, clock.schedule);
    expect(clock.run()).toBe(6000);
    expect(calls).toBe(21);
  });
  it("stops at once when found", () => {
    const clock = fakeClock();
    let calls = 0;
    retryUntil(() => { calls++; return true; }, { everyMs: 300, waitMs: 6000 }, clock.schedule);
    clock.run();
    expect(calls).toBe(1);
  });
});
