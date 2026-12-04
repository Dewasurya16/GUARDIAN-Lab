import { describe, expect, it, vi } from "vitest";
import type { IdentityNode, IdentityReport } from "@/features/identity-osint/types";
import { GOOGLE_MAPS_ACTOR, lookupMapsPlaces, mapsSearches } from "@/lib/tools/google-maps-places";

const config = { apifyToken: "apify_test_token", apifyMaxChargeUsd: 0.05 };
const report = (kind: IdentityReport["kind"], target: string, nodes: IdentityNode[] = []): IdentityReport => ({ kind, target, checkedAt: "", sources: [], notices: [], searches: [], edges: [],
  nodes: [{ id: "target", label: target, kind: "target", evidence: "input", source: "Input", detail: "" }, ...nodes] });
const email = (id: string, label: string): IdentityNode => ({ id, label, kind: "email", evidence: "published", source: "Gravatar", detail: "" });

/** Row shape from a real run of compass/crawler-google-places (trimmed). */
const place = (title: string, phone: string | null, website: string | null, extra: object = {}) => ({
  title, categoryName: "Toko elektronik", address: "Jl. Contoh No. 1, Jakarta", countryCode: "ID", phone, phoneUnformatted: phone?.replace(/[^\d+]/g, "") ?? null, website,
  location: { lat: -6.2, lng: 106.8 }, totalScore: 4.1, reviewsCount: 12, claimThisBusiness: false, permanentlyClosed: false, temporarilyClosed: false,
  placeId: `ChIJ${title.replace(/\W/g, "")}0000000`, url: "https://evil.example/not-used", reviews: [{ name: "Private Person" }], ...extra,
});
const RUN = { id: "RunMaps000001", defaultDatasetId: "DataMaps00001" };
const actor = (rows: object[]) => vi.fn<typeof fetch>(async input => {
  const url = String(input);
  if (url.includes("/datasets/")) return new Response(JSON.stringify(rows), { status: 200 });
  return new Response(JSON.stringify({ data: { ...RUN, status: "SUCCEEDED" } }), { status: 201 });
});

