import { describe, expect, it } from "vitest";
import { aptSnapshot, buildAptIndex, createLocalHunt, matchAptIndicator } from "@/lib/tools/apt-matcher";
import { isReservedHost, normalizeIndicator } from "@/lib/tools/apt-indicator";
import type { AptRecord } from "@/features/apt-hunting/types";

const ioc = (value: string) => normalizeIndicator(value)!;
describe("APT snapshot and deterministic matching", () => {
  it("imports all actor sheets including missing recap URLs, retains provenance, and quarantines the invalid SHA256", () => {
    expect(aptSnapshot.records).toHaveLength(461);
    expect(aptSnapshot.records.filter(r => r.kind === "url")).toHaveLength(15);
    expect(new Set(aptSnapshot.records.map(r => r.actorId)).size).toBe(5);
    expect(aptSnapshot.quarantine).toHaveLength(1);
    expect(aptSnapshot.quarantine[0]).toMatchObject({ cell: "B70", sheet: "Earth Lamia (China-nexus)" });
    expect(createLocalHunt(ioc("example.com")).dataset.uniquePairs).toBe(458);
  });
  it("returns Earth Estries for the exact IP with the original sheet and cell", () => {
    const found = matchAptIndicator(ioc("103.159.133[.]205"));
    expect(found[0]).toMatchObject({ actorName: "Earth Estries", relation: "direct", matchType: "exact", observedAt: null });
    expect(found[0]?.origins[0]?.cell).toBe("B5");
    expect(matchAptIndicator(ioc("8.8.8.8"))).toEqual([]);
  });
  it("preserves every duplicate origin without creating duplicate actor findings", () => {
    const dup = aptSnapshot.records.find(r => aptSnapshot.records.filter(s => s.actorId === r.actorId && s.raw === r.raw).length > 1)!;
    const matches = matchAptIndicator(ioc(dup.raw));
    expect(matches.filter(m => m.actorId === dup.actorId)).toHaveLength(1);
    expect(matches[0]!.origins.length).toBeGreaterThan(1);
  });
  it("matches scheme-unknown URLs while retaining case and preventing host-wide attribution", () => {
    expect(matchAptIndicator(ioc("https://pastebin.com/raw/2AGrG4i1"))[0]).toMatchObject({ actorName: "Amaranth-Dragon", matchType: "url_scheme_unknown" });
    expect(matchAptIndicator(ioc("http://pastebin.com/raw/2AGrG4i1"))).toHaveLength(1);
    expect(matchAptIndicator(ioc("https://pastebin.com/raw/2agrg4i1"))).toEqual([]);
    expect(createLocalHunt(ioc("https://pastebin.com/raw/other" )).aptMatches).toEqual([]);
    expect(matchAptIndicator(ioc("pastebin.com"))).toEqual([]);
    expect(matchAptIndicator(ioc("https://pastebin.com/raw/2AGrG4i1?new=1"))).toEqual([]);
  });
  it("does not infer parent/subdomain matches and labels URL-host relationships separately", () => {
    expect(matchAptIndicator(ioc("sub.cdglobalclouds.com"))).toEqual([]);
    expect(createLocalHunt(ioc("https://cdglobalclouds.com/other")).aptMatches[0]).toMatchObject({ actorName: "Earth Estries", relation: "url_host" });
  });
  it("retains conflicting actor claims rather than selecting a winner", () => {
    const row = aptSnapshot.records[0]!;
    const other: AptRecord = { ...row, actorId: "other", actorName: "Other cluster" };
    const found = matchAptIndicator(ioc(row.raw), "direct", null, "apt_mapping", buildAptIndex([row, other]));
    expect(found.map(m => m.actorId)).toEqual([row.actorId, "other"]);
  });
  it("normalizes domain/IDNA and IPv6, rejects malformed inputs and lossy paths", () => {
    expect(ioc("EXAMPLE.COM.").value).toBe("example.com");
    expect(ioc("bücher.de").value).toBe("xn--bcher-kva.de");
    expect(ioc("2001:4860:0000:0000:0000:0000:0000:8888").value).toBe("2001:4860::8888");
    for (const invalid of ["bad host", "https://user:password@example.com/", "ftp://example.com/a", "https://example.com/a/../raw", "a".repeat(2050)]) expect(normalizeIndicator(invalid)).toBeNull();
    expect(ioc("https://example.com/Path?token=SECRET").sensitiveUrl).toBe(true);
    expect(ioc("https://example.com/path#fragment").sensitiveUrl).toBe(true);
    expect(ioc("example.com:443/Path").value).toBe("example.com:443/Path");
    for (const reserved of ["127.0.0.1", "10.0.0.1", "169.254.169.254", "::ffff:7f00:1", "::1", "192.0.2.1", "fc00::1"]) expect(isReservedHost(reserved)).toBe(true);
    expect(isReservedHost("2001:4860::8888")).toBe(false);
  });
});
