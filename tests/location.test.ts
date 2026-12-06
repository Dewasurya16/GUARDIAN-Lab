import { describe, expect, it } from "vitest";
import { extractLocationSignals, inferLocation } from "@/features/identity-osint/location";
import type { IdentityReport } from "@/features/identity-osint/types";

const base = (): IdentityReport => ({
  kind: "username", target: "johndoe", checkedAt: "2026-12-06T00:00:00.000Z",
  nodes: [{ id: "target", label: "johndoe", kind: "target", evidence: "input", source: "Input", detail: "" }],
  edges: [], sources: [], searches: [], notices: [],
});

describe("inferLocation", () => {
  it("mengembalikan null bila tidak ada sinyal lokasi", () => {
    expect(inferLocation(base())).toBeNull();
  });

  it("menggabungkan field lokasi + bio + negara telepon menjadi estimasi tinggi", () => {
    const report = base();
    report.nodes.push(
      { id: "p1", label: "johndoe", kind: "profile", evidence: "published", source: "Instagram", detail: "",
        url: "https://instagram.com/johndoe",
        userScanner: { site: "Instagram", username: "johndoe", confidence: "likely", pivotSource: null,
          metadata: { location: "Jakarta", bio: "based in Jakarta, Indonesia. aktif jam WIB" } } },
      { id: "phoneinfo-1", label: "Indonesia · Seluler", kind: "phone_info", evidence: "metadata", source: "libphonenumber", detail: "metadata" },
    );
    const loc = inferLocation(report)!;
    expect(loc.city).toBe("Jakarta");
    expect(loc.country).toBe("Indonesia");
    expect(loc.confidence).toBe("tinggi");
    expect(loc.candidate).toBe("Jakarta, Indonesia");
    expect(loc.signals.some(s => s.role === "timezone" && s.value === "WIB")).toBe(true);
  });

  it("hanya bio (tanpa field terstruktur) menghasilkan kepercayaan sedang", () => {
    const report = base();
    report.nodes.push(
      { id: "p1", label: "johndoe", kind: "profile", evidence: "published", source: "Twitter", detail: "",
        url: "https://x.com/johndoe",
        userScanner: { site: "X/Twitter", username: "johndoe", confidence: "candidate", pivotSource: null,
          metadata: { bio: "lagi ngopi di SCBD, Jakarta selatan" } } },
    );
    const loc = inferLocation(report)!;
    expect(loc.city).toBe("Jakarta");
    expect(loc.confidence).toBe("sedang");
  });

  it("hanya negara dari nomor telepon menghasilkan kepercayaan rendah", () => {
    const report = base();
    report.nodes.push(
      { id: "phoneinfo-1", label: "Malaysia · Seluler", kind: "phone_info", evidence: "metadata", source: "libphonenumber", detail: "metadata" },
    );
    const loc = inferLocation(report)!;
    expect(loc.city).toBeNull();
    expect(loc.country).toBe("Malaysia");
    expect(loc.confidence).toBe("rendah"); // country-level tanpa kota
  });

  it("listing Google Maps berkontribusi sebagai sinyal lemah", () => {
    const report = base();
    report.nodes.push(
      { id: "place-1", label: "Toko X", kind: "place", evidence: "published", source: "Google Maps", detail: "",
        place: { name: "Toko X", category: null, address: "Jalan X, Bandung", city: "Bandung", region: "Jawa Barat",
          postalCode: null, countryCode: "ID", lat: -6.9, lng: 107.6, phone: null, website: null, rating: null,
          reviewsCount: null, unclaimed: null, closed: null, mapsUrl: "https://maps.google.com/?cid=1",
          matchedBy: "phone", matchedValue: "+628123456789", scrapedAt: "2026-12-06T00:00:00Z",
          source: "Apify / compass~crawler-google-places" } },
    );
    const loc = inferLocation(report)!;
    expect(loc.city).toBe("Bandung");
    expect(loc.country).toBe("Indonesia");
    expect(loc.confidence).toBe("sedang");
    expect(loc.signals.some(s => s.role === "gps")).toBe(true);
  });
});

describe("extractLocationSignals", () => {
  it("menandai field terstruktur sebagai strong, bio sebagai medium, phone sebagai medium", () => {
    const report = base();
    report.nodes.push(
      { id: "p1", label: "johndoe", kind: "profile", evidence: "published", source: "Instagram", detail: "",
        url: "https://instagram.com/johndoe",
        userScanner: { site: "Instagram", username: "johndoe", confidence: "likely", pivotSource: null,
          metadata: { location: "Surabaya", bio: "Surabaya, Jawa Timur" } } },
      { id: "phoneinfo-1", label: "Indonesia · Seluler", kind: "phone_info", evidence: "metadata", source: "libphonenumber", detail: "metadata" },
    );
    const signals = extractLocationSignals(report);
    expect(signals.some(s => s.role === "city" && s.value === "Surabaya" && s.strength === "strong")).toBe(true);
    expect(signals.some(s => s.role === "country" && s.value === "Indonesia" && s.strength === "medium")).toBe(true);
  });
});