describe("Google Maps business listings (Apify)", () => {
  it("searches phones and company email domains, never webmail or internal domains", () => {
    const r = report("phone", "+62 812-3456-7890", [email("e1", "jane@gmail.com"), email("e2", "sales@tokocontoh.co.id"), email("e3", "x@intra.go.id")]);
    expect(mapsSearches(r, ["intra.go.id"]).map(s => [s.kind, s.value])).toEqual([["phone", "+6281234567890"], ["domain", "tokocontoh.co.id"]]);
  });

  it("keeps only listings that publish the same phone or a website on the email domain", async () => {
    const r = report("phone", "+62 812-3456-7890", [email("e2", "sales@tokocontoh.co.id")]);
    const fetchImpl = actor([
      place("Toko Contoh", "+62 812-3456-7890", null, { city: "Jakarta Pusat", state: "DKI Jakarta", postalCode: "10110" }),
      place("Toko Contoh Cabang", null, "https://www.tokocontoh.co.id/cabang"),
      place("Usaha Lain", "+62 811-0000-0000", "https://lain.example"), // search noise: discarded
      place("Toko Contoh", "+62 812-3456-7890", null), // duplicate place id
    ]);
    await lookupMapsPlaces(r, { config, fetchImpl });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toContain(`/v2/acts/${GOOGLE_MAPS_ACTOR}/runs?`);
    expect(String(url)).toContain("maxItems=10");
    const input = JSON.parse(String(init!.body));
    expect(input).toMatchObject({ searchStringsArray: ["+62 812 3456 7890", "tokocontoh.co.id"], maxCrawledPlacesPerSearch: 5, maxReviews: 0, maxImages: 0, scrapeReviewsPersonalData: false, scrapeContacts: false });
    const places = r.nodes.filter(n => n.kind === "place");
    expect(places.map(p => p.label)).toEqual(["Toko Contoh", "Toko Contoh Cabang"]);
    expect(places[0]!.place).toMatchObject({ matchedBy: "phone", matchedValue: "+6281234567890", lat: -6.2, lng: 106.8,
      city: "Jakarta Pusat", region: "DKI Jakarta", postalCode: "10110", unclaimed: false });
    expect(places[0]!.place!.mapsUrl).toMatch(/^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=.+&query_place_id=ChIJ/); // never the scraped url
    expect(JSON.stringify(places)).not.toContain("Private Person"); // no reviewer data kept
    expect(r.edges.find(e => e.to === places[0]!.id)).toMatchObject({ from: "target", evidence: "published" });
    expect(r.edges.find(e => e.to === places[1]!.id)).toMatchObject({ from: "e2" });
    expect(r.maps).toMatchObject({ places: 2, discarded: 2, runId: RUN.id });
    expect(r.sources[0]).toMatchObject({ name: "Lokasi bisnis Google Maps (Apify)", status: "ok" });
  });

  it("reports a missing token, quota errors and kill switch without failing the search", async () => {
    const noKey = report("phone", "+62 812-3456-7890");
    const never = vi.fn();
    await lookupMapsPlaces(noKey, { config: {}, fetchImpl: never as unknown as typeof fetch });
    expect(never).not.toHaveBeenCalled(); expect(noKey.sources[0]).toMatchObject({ status: "blocked" });

    const quota = report("phone", "+62 812-3456-7890");
    await lookupMapsPlaces(quota, { config, fetchImpl: async () => new Response("{}", { status: 402 }) });
    expect(quota.sources[0]).toMatchObject({ status: "limited" });

    vi.stubEnv("GOOGLE_MAPS_LOOKUP", "false");
    const off = report("phone", "+62 812-3456-7890");
    await lookupMapsPlaces(off, { config, fetchImpl: never as unknown as typeof fetch });
    vi.unstubAllEnvs();
    expect(off.sources).toEqual([]);

    const usernameOnly = report("username", "jane");
    await lookupMapsPlaces(usernameOnly, { config, fetchImpl: never as unknown as typeof fetch });
    expect(never).not.toHaveBeenCalled(); // nothing to search: no phone or company email
    expect(usernameOnly.sources[0]).toMatchObject({ status: "blocked" });
  });

  it("keeps one place with separately sourced edges for each matching contact", async () => {
    const r = report("username", "jane", [
      { id: "p1", label: "+6281234567890", kind: "phone_info", evidence: "published", source: "Profil publik", detail: "" },
      email("e1", "sales@tokocontoh.co.id"),
      email("e2", "support@tokocontoh.co.id"),
      email("webmail", "jane@sub.gmail.com"),
      { ...email("candidate", "guess@not-a-signal.com"), evidence: "candidate" },
    ]);
    const scrapedAt = "2026-11-05T11:30:00.000Z";
    const fetchImpl = actor([
      place("Toko Contoh", "0812 3456 7890", null, { phoneUnformatted: null, scrapedAt }),
      place("Toko Contoh", null, "tokocontoh.co.id/cabang", { scrapedAt }),
      place("Usaha Lain", "0812 3456 7890", "https://bukan-tokocontoh.co.id", { countryCode: "MY", phoneUnformatted: null }),
      place("URL menipu", null, "https://x@tokocontoh.co.id"),
    ]);
    await lookupMapsPlaces(r, { config, fetchImpl });

    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body)).searchStringsArray)
      .toEqual(["+62 812 3456 7890", "tokocontoh.co.id"]);
    const places = r.nodes.filter(node => node.kind === "place");
    expect(places).toHaveLength(1);
    const listing = places[0]!;
    expect(listing.place).toMatchObject({ phone: "0812 3456 7890", website: "https://tokocontoh.co.id/cabang" });
    expect(r.edges.map(edge => edge.from)).toEqual(["p1", "e1", "e2"]);
    for (const edge of r.edges) {
      expect(edge).toMatchObject({ to: listing.id, evidence: "published", sourceUrl: listing.url, checkedAt: scrapedAt });
    }
    expect(r.maps).toMatchObject({ places: 1, discarded: 3, searches: [{ matched: 1 }, { matched: 1 }] });
  });
});
