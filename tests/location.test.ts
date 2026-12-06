import { describe, expect, it } from "vitest";
import { extractLocationSignals, inferLocation } from "@/features/identity-osint/location";
import type { IdentityNode, IdentityReport, NodeLocationSignal } from "@/features/identity-osint/types";

const base = (): IdentityReport => ({
  kind: "username", target: "johndoe", checkedAt: "2026-12-06T00:00:00.000Z",
  nodes: [{ id: "target", label: "johndoe", kind: "target", evidence: "input", source: "Input", detail: "" }],
  edges: [], sources: [], searches: [], notices: [],
});
/** A profile node carrying raw location observations from a provider/actor. */
const account = (id: string, locationSignals: NodeLocationSignal[]): IdentityNode =>
  ({ id, label: id, kind: "profile", evidence: "published", source: "Apify", detail: "", url: `https://example.com/${id}`, locationSignals });
const withNodes = (...nodes: IdentityNode[]) => { const report = base(); report.nodes.push(...nodes); return report; };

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

describe("sinyal lokasi dari akun (actor Apify / API penyedia)", () => {
  it("tidak membaca potongan kata biasa sebagai kota atau negara", () => {
    // "suka" memuat "uk", "usaha" memuat "usa", "balik" memuat "bali": bukan nama tempat.
    const report = withNodes({ id: "p1", label: "a", kind: "profile", evidence: "published", source: "X", detail: "",
      userScanner: { site: "X", username: "a", confidence: "likely", pivotSource: null, metadata: { bio: "suka usaha kuliner, balik modal cepat" } } });
    expect(inferLocation(report)).toBeNull();
  });

  it("kata kota yang ambigu hanya dihitung bila ditulis sebagai nama (kapital)", () => {
    const lower = withNodes(account("p1", [{ kind: "bio", value: "nasib malang, solo karir di medan perang", source: "Telegram (bio)" }]));
    expect(inferLocation(lower)).toBeNull();
    const named = withNodes(account("p1", [{ kind: "bio", value: "Asli Malang, kerja remote", source: "Telegram (bio)" }]));
    expect(inferLocation(named)).toMatchObject({ city: "Malang", country: "Indonesia", confidence: "sedang" });
  });

  it("memakai kota & kode negara terstruktur dari profil (mis. LinkedIn) sebagai bukti kuat", () => {
    const loc = inferLocation(withNodes(account("li", [{ kind: "profile_location", value: "Los Angeles, California, United States", city: "Los Angeles", country: "US", source: "LinkedIn" }])))!;
    expect(loc).toMatchObject({ city: "Los Angeles", country: "Amerika Serikat", candidate: "Los Angeles, Amerika Serikat", confidence: "tinggi" });
  });

  it("negara yang dilaporkan platform (Instagram About) mengalahkan kode negara nomor telepon", () => {
    const loc = inferLocation(withNodes(
      { id: "phoneinfo-1", label: "Indonesia · Seluler", kind: "phone_info", evidence: "metadata", source: "libphonenumber", detail: "" },
      account("ig", [{ kind: "platform_country", value: "Malaysia", source: "Instagram (About)" }]),
    ))!;
    expect(loc.country).toBe("Malaysia");
    expect(loc.city).toBeNull();
    expect(loc.confidence).toBe("rendah");
  });

  it("geotag berulang di satu kota menjadi kota estimasi dengan kepercayaan sedang", () => {
    const loc = inferLocation(withNodes(account("ig", [
      { kind: "geotag", value: "Bandung, Indonesia", count: 4, source: "Instagram (geotag posting)" },
      { kind: "geotag", value: "Kopi Tuku Cipete", count: 1, source: "Instagram (geotag posting)" },
    ])))!;
    expect(loc).toMatchObject({ city: "Bandung", country: "Indonesia", confidence: "sedang" });
    expect(loc.evidence.join(" ")).toContain("4 posting");
  });

  it("lokasi yang ditulis di profil tidak dikalahkan geotag (mis. liburan) di kota lain", () => {
    const loc = inferLocation(withNodes(
      account("x", [{ kind: "profile_location", value: "Jakarta", source: "X (lokasi profil)" }]),
      account("ig", [{ kind: "geotag", value: "Bali, Indonesia", count: 9, source: "Instagram (geotag posting)" }]),
    ))!;
    expect(loc).toMatchObject({ city: "Jakarta", country: "Indonesia", confidence: "tinggi" });
    expect(loc.evidence.join(" ")).toContain("Bali");
  });

  it("melengkapi negara dari kamus kota bila tidak ada sinyal negara", () => {
    const loc = inferLocation(withNodes(account("x", [{ kind: "profile_location", value: "Surabaya", source: "X (lokasi profil)" }])))!;
    expect(loc.candidate).toBe("Surabaya, Indonesia");
  });

  it("dua kota yang dinyatakan berbeda menurunkan kepercayaan menjadi sedang", () => {
    const loc = inferLocation(withNodes(
      account("x", [{ kind: "profile_location", value: "Jakarta", source: "X (lokasi profil)" }]),
      account("li", [{ kind: "profile_location", value: "Singapore", city: "Singapore", country: "SG", source: "LinkedIn" }]),
    ))!;
    expect(loc.confidence).toBe("sedang");
    expect(loc.evidence.join(" ")).toMatch(/Kota lain/);
  });

  it("alamat bisnis tetap sinyal lemah dan diberi catatan bukan tempat tinggal", () => {
    const loc = inferLocation(withNodes(account("wa", [{ kind: "business_address", value: "Denpasar, Bali", city: "Denpasar", source: "WhatsApp Business" }])))!;
    expect(loc).toMatchObject({ city: "Denpasar", country: "Indonesia", confidence: "sedang" });
    expect(loc.evidence.join(" ")).toMatch(/bukan tempat tinggal/);
  });

  it("negara pembuatan video (TikTok) yang konsisten menjadi sinyal negara", () => {
    const loc = inferLocation(withNodes(account("tt", [{ kind: "post_country", value: "ID", country: "ID", count: 6, source: "TikTok (negara pembuatan video)" }])))!;
    expect(loc).toMatchObject({ city: null, country: "Indonesia", confidence: "rendah" });
  });

  it("teks lokasi bebas yang bukan nama tempat tidak dijadikan kota", () => {
    const report = withNodes({ id: "p1", label: "a", kind: "profile", evidence: "published", source: "X", detail: "",
      userScanner: { site: "X", username: "a", confidence: "likely", pivotSource: null, metadata: { location: "Planet Earth 🌍" } } });
    expect(inferLocation(report)).toBeNull();
  });

  it("teks 'Kota, Provinsi' memberi kota walau kota itu tidak ada di kamus", () => {
    const loc = inferLocation(withNodes(account("x", [{ kind: "profile_location", value: "Ngawi, Jawa Timur", source: "X (lokasi profil)" }])))!;
    expect(loc).toMatchObject({ city: "Ngawi", country: "Indonesia", confidence: "tinggi" });
  });
});

