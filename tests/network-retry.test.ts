import { describe, expect, it, vi } from "vitest";
import { fetchWithRetry, isNetworkError } from "@/lib/http/network-retry";

/** What Node's fetch (undici) throws when the connection is reset before a response arrives. */
const reset = () => Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }) });
/** Happy-eyeballs connect failure: every address refused, reported as an AggregateError cause. */
const refusedAll = () => Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new AggregateError([Object.assign(new Error("a"), { code: "ECONNREFUSED" })]), { errors: [{ code: "ECONNREFUSED" }] }) });

describe("network retry for idempotent requests", () => {
  it("retries a request whose connection was reset and returns the later response", async () => {
    const ok = new Response("{}");
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValueOnce(reset()).mockRejectedValueOnce(reset()).mockResolvedValueOnce(ok);
    await expect(fetchWithRetry(fetchImpl, "https://api.example/x", undefined, { attempts: 3, baseDelayMs: 1 })).resolves.toBe(ok);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("gives up after the attempt limit with the original error", async () => {
    const error = reset();
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(error);
    await expect(fetchWithRetry(fetchImpl, "https://api.example/x", undefined, { attempts: 2, baseDelayMs: 1 })).rejects.toBe(error);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("never retries an HTTP response, a non-network error or an aborted request", async () => {
    const unavailable = new Response("", { status: 503 });
    const http = vi.fn<typeof fetch>().mockResolvedValue(unavailable);
    await expect(fetchWithRetry(http, "https://api.example/x", undefined, { attempts: 3, baseDelayMs: 1 })).resolves.toBe(unavailable);
    expect(http).toHaveBeenCalledOnce();

    const bug = vi.fn<typeof fetch>().mockRejectedValue(new Error("not a network failure"));
    await expect(fetchWithRetry(bug, "https://api.example/x", undefined, { attempts: 3, baseDelayMs: 1 })).rejects.toThrow("not a network failure");
    expect(bug).toHaveBeenCalledOnce();

    const controller = new AbortController();
    const aborted = vi.fn<typeof fetch>(async () => { controller.abort(); throw reset(); });
    await expect(fetchWithRetry(aborted, "https://api.example/x", { signal: controller.signal }, { attempts: 3, baseDelayMs: 1 })).rejects.toBeDefined();
    expect(aborted).toHaveBeenCalledOnce();
  });

  it("recognizes connection failures, including every address refused", () => {
    expect(isNetworkError(reset())).toBe(true);
    expect(isNetworkError(refusedAll())).toBe(true);
    expect(isNetworkError(new TypeError("fetch failed"))).toBe(false);
    expect(isNetworkError(Object.assign(new TypeError("fetch failed"), { cause: { code: "EACCES" } }))).toBe(false);
  });
});
