import { describe, expect, it, vi } from "vitest";
import { hedged } from "@/lib/assistant/hedge";

const after = <T>(ms: number, value: T, signal: AbortSignal) => new Promise<T>((resolve, reject) => {
  const timer = setTimeout(() => resolve(value), ms);
  signal.addEventListener("abort", () => { clearTimeout(timer); reject(new Error("aborted")); }, { once: true });
});

describe("hedged", () => {
  it("asks once when the answer comes before the delay", async () => {
    const task = vi.fn((signal: AbortSignal) => after(5, "quick", signal));
    expect(await hedged(task, 50)).toBe("quick");
    await new Promise(r => setTimeout(r, 80));
    expect(task).toHaveBeenCalledTimes(1);
  });
  it("asks a second time after the delay, takes whichever answers first, and stops the other", async () => {
    const signals: AbortSignal[] = [];
    const task = vi.fn((signal: AbortSignal) => { signals.push(signal); return after(signals.length === 1 ? 1000 : 5, signals.length === 1 ? "stuck" : "backup", signal); });
    const started = Date.now();
    expect(await hedged(task, 20)).toBe("backup");
    expect(Date.now() - started).toBeLessThan(500);
    expect(task).toHaveBeenCalledTimes(2);
    expect(signals[0]!.aborted).toBe(true);
  });
  it("asks again at once when the first try fails, and fails only when both do", async () => {
    const flaky = vi.fn<(signal: AbortSignal) => Promise<string>>().mockRejectedValueOnce(new Error("503")).mockResolvedValueOnce("second");
    const started = Date.now();
    expect(await hedged(flaky, 1000)).toBe("second");
    expect(Date.now() - started).toBeLessThan(500);
    const broken = vi.fn(async () => { throw new Error("down"); });
    await expect(hedged(broken, 10)).rejects.toThrow("down");
    expect(broken).toHaveBeenCalledTimes(2);
  });
});