describe("pembacaan teks tempat: kasus tepi", () => {
  it("singkatan negara bagian AS tidak dibaca sebagai kode negara", () => {
    const loc = inferLocation(withNodes(account("x", [{ kind: "profile_location", value: "San Francisco, CA", source: "X (lokasi profil)" }])))!;
    expect(loc).toMatchObject({ city: "San Francisco", country: "Amerika Serikat", confidence: "tinggi" });
  });

  it("alamat bisnis berformat jalan memakai segmen kota, bukan nama jalan", () => {
    // parsePlaceText is what the WhatsApp adapter uses to reduce an address to its city before storing it.
    const loc = inferLocation(withNodes(account("wa", [{ kind: "business_address", value: "Jl. Raya Ngawi No. 12, Kab. Ngawi, Jawa Timur 63211", source: "WhatsApp Business" }])))!;
    expect(loc.city).toBe("Ngawi");
    expect(loc.country).toBe("Indonesia");
  });

  it("nama di bio yang sama dengan nama negara tidak dijadikan negara", () => {
    const report = withNodes(account("tg", [{ kind: "bio", value: "Love, Jordan", source: "Telegram (bio)" }]));
    expect(inferLocation(report)).toBeNull();
  });
});

describe("format lokasi LinkedIn 'Kota, Wilayah, Negara'", () => {
  it("membaca negara yang namanya juga nama orang bila berada di segmen terakhir field lokasi", () => {
    const loc = inferLocation(withNodes(account("li", [{ kind: "profile_location", value: "Amman, Amman, Jordan", source: "LinkedIn (lookup email)" }])))!;
    expect(loc).toMatchObject({ city: "Amman", country: "Yordania", confidence: "tinggi" });
  });

  it("tidak membaca negara bagian AS 'Georgia' sebagai negara", () => {
    expect(inferLocation(withNodes(account("x", [{ kind: "profile_location", value: "Atlanta, Georgia", source: "X (lokasi profil)" }])))).toBeNull();
    const us = inferLocation(withNodes(account("li", [{ kind: "profile_location", value: "Atlanta, Georgia, United States", source: "LinkedIn (lokasi profil)" }])))!;
    expect(us).toMatchObject({ city: "Atlanta", country: "Amerika Serikat" });
  });
});

describe("format AS 'Kota, ST' (umum di GitHub dan X)", () => {
  it("membaca kode negara bagian AS sebagai Amerika Serikat dan segmen sebelumnya sebagai kota", () => {
    const loc = inferLocation(withNodes(account("gh", [{ kind: "profile_location", value: "Portland, OR", source: "GitHub (lokasi profil)" }])))!;
    expect(loc).toMatchObject({ city: "Portland", country: "Amerika Serikat", confidence: "tinggi" });
  });

  it("tidak membaca 'ID' sebagai Idaho bila kotanya dikenal di Indonesia", () => {
    const loc = inferLocation(withNodes(account("gh", [{ kind: "profile_location", value: "Jakarta, ID", source: "GitHub (lokasi profil)" }])))!;
    expect(loc).toMatchObject({ city: "Jakarta", country: "Indonesia", confidence: "tinggi" });
  });
});
