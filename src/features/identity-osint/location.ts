import type { IdentityReport } from "./types";

/**
 * Estimasi lokasi untuk sebuah identitas — dihasilkan DARI data yang sudah ada di graph
 * (field lokasi profil, teks bio, negara nomor telepon, listing Google Maps, kata zona waktu).
 *
 * Ini adalah INFERENSI/ESTIMASI, bukan fakta: setiap kandidat membawa sinyal & sumbernya,
 * dan hasilnya diberi skor kepercayaan. Berbeda dengan `locations` tally di profile.ts yang
 * hanya menampilkan nilai mentah, modul ini menggabungkan sinyal menjadi satu kesimpulan
 * (mis. "Jakarta, Indonesia") dengan tingkat keyakinan.
 */
export type LocationConfidence = "tinggi" | "sedang" | "rendah";

export interface LocationSignal {
  /** Peran semantik nilai ini. */
  role: "city" | "country" | "timezone" | "gps";
  /** Nilai teramati, mis. "Jakarta", "Indonesia", "WIB", "-6.2,106.8". */
  value: string;
  /** Sumbernya, mis. "Instagram", "libphonenumber", "Google Maps". */
  source: string;
  strength: "strong" | "medium" | "weak";
}

export interface LocationEstimate {
  candidate: string | null;
  city: string | null;
  country: string | null;
  confidence: LocationConfidence;
  /** Semua sinyal yang berkontribusi, diurutkan dari yang terkuat. */
  signals: LocationSignal[];
  /** Alasan ringkas (Bahasa Indonesia) untuk ditampilkan ke analis. */
  evidence: string[];
}

const CITY_KEYWORDS: Record<string, string> = {
  // Indonesia
  "jakarta": "Jakarta", "bandung": "Bandung", "surabaya": "Surabaya", "medan": "Medan",
  "semarang": "Semarang", "yogyakarta": "Yogyakarta", "jogja": "Yogyakarta",
  "makassar": "Makassar", "palembang": "Palembang", "depok": "Depok",
  "tangerang": "Tangerang", "bekasi": "Bekasi", "bogor": "Bogor", "denpasar": "Denpasar",
  "bali": "Bali", "malang": "Malang", "solo": "Solo", "padang": "Padang",
  "pekanbaru": "Pekanbaru", "batam": "Batam", "balikpapan": "Balikpapan",
  // global
  "london": "London", "new york": "New York", "singapore": "Singapore", "tokyo": "Tokyo",
  "sydney": "Sydney", "berlin": "Berlin", "paris": "Paris", "dubai": "Dubai",
  "amsterdam": "Amsterdam", "kuala lumpur": "Kuala Lumpur", "bangkok": "Bangkok",
  "manila": "Manila", "hanoi": "Hanoi",
};

const COUNTRY_KEYWORDS: Record<string, string> = {
  "indonesia": "Indonesia", "malaysia": "Malaysia", "singapore": "Singapore",
  "united states": "Amerika Serikat", "usa": "Amerika Serikat", "uk": "Britania Raya",
  "united kingdom": "Britania Raya", "india": "India", "japan": "Jepang",
  "australia": "Australia", "germany": "Jerman", "france": "Prancis",
  "netherlands": "Belanda", "uae": "Uni Emirat Arab", "thailand": "Thailand",
  "vietnam": "Vietnam", "philippines": "Filipina",
};

const TZ_WORDS = ["wib", "wita", "wit", "gmt", "utc", "est", "pst", "cet", "sgt", "jst"];

/** Kode negara ISO 3166-1 alpha-2 (untuk listing Google Maps) → nama. */
const COUNTRY_CODES: Record<string, string> = {
  ID: "Indonesia", MY: "Malaysia", SG: "Singapore", US: "Amerika Serikat",
  GB: "Britania Raya", IN: "India", JP: "Jepang", AU: "Australia", DE: "Jerman",
  FR: "Prancis", NL: "Belanda", AE: "Uni Emirat Arab", TH: "Thailand",
  VN: "Vietnam", PH: "Filipina",
};

function findKeyword(text: string, table: Record<string, string>): string | null {
  const low = text.toLowerCase();
  // Urutkan kata kunci terpanjang dulu agar "kuala lumpur" tidak kalah oleh kata yang lebih pendek.
  const keys = Object.keys(table).sort((a, b) => b.length - a.length);
  for (const needle of keys) if (low.includes(needle)) return table[needle]!;
  return null;
}

/**
 * Kumpulkan semua sinyal lokasi dari graph identitas.
 */
