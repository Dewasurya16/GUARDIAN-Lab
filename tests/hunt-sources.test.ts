import { afterEach, describe, expect, it, vi } from "vitest";
import { clearHuntSourceCache, huntSourceConfigs, queryHuntSource, queryHuntSources } from "@/lib/tools/hunt-sources";
import { normalizeIndicator } from "@/lib/tools/apt-indicator";

const target = (value: string) => normalizeIndicator(value)!;
const env = { ABUSECH_AUTH_KEY: "private-key", URLSCAN_API_KEY: "private-key", VIRUSTOTAL_API_KEY: "private-key", ABUSEIPDB_API_KEY: "private-abuse-key" };
const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
afterEach(() => clearHuntSourceCache());
describe("passive hunt providers", () => {
  it("returns missing configuration and respects the explicit institutional VT flag", async () => {
    const fetchImpl = vi.fn();
    expect(huntSourceConfigs(env).find(s => s.id === "virustotal")?.ready).toBe(false);
    const r = await queryHuntSource("urlhaus", target("example.com"), true, true, { env: {}, fetchImpl });
    expect(r.status.state).toBe("unconfigured"); expect(fetchImpl).not.toHaveBeenCalled();
  });
  it.each(["http://127.0.0.1/", "http://[::ffff:7f00:1]/", "https://corp.internal/", "https://example.com/path?token=private"]) ("never sends sensitive %s to providers", async raw => {
    const fetchImpl = vi.fn();
    const results = await queryHuntSources(target(raw), ["threatfox", "urlhaus", "urlscan"], true, { env, fetchImpl, cache: false });
    expect(results.every(r => r.status.state === "skipped")).toBe(true); expect(fetchImpl).not.toHaveBeenCalled();
  });
  it.each([401, 429, 500])("keeps HTTP %s errors distinct from no findings", async status => {
    const r = await queryHuntSource("threatfox", target("8.8.8.8"), true, true,
      { env, fetchImpl: vi.fn().mockResolvedValue(response({ secret: "private" }, status)), cache: false });
    expect(r.status.state).toBe(status === 429 ? "limited" : "error");
    expect(JSON.stringify(r)).not.toContain("private"); expect(r.malicious).toBe(false);
  });
  it("requires exact ThreatFox evidence, preserves service scope, and never infers APT from malware labels", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response({ query_status: "ok", data: [
      { id: "1", ioc: "8.8.8.8:443", ioc_type: "ip:port", malware_printable: "APT41", first_seen: "2026-11-01 12:00:00 UTC" },
      { id: "2", ioc: "8.8.4.4:443", ioc_type: "ip:port" },
    ] }));
    const r = await queryHuntSource("threatfox", target("8.8.8.8"), true, true, { env, fetchImpl, cache: false });
    expect(r.malicious).toBe(true); expect(r.evidence).toHaveLength(1);
    expect(r.evidence[0]).toMatchObject({ relation: "service_report", observedAt: "2026-11-01T12:00:00.000Z" });
    expect(r).not.toHaveProperty("aptMatches");
    expect(JSON.parse(fetchImpl.mock.calls[0]![1].body)).toMatchObject({ exact_match: true });
  });
  it("queries the full URL and records URLhaus payload hashes without downloading them", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response({ query_status: "ok", url: "https://example.com/Path", url_status: "offline",
      date_added: "2026-11-01 00:00:00 UTC", payloads: [{ response_sha256: "a".repeat(64) }], urlhaus_reference: "https://urlhaus.abuse.ch/url/123/" }));
    const r = await queryHuntSource("urlhaus", target("https://example.com/Path"), true, true, { env, fetchImpl, cache: false });
    expect(fetchImpl.mock.calls[0]![0]).toBe("https://urlhaus-api.abuse.ch/v1/url/");
    expect(new URLSearchParams(fetchImpl.mock.calls[0]![1].body).get("url")).toBe("https://example.com/Path");
    expect(r.evidence[0]?.payloadHashes).toEqual(["a".repeat(64)]); expect(fetchImpl).toHaveBeenCalledOnce();
  });
  it("uses only urlscan search, verifies exact returned host, and does not interpret scan existence as malicious", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response({ results: [
      { _id: "12345678-1234-1234-1234-123456789012", page: { domain: "example.com", url: "https://example.com/" }, task: { time: "2026-11-01T00:00:00Z" } },
      { _id: "other", page: { domain: "sub.example.com" } },
    ] }));
    const r = await queryHuntSource("urlscan", target("example.com"), true, true, { env, fetchImpl, cache: false });
    expect(String(fetchImpl.mock.calls[0]![0])).toContain("/api/v1/search/");
    expect(r.evidence).toHaveLength(1); expect(r.malicious).toBe(false); expect(r.concerning).toBe(false);
  });
  it("supports anonymous urlscan search without sending an empty API key", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response({ results: [] }));
    expect(huntSourceConfigs({}).find(s => s.id === "urlscan")?.ready).toBe(true);
    const result = await queryHuntSource("urlscan", target("example.com"), true, true, { env: {}, fetchImpl, cache: false });
    expect(result.status.state).toBe("empty");
    expect(new Headers(fetchImpl.mock.calls[0]![1].headers).has("API-Key")).toBe(false);
  });
  it("uses the configured account key for urlscan when available", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response({ results: [] }));
    await queryHuntSource("urlscan", target("example.com"), true, true, { env, fetchImpl, cache: false });
    expect(new Headers(fetchImpl.mock.calls[0]![1].headers).get("API-Key")).toBe("private-key");
  });
  it("checks AbuseIPDB IP reputation without submitting a report or exposing its key", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response({ data: { ipAddress: "8.8.8.8", isPublic: true, abuseConfidenceScore: 75,
      totalReports: 12, numDistinctUsers: 3, lastReportedAt: "2026-12-01T00:00:00Z" } }));
    const result = await queryHuntSource("abuseipdb", target("8.8.8.8"), true, true, { env, fetchImpl, cache: false });
    const url = new URL(fetchImpl.mock.calls[0]![0]);
    expect(url.pathname).toBe("/api/v2/check"); expect(url.searchParams.get("ipAddress")).toBe("8.8.8.8");
    expect(url.searchParams.get("maxAgeInDays")).toBe("90"); expect(url.searchParams.has("key")).toBe(false);
    expect(new Headers(fetchImpl.mock.calls[0]![1].headers).get("Key")).toBe("private-abuse-key");
    expect(result.status.state).toBe("ok"); expect(result.concerning).toBe(true); expect(result.malicious).toBe(false);
    expect(result.evidence[0]?.summary).toContain("75/100"); expect(JSON.stringify(result)).not.toContain("private-abuse-key");
  });
  it("represents AbuseIPDB zero reports without calling an IP safe", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response({ data: { ipAddress: "8.8.8.8", abuseConfidenceScore: 0, totalReports: 0, lastReportedAt: null } }));
    const result = await queryHuntSource("abuseipdb", target("8.8.8.8"), true, true, { env, fetchImpl, cache: false });
    expect(result.status.state).toBe("ok"); expect(result.concerning).toBe(false); expect(result.evidence[0]?.observedAt).toBeNull();
  });
  it("checks one public resolved IP per domain and states the limited DNS scope", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response({ data: { ipAddress: "8.8.8.8", abuseConfidenceScore: 0, totalReports: 0 } }));
    const results = await queryHuntSources(target("example.com"), ["abuseipdb"], true,
      { env, fetchImpl, cache: false, resolvedIps: ["10.0.0.1", "8.8.8.8", "8.8.4.4", "8.8.8.8"] });
    const abuse = results.find(r => r.status.id === "abuseipdb")!;
    expect(abuse.status.message).toContain("satu dari 2 IP");
    expect(abuse.evidence[0]).toMatchObject({ indicator: "8.8.8.8", relation: "resolved_ip_abuse_report" });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });
  it("does not resolve DNS implicitly when infrastructure lookup is disabled", async () => {
    const fetchImpl = vi.fn();
    const results = await queryHuntSources(target("https://example.com/path"), ["abuseipdb"], true, { env, fetchImpl });
    expect(results.find(r => r.status.id === "abuseipdb")?.status.state).toBe("skipped"); expect(fetchImpl).not.toHaveBeenCalled();
  });
  it.each([401, 429])("handles AbuseIPDB HTTP %s and ignores private resolved IPs", async code => {
    const fetchImpl = vi.fn().mockResolvedValue(response({}, code));
    const result = await queryHuntSource("abuseipdb", target("8.8.8.8"), true, true, { env, fetchImpl, cache: false });
    expect(result.status.state).toBe(code === 429 ? "limited" : "error");
    fetchImpl.mockClear();
    await queryHuntSources(target("example.com"), ["abuseipdb"], true, { env, fetchImpl, resolvedIps: ["127.0.0.1", "::1"] });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it("rejects an AbuseIPDB response for a different address", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response({ data: { ipAddress: "8.8.4.4", abuseConfidenceScore: 100, totalReports: 5 } }));
    expect((await queryHuntSource("abuseipdb", target("8.8.8.8"), true, true, { env, fetchImpl, cache: false })).status.state).toBe("error");
  });
  it.each(["example.com", "8.8.8.8", "https://example.com/Path"])("retrieves existing VirusTotal reports for %s once the flag is enabled", async input => {
    const fetchImpl = vi.fn().mockResolvedValue(response({ data: { attributes: { last_analysis_date: 1_790_000_000,
      last_analysis_stats: { malicious: 2, suspicious: 1, harmless: 30 } } } }));
    const result = await queryHuntSource("virustotal", target(input), true, true,
      { env: { ...env, OSINT_VIRUSTOTAL_ENABLED: "true" }, fetchImpl, cache: false });
    expect(result.status.state).toBe("ok"); expect(result.malicious).toBe(true);
    const path = new URL(fetchImpl.mock.calls[0]![0]).pathname;
    expect(path).toContain(input.startsWith("https:") ? `/urls/${Buffer.from(input).toString("base64url")}` : input === "8.8.8.8" ? "/ip_addresses/8.8.8.8" : "/domains/example.com");
    expect(fetchImpl.mock.calls[0]![1].method).toBeUndefined();
  });
  it("caches public results and applies the local per-source quota before another request", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response({ query_status: "no_result", data: "Your search did not yield any results" }));
    const deps = { env, fetchImpl, now: () => 1_000_000 };
    await queryHuntSource("threatfox", target("8.8.8.8"), true, true, deps);
    const cached = await queryHuntSource("threatfox", target("8.8.8.8"), true, true, deps);
    expect(cached.status.state).toBe("empty");
    expect(cached.status.cached).toBe(true);
    expect((await queryHuntSource("threatfox", target("8.8.4.4"), true, true, deps)).status.state).toBe("limited");
    expect(fetchImpl).toHaveBeenCalledOnce();
  });
  it.each(["invalid-json", { query_status: "ok", data: "bad-shape" }])("reports malformed upstream data as an error", async body => {
    const fetchImpl = vi.fn().mockResolvedValue(typeof body === "string" ? new Response(body) : response(body));
    expect((await queryHuntSource("threatfox", target("8.8.8.8"), true, true, { env, fetchImpl, cache: false })).status.state).toBe("error");
  });
  it("retains local interpretation when transport fails without leaking error contents", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error("private-key transport"));
    const result = await queryHuntSource("urlhaus", target("8.8.8.8"), true, true, { env, fetchImpl, cache: false });
    expect(result.status.state).toBe("error"); expect(JSON.stringify(result)).not.toContain("private-key");
  });
});
