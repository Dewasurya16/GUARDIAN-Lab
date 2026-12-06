import { describe, expect, it, vi } from "vitest";
import { ApifyHttpError, ApifyRunError, runApifyActor } from "@/lib/tools/apify-runs";

const RUN = { id: "RunNetwork0001", defaultDatasetId: "DataNetwork001" };
const envelope = (status: string) => new Response(JSON.stringify({ data: { ...RUN, status } }), { status: 201 });
/** What Node's fetch (undici) throws when a middlebox resets the TCP connection. */
const reset = () => Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }) });
const path = (call: unknown[]) => new URL(String(call[0]));
const options = (fetchImpl: typeof fetch) => ({ maxItems: 5, maxChargeUsd: 0.1, fetchImpl });

describe("Apify run transport on an unreliable network", () => {
  it("starts the run without holding the connection open, then polls with short waits", async () => {
    const statuses = ["RUNNING", "RUNNING", "SUCCEEDED"];
    const fetchImpl = vi.fn<typeof fetch>(async input => {
      const url = String(input);
      if (url.includes("/datasets/")) return new Response(JSON.stringify([{ ok: 1 }]));
      if (url.includes("/actor-runs/")) return envelope(statuses.shift()!);
      return envelope("READY");
    });
    const result = await runApifyActor("token", "user~actor", {}, options(fetchImpl));
    expect(result).toEqual({ runId: RUN.id, items: [{ ok: 1 }] });
    expect(path(fetchImpl.mock.calls[0]!).searchParams.get("waitForFinish")).toBe("0");
    const polls = fetchImpl.mock.calls.map(path).filter(u => u.pathname.startsWith("/v2/actor-runs/"));
    expect(polls).toHaveLength(3);
    for (const poll of polls) expect(Number(poll.searchParams.get("waitForFinish"))).toBeLessThanOrEqual(15);
  });

  it("keeps polling a slow run instead of failing it after three checks", async () => {
    const statuses = ["RUNNING", "RUNNING", "RUNNING", "RUNNING", "RUNNING", "SUCCEEDED"];
    const fetchImpl = vi.fn<typeof fetch>(async input => {
      const url = String(input);
      if (url.includes("/datasets/")) return new Response("[]");
      return envelope(url.includes("/actor-runs/") ? statuses.shift()! : "RUNNING");
    });
    await expect(runApifyActor("token", "user~actor", {}, options(fetchImpl))).resolves.toEqual({ runId: RUN.id, items: [] });
  });

  it("retries reads that fail with a connection reset", async () => {
    let failures = 2;
    const fetchImpl = vi.fn<typeof fetch>(async input => {
      if (!String(input).includes("/datasets/")) return envelope("SUCCEEDED");
      if (failures-- > 0) throw reset();
      return new Response(JSON.stringify([{ ok: 1 }]));
    });
    const result = await runApifyActor("token", "user~actor", {}, options(fetchImpl));
    expect(result.items).toEqual([{ ok: 1 }]);
    expect(fetchImpl.mock.calls.filter(c => String(c[0]).includes("/datasets/"))).toHaveLength(3);
  });

  it("retries a start request once when the connection resets before any response", async () => {
    let first = true;
    const fetchImpl = vi.fn<typeof fetch>(async (input, init) => {
      if (init?.method === "POST") { if (first) { first = false; throw reset(); } return envelope("SUCCEEDED"); }
      return new Response("[]");
    });
    await expect(runApifyActor("token", "user~actor", {}, options(fetchImpl))).resolves.toMatchObject({ runId: RUN.id });
    expect(fetchImpl.mock.calls.filter(c => c[1]?.method === "POST")).toHaveLength(2);
  });

  it("does not start more than two runs when the start request keeps resetting", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => { throw reset(); });
    await expect(runApifyActor("token", "user~actor", {}, options(fetchImpl))).rejects.toThrow();
    expect(fetchImpl.mock.calls.filter(c => c[1]?.method === "POST")).toHaveLength(2);
  });

  it("never retries an HTTP error and still reports a failed run's status", async () => {
    const quota = vi.fn<typeof fetch>(async () => new Response("{}", { status: 402 }));
    await expect(runApifyActor("token", "user~actor", {}, options(quota))).rejects.toBeInstanceOf(ApifyHttpError);
    expect(quota).toHaveBeenCalledOnce();
    const failed = vi.fn<typeof fetch>(async () => envelope("FAILED"));
    await expect(runApifyActor("token", "user~actor", {}, options(failed))).rejects.toBeInstanceOf(ApifyRunError);
  });
});
