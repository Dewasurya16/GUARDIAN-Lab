import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { SharedRateLimiter, parseRateLimitRows, type RateLimitStore } from "@/lib/auth/shared-rate-limiter";

const sha = (value: string) => createHash("sha256").update(value).digest("hex");

describe("SharedRateLimiter", () => {
  it("counts in the shared store under a hashed key, never the raw address", async () => {
    const store: RateLimitStore = { hit: vi.fn(async () => ({ hits: 3 })) };
    const limiter = new SharedRateLimiter("email_send_address", 5, 3_600_000, () => store);

    expect(await limiter.check("sari@instansi.go.id")).toMatchObject({ allowed: true, remaining: 2, limit: 5 });
    expect(store.hit).toHaveBeenCalledWith(`email_send_address:${sha("sari@instansi.go.id")}`, 3_600);
    expect(JSON.stringify(vi.mocked(store.hit).mock.calls)).not.toContain("sari@");
  });

  it("refuses past the limit and says when the window ends", async () => {
    const store: RateLimitStore = { hit: async () => ({ hits: 6, retryAfterSeconds: 42 }) };
    const limiter = new SharedRateLimiter("x", 5, 60_000, () => store);
    expect(await limiter.check("k")).toEqual({ allowed: false, remaining: 0, limit: 5, retryAfterSeconds: 42 });
  });

  it("falls back to a per-process limit when the store fails, so a database hiccup never opens the gate", async () => {
    const store: RateLimitStore = { hit: async () => { throw new Error("db down"); } };
    const limiter = new SharedRateLimiter("x", 2, 60_000, () => store);
    expect((await limiter.check("k")).allowed).toBe(true);
    expect((await limiter.check("k")).allowed).toBe(true);
    expect((await limiter.check("k")).allowed).toBe(false);
  });

  it("uses the per-process limit when no store is configured, and reset clears it", async () => {
    const limiter = new SharedRateLimiter("x", 1, 60_000, () => null);
    expect((await limiter.check("k")).allowed).toBe(true);
    expect((await limiter.check("k")).allowed).toBe(false);
    limiter.reset();
    expect((await limiter.check("k")).allowed).toBe(true);
  });
});

describe("parseRateLimitRows", () => {
  it("reads the function's single row and rejects anything else", () => {
    expect(parseRateLimitRows([{ hit_count: 4, retry_after_seconds: 30 }])).toEqual({ hits: 4, retryAfterSeconds: 30 });
    expect(() => parseRateLimitRows([])).toThrow();
    expect(() => parseRateLimitRows([{ hit_count: "4" }])).toThrow();
  });
});