export function extractLocationSignals(report: IdentityReport): LocationSignal[] {
  const signals: LocationSignal[] = [];

  for (const node of report.nodes) {
    const meta = node.userScanner?.metadata ?? {};
    const site = node.userScanner?.site ?? node.source;

    // 1. Field lokasi terstruktur (profil menyatakan lokasinya secara eksplisit).
    const location = meta.location?.trim();
    const cityField = meta.city?.trim();
    const countryField = meta.country?.trim();
    if (location) signals.push({ role: "city", value: location.slice(0, 80), source: site, strength: "strong" });
    if (cityField && cityField !== location) signals.push({ role: "city", value: cityField.slice(0, 80), source: site, strength: "strong" });
    if (countryField) signals.push({ role: "country", value: countryField.slice(0, 80), source: site, strength: "medium" });

    // 2. Teks bio — cari nama kota/negara/zona waktu yang disebut bebas.
    const bio = meta.bio ?? "";
    if (bio) {
      const city = findKeyword(bio, CITY_KEYWORDS);
      if (city) signals.push({ role: "city", value: city, source: site, strength: "medium" });
      const country = findKeyword(bio, COUNTRY_KEYWORDS);
      if (country) signals.push({ role: "country", value: country, source: site, strength: "weak" });
      const low = bio.toLowerCase();
      for (const tz of TZ_WORDS) {
        if (new RegExp(`\\b${tz}\\b`, "i").test(low)) {
          signals.push({ role: "timezone", value: tz.toUpperCase(), source: site, strength: "weak" });
          break;
        }
      }
    }

    // 3. Negara dari metadata nomor telepon (node phone_info: label "Indonesia · Seluler").
    if (node.kind === "phone_info" && node.evidence === "metadata") {
      const country = node.label.split("·")[0]?.trim();
      if (country && country !== "?") signals.push({ role: "country", value: country, source: node.source, strength: "medium" });
    }

    // 4. Listing bisnis Google Maps (alamat bisnis yang mengiklankan nomor/domain yang sama).
    if (node.kind === "place" && node.place) {
      const p = node.place;
      if (p.city) signals.push({ role: "city", value: p.city, source: "Google Maps", strength: "weak" });
      if (p.countryCode) signals.push({ role: "country", value: COUNTRY_CODES[p.countryCode] ?? p.countryCode, source: "Google Maps", strength: "weak" });
      if (p.lat != null && p.lng != null) signals.push({ role: "gps", value: `${p.lat},${p.lng}`, source: "Google Maps", strength: "weak" });
    }
  }

  return signals;
}

interface Tally { value: string; count: number; sources: string[] }
function tally(entries: { value: string; source: string }[]): Tally[] {
  const map = new Map<string, Tally>();
  for (const { value, source } of entries) {
    const clean = value.replace(/\s+/g, " ").trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    const item = map.get(key) ?? { value: clean.slice(0, 80), count: 0, sources: [] };
    item.count++;
    if (!item.sources.includes(source)) item.sources.push(source);
    map.set(key, item);
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

const strengthRank: Record<LocationSignal["strength"], number> = { strong: 3, medium: 2, weak: 1 };

/**
 * Gabungkan sinyal lokasi menjadi satu estimasi dengan skor kepercayaan.
 * Mengembalikan null bila tidak ada sinyal sama sekali.
 */
export function inferLocation(report: IdentityReport): LocationEstimate | null {
  const signals = extractLocationSignals(report);
  if (!signals.length) return null;

  const cities = tally(signals.filter(s => s.role === "city").map(s => ({ value: s.value, source: s.source })));
  const countries = tally(signals.filter(s => s.role === "country").map(s => ({ value: s.value, source: s.source })));
  const city = cities[0]?.value ?? null;
  const country = countries[0]?.value ?? null;

  const hasExplicitCity = signals.some(s => s.role === "city" && s.strength === "strong");
  let confidence: LocationConfidence;
  if (hasExplicitCity) confidence = "tinggi";
  else if (city) confidence = "sedang";
  else confidence = "rendah";

  const sorted = [...signals].sort((a, b) => strengthRank[b.strength] - strengthRank[a.strength]);
  const candidate = [city, country].filter(Boolean).join(", ") || null;

  const evidence: string[] = [];
  if (city) evidence.push(`Kota "${city}" didukung ${cities[0]!.count} sinyal (${cities[0]!.sources.join(", ")}).`);
  if (country) evidence.push(`Negara ${country} (${countries[0]!.sources.join(", ")}).`);
  const gps = sorted.find(s => s.role === "gps");
  if (gps) evidence.push(`Koordinat dari listing bisnis: ${gps.value} (alamat bisnis, bukan posisi orang).`);
  const tz = sorted.find(s => s.role === "timezone");
  if (tz) evidence.push(`Zona waktu teramati: ${tz.value}.`);
  if (!city && !country && (gps || tz)) evidence.push("Belum ada kota/negara; hanya sinyal lemah.");

  return { candidate, city, country, confidence, signals: sorted, evidence };
}
