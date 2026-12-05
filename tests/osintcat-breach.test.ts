import { describe, expect, it, vi } from "vitest";
import { fetchDomainLeaks } from "@/lib/tools/osintcat-breach";

const KEY = "oc_live_test_key_123";
type Answer = { status: number; body: unknown } | Error;

/** A fetch stand-in that answers per endpoint path and records every call. */
function fakeFetch(answers: Record<string, Answer>) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const impl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, headers: Object.fromEntries(new Headers(init?.headers).entries()) });
    const path = new URL(url).pathname;
    const answer = answers[path] ?? { status: 404, body: { error: "No results found" } };
    if (answer instanceof Error) throw answer;
    return new Response(typeof answer.body === "string" ? answer.body : JSON.stringify(answer.body), { status: answer.status });
  });
  return { impl: impl as unknown as typeof fetch, calls };
}

const status = (r: Awaited<ReturnType<typeof fetchDomainLeaks>>, id: string) => r.sources.find(s => s.id === id)!;

describe("OsintCat domain leaks", () => {
  it("asks both endpoints for the domain with the API key header", async () => {
    const { impl, calls } = fakeFetch({
      "/api/domain": { status: 200, body: [{ email: "a@instansi.go.id" }, { email: "b@instansi.go.id" }] },
      "/api/database-search": { status: 200, body: { results: [{ url: "https://x.instansi.go.id", login: "a", password: "p" }], results_count: 1, status: "success" } },
    });
    const result = await fetchDomainLeaks("instansi.go.id", { apiKey: KEY, fetchImpl: impl });
    expect(calls.map(c => c.url).sort()).toEqual([
      "https://www.osintcat.net/api/database-search?query=instansi.go.id&type=domain",
      "https://www.osintcat.net/api/domain?query=instansi.go.id",
    ]);
    for (const call of calls) expect(call.headers["x-api-key"]).toBe(KEY);
    expect(result.breachRows).toHaveLength(2);
    expect(result.stealerRows).toHaveLength(1);
    expect(status(result, "breach_db")).toMatchObject({ status: "berhasil", records: 2 });
    expect(status(result, "stealer_logs")).toMatchObject({ status: "berhasil", records: 1 });
  });

  it("falls back to the breach search when the domain endpoint is retired", async () => {
    const { impl, calls } = fakeFetch({
      "/api/domain": { status: 410, body: { error: "Gone", code: "ENDPOINT_RETIRED" } },
      "/api/breach": { status: 200, body: { results_count: 1, breach_data: [{ email: "a@instansi.go.id", source_db: "X" }] } },
    });
    const result = await fetchDomainLeaks("instansi.go.id", { apiKey: KEY, fetchImpl: impl });
    expect(calls.map(c => c.url)).toContain("https://www.osintcat.net/api/breach?query=instansi.go.id");
    expect(result.breachRows).toEqual([{ email: "a@instansi.go.id", source_db: "X" }]);
    expect(status(result, "breach_db").status).toBe("berhasil");
  });

  it("maps provider errors to source statuses", async () => {
    const { impl } = fakeFetch({
      "/api/domain": { status: 403, body: { error: "UPGRADE_REQUIRED", message: "Your plan does not include API access." } },
      "/api/database-search": { status: 429, body: { error: "LIMIT_REACHED" } },
    });
    const result = await fetchDomainLeaks("instansi.go.id", { apiKey: KEY, fetchImpl: impl });
    expect(status(result, "breach_db")).toMatchObject({ status: "akses_ditolak", message: expect.stringContaining("tanpa akses API") });
    expect(status(result, "stealer_logs").status).toBe("kuota_habis");
  });

  it("names a missing scope and treats 404 as no results", async () => {
    const { impl } = fakeFetch({ "/api/domain": { status: 403, body: { error: "insufficient_scope" } } });
    const result = await fetchDomainLeaks("instansi.go.id", { apiKey: KEY, fetchImpl: impl });
    expect(status(result, "breach_db").message).toContain("osint:read");
    expect(status(result, "stealer_logs")).toMatchObject({ status: "tidak_ada_hasil", records: 0 });
  });

  it("treats a non-JSON 200 and a failed request as a disruption, not as no results", async () => {
    const { impl } = fakeFetch({
      "/api/domain": { status: 200, body: "<html>maintenance</html>" },
      "/api/database-search": Object.assign(new Error("aborted"), { name: "AbortError" }),
    });
    const result = await fetchDomainLeaks("instansi.go.id", { apiKey: KEY, fetchImpl: impl });
    expect(status(result, "breach_db").status).toBe("gangguan");
    expect(status(result, "stealer_logs").status).toBe("gangguan");
  });

  it("keeps one source's result when the other fails", async () => {
    const { impl } = fakeFetch({
      "/api/domain": { status: 424, body: { error: "Upstream error", error_id: "e1" } },
      "/api/database-search": { status: 200, body: { results: [{ login: "a" }], results_count: 1 } },
    });
    const result = await fetchDomainLeaks("instansi.go.id", { apiKey: KEY, fetchImpl: impl });
    expect(status(result, "breach_db").status).toBe("gangguan");
    expect(status(result, "stealer_logs").status).toBe("berhasil");
  });

  it("caps each source and says so", async () => {
    const rows = Array.from({ length: 6000 }, (_, i) => ({ email: `u${i}@instansi.go.id` }));
    const { impl } = fakeFetch({ "/api/domain": { status: 200, body: rows } });
    const result = await fetchDomainLeaks("instansi.go.id", { apiKey: KEY, fetchImpl: impl });
    expect(result.breachRows).toHaveLength(5000);
    expect(result.capped).toBe(true);
  });

  it("makes no request without a key", async () => {
    const { impl, calls } = fakeFetch({});
    const result = await fetchDomainLeaks("instansi.go.id", { apiKey: "", fetchImpl: impl });
    expect(calls).toHaveLength(0);
    expect(result.sources.map(s => s.status)).toEqual(["belum_dikonfigurasi", "belum_dikonfigurasi"]);
  });

  it("never puts the key in a status message", async () => {
    const { impl } = fakeFetch({ "/api/domain": { status: 401, body: { error: `Invalid API key ${KEY}` } } });
    const result = await fetchDomainLeaks("instansi.go.id", { apiKey: KEY, fetchImpl: impl });
    expect(JSON.stringify(result)).not.toContain(KEY);
  });
});
