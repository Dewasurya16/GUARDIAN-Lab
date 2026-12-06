import type { IdentityReport, NodeLocationSignal } from "./types";

/**
 * Estimasi lokasi untuk sebuah identitas — dihasilkan DARI data yang sudah ada di graph
 * (field lokasi profil, negara yang dilaporkan platform, geotag posting, teks bio, negara nomor
 * telepon, alamat bisnis/listing Google Maps, kata zona waktu).
 *
 * Ini adalah INFERENSI/ESTIMASI, bukan fakta: setiap kandidat membawa sinyal & sumbernya,
 * dan hasilnya diberi skor kepercayaan. Berbeda dengan `locations` tally di profile.ts yang
 * hanya menampilkan nilai mentah, modul ini menggabungkan sinyal menjadi satu kesimpulan
 * (mis. "Jakarta, Indonesia") dengan tingkat keyakinan. Hasilnya berhenti di tingkat kota:
 * tidak ada alamat rumah atau posisi seseorang yang disimpulkan.
 */
export type LocationConfidence = "tinggi" | "sedang" | "rendah";

export interface LocationSignal {
  /** Peran semantik nilai ini. */
  role: "city" | "country" | "timezone" | "gps";
  /** Nilai teramati, mis. "Jakarta", "Indonesia", "WIB", "-6.2,106.8". */
  value: string;
  /** Sumbernya, mis. "Instagram (About)", "libphonenumber", "Google Maps". */
  source: string;
  strength: "strong" | "medium" | "weak";
  /** Jenis observasi bila sinyal berasal dari akun (geotag, alamat bisnis, …). */
  kind?: NodeLocationSignal["kind"];
  /** Jumlah posting/video di balik geotag atau negara pembuatan video. */
  count?: number;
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

/** Kata kunci kota → [nama tampilan, kode negara ISO]. */
const CITIES: Record<string, [string, string]> = {
  // Indonesia: ibu kota provinsi dan kota besar
  "jakarta": ["Jakarta", "ID"], "jkt": ["Jakarta", "ID"], "bandung": ["Bandung", "ID"], "bdg": ["Bandung", "ID"],
  "surabaya": ["Surabaya", "ID"], "sby": ["Surabaya", "ID"], "medan": ["Medan", "ID"], "semarang": ["Semarang", "ID"],
  "yogyakarta": ["Yogyakarta", "ID"], "jogjakarta": ["Yogyakarta", "ID"], "jogja": ["Yogyakarta", "ID"], "yogya": ["Yogyakarta", "ID"],
  "makassar": ["Makassar", "ID"], "palembang": ["Palembang", "ID"], "depok": ["Depok", "ID"], "tangerang selatan": ["Tangerang Selatan", "ID"],
  "tangsel": ["Tangerang Selatan", "ID"], "tangerang": ["Tangerang", "ID"], "bekasi": ["Bekasi", "ID"], "bogor": ["Bogor", "ID"],
  "denpasar": ["Denpasar", "ID"], "bali": ["Bali", "ID"], "malang": ["Malang", "ID"], "solo": ["Solo", "ID"], "surakarta": ["Solo", "ID"],
  "padang": ["Padang", "ID"], "pekanbaru": ["Pekanbaru", "ID"], "batam": ["Batam", "ID"], "balikpapan": ["Balikpapan", "ID"],
  "banda aceh": ["Banda Aceh", "ID"], "tanjungpinang": ["Tanjungpinang", "ID"], "tanjung pinang": ["Tanjungpinang", "ID"], "jambi": ["Jambi", "ID"],
  "bengkulu": ["Bengkulu", "ID"], "bandar lampung": ["Bandar Lampung", "ID"], "pangkalpinang": ["Pangkalpinang", "ID"], "pangkal pinang": ["Pangkalpinang", "ID"],
  "serang": ["Serang", "ID"], "mataram": ["Mataram", "ID"], "kupang": ["Kupang", "ID"], "pontianak": ["Pontianak", "ID"],
  "palangka raya": ["Palangka Raya", "ID"], "palangkaraya": ["Palangka Raya", "ID"], "banjarmasin": ["Banjarmasin", "ID"], "samarinda": ["Samarinda", "ID"],
  "tanjung selor": ["Tanjung Selor", "ID"], "manado": ["Manado", "ID"], "gorontalo": ["Gorontalo", "ID"], "palu": ["Palu", "ID"],
  "kendari": ["Kendari", "ID"], "mamuju": ["Mamuju", "ID"], "ambon": ["Ambon", "ID"], "sofifi": ["Sofifi", "ID"], "ternate": ["Ternate", "ID"],
  "jayapura": ["Jayapura", "ID"], "manokwari": ["Manokwari", "ID"], "sorong": ["Sorong", "ID"], "merauke": ["Merauke", "ID"],
  "nabire": ["Nabire", "ID"], "wamena": ["Wamena", "ID"], "cimahi": ["Cimahi", "ID"], "cirebon": ["Cirebon", "ID"], "tasikmalaya": ["Tasikmalaya", "ID"],
  "sukabumi": ["Sukabumi", "ID"], "garut": ["Garut", "ID"], "karawang": ["Karawang", "ID"], "purwakarta": ["Purwakarta", "ID"],
  "cianjur": ["Cianjur", "ID"], "sumedang": ["Sumedang", "ID"], "tegal": ["Tegal", "ID"], "pekalongan": ["Pekalongan", "ID"],
  "magelang": ["Magelang", "ID"], "salatiga": ["Salatiga", "ID"], "purwokerto": ["Purwokerto", "ID"], "kudus": ["Kudus", "ID"],
  "jepara": ["Jepara", "ID"], "klaten": ["Klaten", "ID"], "sleman": ["Sleman", "ID"], "bantul": ["Bantul", "ID"], "kediri": ["Kediri", "ID"],
  "blitar": ["Blitar", "ID"], "madiun": ["Madiun", "ID"], "jember": ["Jember", "ID"], "banyuwangi": ["Banyuwangi", "ID"],
  "probolinggo": ["Probolinggo", "ID"], "pasuruan": ["Pasuruan", "ID"], "mojokerto": ["Mojokerto", "ID"], "sidoarjo": ["Sidoarjo", "ID"],
  "gresik": ["Gresik", "ID"], "lamongan": ["Lamongan", "ID"], "bojonegoro": ["Bojonegoro", "ID"], "bontang": ["Bontang", "ID"],
  "tarakan": ["Tarakan", "ID"], "singkawang": ["Singkawang", "ID"], "bukittinggi": ["Bukittinggi", "ID"], "dumai": ["Dumai", "ID"],
  "binjai": ["Binjai", "ID"], "pematangsiantar": ["Pematangsiantar", "ID"], "lhokseumawe": ["Lhokseumawe", "ID"], "bitung": ["Bitung", "ID"],
  "palopo": ["Palopo", "ID"], "parepare": ["Parepare", "ID"], "baubau": ["Baubau", "ID"], "bima": ["Bima", "ID"], "labuan bajo": ["Labuan Bajo", "ID"],
  // global
  "london": ["London", "GB"], "manchester": ["Manchester", "GB"], "new york": ["New York", "US"], "nyc": ["New York", "US"],
  "los angeles": ["Los Angeles", "US"], "san francisco": ["San Francisco", "US"], "chicago": ["Chicago", "US"], "seattle": ["Seattle", "US"],
  "boston": ["Boston", "US"], "singapore": ["Singapore", "SG"], "singapura": ["Singapore", "SG"], "kuala lumpur": ["Kuala Lumpur", "MY"],
  "johor bahru": ["Johor Bahru", "MY"], "penang": ["Penang", "MY"], "bangkok": ["Bangkok", "TH"], "manila": ["Manila", "PH"],
  "hanoi": ["Hanoi", "VN"], "ho chi minh": ["Ho Chi Minh City", "VN"], "saigon": ["Ho Chi Minh City", "VN"], "tokyo": ["Tokyo", "JP"],
  "osaka": ["Osaka", "JP"], "seoul": ["Seoul", "KR"], "taipei": ["Taipei", "TW"], "hong kong": ["Hong Kong", "HK"], "beijing": ["Beijing", "CN"],
  "shanghai": ["Shanghai", "CN"], "mumbai": ["Mumbai", "IN"], "new delhi": ["New Delhi", "IN"], "delhi": ["New Delhi", "IN"],
  "bangalore": ["Bengaluru", "IN"], "bengaluru": ["Bengaluru", "IN"], "dubai": ["Dubai", "AE"], "abu dhabi": ["Abu Dhabi", "AE"],
  "doha": ["Doha", "QA"], "riyadh": ["Riyadh", "SA"], "jeddah": ["Jeddah", "SA"], "makkah": ["Makkah", "SA"], "mecca": ["Makkah", "SA"],
  "istanbul": ["Istanbul", "TR"], "cairo": ["Kairo", "EG"], "kairo": ["Kairo", "EG"], "sydney": ["Sydney", "AU"], "melbourne": ["Melbourne", "AU"],
  "perth": ["Perth", "AU"], "auckland": ["Auckland", "NZ"], "berlin": ["Berlin", "DE"], "munich": ["München", "DE"], "paris": ["Paris", "FR"],
  "amsterdam": ["Amsterdam", "NL"], "rotterdam": ["Rotterdam", "NL"], "madrid": ["Madrid", "ES"], "barcelona": ["Barcelona", "ES"],
  "rome": ["Roma", "IT"], "milan": ["Milan", "IT"], "prague": ["Praha", "CZ"], "praha": ["Praha", "CZ"], "vienna": ["Wina", "AT"],
  "moscow": ["Moskwa", "RU"], "toronto": ["Toronto", "CA"], "vancouver": ["Vancouver", "CA"], "dili": ["Dili", "TL"],
  "bandar seri begawan": ["Bandar Seri Begawan", "BN"],
};

/**
 * Kota yang juga kata umum (malang = sial, medan = lapangan, palu = martil, solo = sendiri, …):
 * di teks bebas hanya dihitung bila ditulis sebagai nama (huruf kapital).
 */
const AMBIGUOUS_CITIES = new Set(["malang", "medan", "padang", "solo", "palu", "serang", "kudus", "tegal", "binjai", "bima", "sorong", "milan", "paris"]);

/** Provinsi/singkatan provinsi Indonesia: menandakan negara Indonesia dan memisahkan "Kota, Provinsi". */
const PROVINCES = [
  "aceh", "sumatera utara", "sumut", "sumatera barat", "sumbar", "riau", "kepulauan riau", "kepri", "jambi", "sumatera selatan", "sumsel",
  "bengkulu", "lampung", "bangka belitung", "babel", "dki jakarta", "banten", "jawa barat", "jabar", "jawa tengah", "jateng",
  "di yogyakarta", "diy", "jawa timur", "jatim", "bali", "nusa tenggara barat", "ntb", "nusa tenggara timur", "ntt",
  "kalimantan barat", "kalbar", "kalimantan tengah", "kalteng", "kalimantan selatan", "kalsel", "kalimantan timur", "kaltim",
  "kalimantan utara", "kaltara", "sulawesi utara", "sulut", "sulawesi tengah", "sulteng", "sulawesi selatan", "sulsel",
  "sulawesi tenggara", "sultra", "gorontalo", "sulawesi barat", "sulbar", "maluku", "maluku utara", "malut", "papua",
  "papua barat", "papua selatan", "papua tengah", "papua pegunungan", "papua barat daya",
];

/** Nama negara yang dikenali di teks bebas (daftar terkurasi; nama yang juga nama orang/negara bagian dihindari). */
const COUNTRY_WORDS: Record<string, string> = {
  "indonesia": "ID", "nkri": "ID", "malaysia": "MY", "singapore": "SG", "singapura": "SG", "brunei": "BN", "timor leste": "TL",
  "thailand": "TH", "vietnam": "VN", "viet nam": "VN", "philippines": "PH", "filipina": "PH", "myanmar": "MM", "cambodia": "KH", "kamboja": "KH",
  "japan": "JP", "jepang": "JP", "south korea": "KR", "korea selatan": "KR", "korea": "KR", "china": "CN", "tiongkok": "CN", "taiwan": "TW",
  "hong kong": "HK", "india": "IN", "pakistan": "PK", "bangladesh": "BD", "saudi arabia": "SA", "arab saudi": "SA", "uae": "AE",
  "united arab emirates": "AE", "uni emirat arab": "AE", "qatar": "QA", "turkey": "TR", "türkiye": "TR", "turki": "TR", "egypt": "EG", "mesir": "EG",
  "united states": "US", "usa": "US", "amerika serikat": "US", "amerika": "US", "canada": "CA", "kanada": "CA", "mexico": "MX", "brazil": "BR",
  "united kingdom": "GB", "uk": "GB", "england": "GB", "inggris": "GB", "ireland": "IE", "france": "FR", "prancis": "FR", "perancis": "FR",
  "germany": "DE", "jerman": "DE", "netherlands": "NL", "belanda": "NL", "belgium": "BE", "belgia": "BE", "spain": "ES", "spanyol": "ES",
  "italy": "IT", "italia": "IT", "switzerland": "CH", "swiss": "CH", "sweden": "SE", "swedia": "SE", "norway": "NO", "norwegia": "NO",
  "denmark": "DK", "finland": "FI", "poland": "PL", "polandia": "PL", "russia": "RU", "rusia": "RU", "ukraine": "UA", "czechia": "CZ",
  "czech republic": "CZ", "ceko": "CZ", "austria": "AT", "portugal": "PT", "greece": "GR", "yunani": "GR", "australia": "AU",
  "new zealand": "NZ", "selandia baru": "NZ", "south africa": "ZA", "nigeria": "NG", "kenya": "KE",
};

const TZ_WORDS = ["wib", "wita", "wit", "gmt", "utc", "est", "pst", "cet", "sgt", "jst"];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Satu regex per kamus: alternatif terpanjang dulu, dibatasi huruf/angka (bukan potongan kata). */
const wordRegex = (keys: string[]) =>
  new RegExp(`(?<![\\p{L}\\p{N}])(${[...keys].sort((a, b) => b.length - a.length).map(escape).join("|")})(?![\\p{L}\\p{N}])`, "giu");
const CITY_RX = wordRegex(Object.keys(CITIES));
const COUNTRY_RX = wordRegex(Object.keys(COUNTRY_WORDS));
const PROVINCE_RX = wordRegex(PROVINCES);

let regionNames: Intl.DisplayNames | null = null;
let nameToCode: Map<string, string> | null = null;
/** Nama negara (Bahasa Indonesia) dari kode ISO, mis. "US" → "Amerika Serikat". */
function countryName(code: string): string {
  try { regionNames ??= new Intl.DisplayNames(["id"], { type: "region" }); return regionNames.of(code) ?? code; } catch { return code; }
}
/** Nama negara (Inggris/Indonesia) atau kode ISO → kode; null bila tidak dikenal. */
function countryCode(value: string): string | null {
  const v = value.normalize("NFKC").trim();
  if (/^[A-Za-z]{2}$/.test(v)) { const code = v.toUpperCase(); return countryName(code) !== code ? code : null; }
  if (!nameToCode) {
    nameToCode = new Map();
    for (const lang of ["en", "id"]) {
      let names: Intl.DisplayNames;
      try { names = new Intl.DisplayNames([lang], { type: "region" }); } catch { continue; }
      for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
        const code = String.fromCharCode(a, b), name = names.of(code);
        if (name && name !== code) nameToCode.set(name.toLowerCase(), code);
      }
    }
  }
  const low = v.toLowerCase();
  return nameToCode.get(low) ?? COUNTRY_WORDS[low] ?? null;
}
/** Nama negara kanonik untuk sebuah nilai terstruktur; nilai tak dikenal dikembalikan apa adanya. */
function normalizeCountry(value: string): string | null {
  const clean = value.replace(/\s+/g, " ").trim().slice(0, 80);
  if (!clean) return null;
  const code = countryCode(clean);
  return code ? countryName(code) : clean;
}

const CITY_BY_NAME = new Map(Object.values(CITIES).map(([name, code]) => [name.toLowerCase(), code]));
/** Negara sebuah kota yang ada di kamus. */
function countryOfCity(city: string): string | null {
  const code = CITY_BY_NAME.get(city.toLowerCase()) ?? CITIES[city.toLowerCase()]?.[1];
  return code ? countryName(code) : null;
}
const canonicalCity = (city: string) => CITIES[city.trim().toLowerCase()]?.[0] ?? city.replace(/\s+/g, " ").trim().slice(0, 80);
const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());

/**
 * Baca kota/negara dari satu teks tempat ("Jakarta, Indonesia", "Ngawi, Jawa Timur", bio).
 * `strict`: teks bebas (bio); kota yang juga kata umum harus ditulis kapital.
 * Teks yang bukan nama tempat ("Planet Earth") tidak menghasilkan apa pun.
 */
export function parsePlaceText(text: string, strict = false): { city: string | null; country: string | null } {
  const clean = text.normalize("NFKC").replace(/[^\p{L}\p{N}\s,.'()/-]/gu, " ").replace(/\s+/g, " ").trim();
  if (!clean) return { city: null, country: null };
  let city: string | null = null;
  for (const match of clean.matchAll(CITY_RX)) {
    const key = match[1]!.toLowerCase();
    if (strict && AMBIGUOUS_CITIES.has(key) && !/^\p{Lu}/u.test(match[1]!)) continue;
    city = CITIES[key]![0];
    break;
  }
  const countryMatch = [...clean.matchAll(COUNTRY_RX)][0]?.[1];
  const province = [...clean.matchAll(PROVINCE_RX)].find(m => !city || m[1]!.toLowerCase() !== city.toLowerCase());
  let code = countryMatch ? COUNTRY_WORDS[countryMatch.toLowerCase()]! : province ? "ID" : null;
  if (!strict) {
    // Segmen yang persis nama negara ("…, Czechia"). Kode 2 huruf tidak dipakai: "CA", "ID" di sini biasanya negara bagian AS.
    const parts = clean.split(",").map(p => p.trim()).filter(Boolean);
    // A US state that is also a country counts only as the last part of "City, Region, Country" (LinkedIn format).
    const isCountry = (p: string, i: number) => p.length > 2 && !!countryCode(p) && (!US_STATE_COUNTRIES.has(p.toLowerCase()) || (i === parts.length - 1 && parts.length >= 3));
    const isProvince = (p: string) => new RegExp(PROVINCE_RX.source, "iu").test(p);
    // "Portland, OR": a final upper-case US state code, only when no known city was found ("Jakarta, ID" stays Indonesia).
    const isUsState = (p: string, i: number) => !city && i === parts.length - 1 && US_STATE_CODES.has(p);
    code ??= parts.map((p, i) => (isCountry(p, i) ? countryCode(p) : isUsState(p, i) ? "US" : null)).find(Boolean) ?? null;
    const known = parts.findIndex((p, i) => i > 0 && (isCountry(p, i) || isProvince(p) || isUsState(p, i)));
    if (!city && known > 0) {
      // "Kota, Provinsi/Negara": kota = segmen pertama sebelum provinsi/negara yang bukan jalan atau wilayah kecil.
      const segment = parts.slice(0, known).map(p => p.replace(MINOR_PREFIX, "").trim()).find((p, i) => /\p{L}/u.test(p) && !STREET.test(p) && p.split(" ").length <= 4 && !isCountry(p, i) && !isProvince(p));
      if (segment) city = titleCase(segment).slice(0, 80);
    }
  }
  return { city, country: code ? countryName(code) : null };
}
/**
 * Negara yang juga nama negara bagian AS ("Atlanta, Georgia"). Nama negara yang juga nama orang (Jordan, Chad)
 * hanya berisiko di bio, dan bio tidak pernah dibaca per segmen.
 */
const US_STATE_COUNTRIES = new Set(["georgia"]);
const US_STATE_CODES = new Set(("AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI " +
  "SC SD TN TX UT VT VA WA WV WI WY DC").split(" "));
/** Segmen alamat yang menyebut jalan, nomor, atau wilayah di bawah kota. */
const STREET = /\d|^(?:jl|jln|jalan|gg|gang|no|rt|rw|blok|komplek|kompleks|perum|perumahan|kel|kelurahan|desa|kec|kecamatan|street|st|road|rd|ave|avenue)\b\.?/iu;
/** Awalan "Kota"/"Kab." pada nama kota/kabupaten. */
const MINOR_PREFIX = /^(?:kota|kab\.?|kabupaten)\s+/iu;

const RANK: Record<LocationSignal["strength"], number> = { strong: 3, medium: 2, weak: 1 };

/** Sinyal dari satu observasi akun (adapter Apify/API), dipetakan ke peran dan kekuatan. */
function fromNodeSignal(s: NodeLocationSignal): LocationSignal[] {
  const out: LocationSignal[] = [];
  const parsed = parsePlaceText(s.value, s.kind === "bio");
  const city = s.city?.trim() ? canonicalCity(s.city) : parsed.city;
  const country = s.country?.trim() ? normalizeCountry(s.country) : parsed.country;
  const push = (role: LocationSignal["role"], value: string | null, strength: LocationSignal["strength"]) => {
    if (value) out.push({ role, value, source: s.source, strength, kind: s.kind, ...(s.count ? { count: s.count } : {}) });
  };
  switch (s.kind) {
    case "profile_location": push("city", city, "strong"); push("country", country, "medium"); break;
    case "platform_country": push("country", normalizeCountry(s.country ?? s.value), "strong"); break;
    case "geotag": push("city", city, (s.count ?? 1) >= 3 ? "medium" : "weak"); push("country", country, "weak"); break;
    case "post_country": push("country", normalizeCountry(s.country ?? s.value), (s.count ?? 1) >= 3 ? "medium" : "weak"); break;
    case "business_address": push("city", city, "weak"); push("country", country, "weak"); break;
    case "bio": push("city", city, "medium"); push("country", country, "weak"); out.push(...timezoneSignals(s.value, s.source)); break;
  }
  return out;
}

function timezoneSignals(text: string, source: string): LocationSignal[] {
  const tz = TZ_WORDS.find(word => new RegExp(`\\b${word}\\b`, "i").test(text));
  return tz ? [{ role: "timezone", value: tz.toUpperCase(), source, strength: "weak" }] : [];
}

/**
 * Kumpulkan semua sinyal lokasi dari graph identitas.
 */
export function extractLocationSignals(report: IdentityReport): LocationSignal[] {
  const signals: LocationSignal[] = [];

  for (const node of report.nodes) {
    const meta = node.userScanner?.metadata ?? {};
    const site = node.userScanner?.site ?? node.source;

    // 1. Field lokasi terstruktur pada metadata user-scanner (profil menyatakan lokasinya secara eksplisit).
    const location = meta.location?.trim();
    const cityField = meta.city?.trim();
    const countryField = meta.country?.trim();
    if (location) {
      const parsed = parsePlaceText(location);
      if (parsed.city) signals.push({ role: "city", value: parsed.city, source: site, strength: "strong" });
      if (parsed.country && !countryField) signals.push({ role: "country", value: parsed.country, source: site, strength: "medium" });
    }
    if (cityField && cityField !== location) signals.push({ role: "city", value: canonicalCity(cityField), source: site, strength: "strong" });
    const countryValue = countryField ? normalizeCountry(countryField) : null;
    if (countryValue) signals.push({ role: "country", value: countryValue, source: site, strength: "medium" });

    // 2. Teks bio — kota/negara/zona waktu yang disebut bebas.
    const bio = meta.bio ?? "";
    if (bio) {
      const parsed = parsePlaceText(bio, true);
      if (parsed.city) signals.push({ role: "city", value: parsed.city, source: site, strength: "medium" });
      if (parsed.country) signals.push({ role: "country", value: parsed.country, source: site, strength: "weak" });
      signals.push(...timezoneSignals(bio, site));
    }

    // 3. Negara dari metadata nomor telepon (node phone_info: label "Indonesia · Seluler").
    if (node.kind === "phone_info" && node.evidence === "metadata") {
      const country = node.label.split("·")[0]?.trim();
      const value = country && country !== "?" ? normalizeCountry(country) : null;
      if (value) signals.push({ role: "country", value, source: node.source, strength: "medium" });
    }

    // 4. Listing bisnis Google Maps (alamat bisnis yang mengiklankan nomor/domain yang sama).
    if (node.kind === "place" && node.place) {
      const p = node.place;
      if (p.city) signals.push({ role: "city", value: canonicalCity(p.city), source: "Google Maps", strength: "weak", kind: "business_address" });
      if (p.countryCode) signals.push({ role: "country", value: countryName(p.countryCode.toUpperCase()), source: "Google Maps", strength: "weak", kind: "business_address" });
      if (p.lat != null && p.lng != null) signals.push({ role: "gps", value: `${p.lat},${p.lng}`, source: "Google Maps", strength: "weak", kind: "business_address" });
    }

    // 5. Observasi akun dari actor Apify / API penyedia (lokasi profil, negara platform, geotag, alamat bisnis, bio).
    for (const s of node.locationSignals ?? []) signals.push(...fromNodeSignal(s));
  }

  return signals;
}

interface Tally { value: string; score: number; count: number; sources: string[]; strongest: LocationSignal["strength"] }
/** Bobot per kekuatan (kuat 3, sedang 2, lemah 1); seri dipecah jumlah sinyal lalu abjad. */
function tally(signals: LocationSignal[]): Tally[] {
  const map = new Map<string, Tally>();
  for (const s of signals) {
    const clean = s.value.replace(/\s+/g, " ").trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    const item = map.get(key) ?? { value: clean.slice(0, 80), score: 0, count: 0, sources: [], strongest: "weak" as const };
    item.score += RANK[s.strength];
    item.count++;
    if (RANK[s.strength] > RANK[item.strongest]) item.strongest = s.strength;
    if (!item.sources.includes(s.source)) item.sources.push(s.source);
    map.set(key, item);
  }
  return [...map.values()].sort((a, b) => b.score - a.score || b.count - a.count || a.value.localeCompare(b.value));
}

/**
 * Gabungkan sinyal lokasi menjadi satu estimasi dengan skor kepercayaan.
 * Mengembalikan null bila tidak ada sinyal sama sekali.
 */
export function inferLocation(report: IdentityReport): LocationEstimate | null {
  const signals = extractLocationSignals(report);
  if (!signals.length) return null;

  const cities = tally(signals.filter(s => s.role === "city"));
  const countries = tally(signals.filter(s => s.role === "country"));
  const top = cities[0];
  const city = top?.value ?? null;
  let country = countries[0]?.value ?? null;
  const evidence: string[] = [];
  let conflict = false;

  if (top) evidence.push(`Kota "${top.value}" didukung ${top.count} sinyal (${top.sources.join(", ")}).`);
  const cityCountry = city ? countryOfCity(city) : null;
  if (cityCountry && country && cityCountry !== country) {
    evidence.push(`Sinyal negara lain: ${country} (${countries[0]!.sources.join(", ")}); ${city} berada di ${cityCountry}.`);
    country = cityCountry;
    conflict = true;
  } else if (cityCountry && !country) {
    country = cityCountry;
    evidence.push(`Negara ${country} mengikuti kota ${city}.`);
  } else if (country) evidence.push(`Negara ${country} (${countries[0]!.sources.join(", ")}).`);
  const others = cities.slice(1, 3);
  if (others.length) evidence.push(`Kota lain teramati: ${others.map(c => `${c.value} (${c.sources.join(", ")})`).join("; ")}.`);

  const tagged = report.nodes.flatMap(n => n.locationSignals ?? []).filter(s => s.kind === "geotag");
  if (tagged.length) {
    const posts = tagged.reduce((sum, s) => sum + (s.count ?? 1), 0);
    const byCity = new Map<string, number>();
    for (const s of signals) if (s.kind === "geotag" && s.role === "city") byCity.set(s.value, (byCity.get(s.value) ?? 0) + (s.count ?? 1));
    const [busiest, n] = [...byCity].sort((a, b) => b[1] - a[1])[0] ?? [];
    evidence.push(`${posts} posting/video publik bertag lokasi${busiest ? `; terbanyak di ${busiest} (${n} posting)` : ""}. Tag lokasi menunjukkan tempat yang pernah dikunjungi, bukan alamat.`);
  }
  const business = signals.filter(s => s.kind === "business_address" && s.role === "city");
  if (business.length) evidence.push(`Alamat bisnis yang dipublikasikan (${[...new Set(business.map(s => s.source))].join(", ")}): ${[...new Set(business.map(s => s.value))].join(", ")}. Alamat bisnis, bukan tempat tinggal seseorang.`);

  const sorted = [...signals].sort((a, b) => RANK[b.strength] - RANK[a.strength]);
  const gps = sorted.find(s => s.role === "gps");
  if (gps) evidence.push(`Koordinat dari alamat bisnis/listing: ${gps.value} (alamat bisnis, bukan posisi orang).`);
  const tz = sorted.find(s => s.role === "timezone");
  if (tz) evidence.push(`Zona waktu teramati: ${tz.value}.`);
  if (!city && !country && (gps || tz)) evidence.push("Belum ada kota/negara; hanya sinyal lemah.");

  const strongCity = top?.strongest === "strong";
  const rivalStrong = cities.slice(1).some(c => c.strongest === "strong");
  const confidence: LocationConfidence = !city ? "rendah" : strongCity && !rivalStrong && !conflict ? "tinggi" : "sedang";
  const candidate = [city, country].filter(Boolean).join(", ") || null;
  return { candidate, city, country, confidence, signals: sorted, evidence };
}
