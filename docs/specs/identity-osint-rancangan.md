# Rancangan OSINT Identitas (Identity OSINT Design)

Blueprint arsitektur fitur **OSINT Identitas** GUARDIAN Lab — profiling seseorang dari
**username**, **email**, dan/atau **nomor telepon**, mengkorelasikan jejak sosial media,
dan menyimpulkan **estimasi lokasi** dengan skor kepercayaan.

> Spesifikasi teknis terperinci (trust-v6, holehe/ignorant, user-scanner, Google Maps)
> ada di [`identity-osint.md`](./identity-osint.md). Dokumen ini adalah rancangan
> tingkat arsitektur + alur data, termasuk fitur **inferensi lokasi** yang baru.

---

## 1. Tujuan & Prinsip

- **Tujuan:** membantu analis SOC membangun profil target dari input minimal
  (username/email/nomor) untuk verifikasi identitas, investigasi fraud, dan anti-phishing.
- **Prinsip inti:**
  1. **Tidak menebak** — setiap nilai membawa sumber & buktinya (kandidat ≠ fakta).
  2. **Graph sebagai sumber kebenaran tunggal** — semua temuan menjadi node/edge, lalu
     profil dan skor diturunkan dari graph itu.
  3. **Inferensi diberi label eksplisit** — estimasi lokasi selalu bertanda "inferensi,
     bukan fakta" + tingkat kepercayaan.
  4. **Privasi by design** — audit tidak menyimpan nilai kontak; AI tidak menerima kontak.

---

## 2. Arsitektur Umum

```
                         ┌─────────────────────────────────────────────┐
  INPUT                 │                PIPELINE                      │
  username / email /    │                                             │
  phone (+ email/phone  │  detect kind ──► lookupIdentity ──► pivot ──►┤
  tambahan)             │       │              │              │        │
                        │       ▼              ▼              ▼        │
                        │   Maigret+Sherlock  Gravatar/GitHub  expand   │
                        │   user-scanner     MX/registrasi    kontak   │
                        │                                             │
                        │        ┌──────────────────────────┐         │
                        │        │   IDENTITY GRAPH (node/edge)│       │
                        │        └──────────────────────────┘         │
                        │        /        |           \                │
                        │       ▼         ▼            ▼               │
                        │   buildIdentity   assessIdentity  inferLoc…  │
                        │   Profile()       Trust()         ation()    │
                        └─────────────────────────────────────────────┘
                                │              │              │
                                ▼              ▼              ▼
                          PROFIL (UI)    SKOR/VONIS      ESTIMASI LOKASI
```

Komponen kode utama:

| Lapisan | File | Peran |
|---|---|---|
| Validasi input | `src/lib/tools/identity-osint.ts` | `IdentityRequestSchema`, `resolveIdentityKind`, `lookupIdentity` |
| Mesin username | `src/lib/tools/maigret.ts`, `sherlock.ts`, `username-engine.ts` | pencarian akun lintas platform |
| Kontak & metadata | `src/lib/tools/contact-osint.ts` | Gravatar, GitHub, DNS MX, `libphonenumber-js` |
| Registrasi | `src/lib/tools/registration-check.ts` | holehe (email) / ignorant (nomor) |
| Jejak akun | `src/lib/tools/user-scanner.ts` | user-scanner (cross-scan, metadata profil) |
| Pivot/ekspansi | `src/lib/tools/identity-pivot.ts`, `identity-merge.ts` | perluasan graph bertingkat |
| Penyedia berbayar | `src/lib/tools/apify-runs.ts`, `instagram-bot-detector.ts`, `google-maps-places.ts` | Apify Actor Runs API |
| Profiling lokasi | `src/lib/tools/apify-location.ts` | actor TikTok, YouTube, LinkedIn, email → LinkedIn, WhatsApp, Telegram → `locationSignals` per node |
| Orkestrasi | `src/lib/tools/identity-analysis.ts` | `runIdentityAnalysis` (gabungkan semua tahap) |
| Graph & profil | `src/features/identity-osint/*` | types, profile, trust-score, bot-score, **location** |
| API | `src/app/api/modules/osint/identity/route.ts` | handler POST (auth, rate-limit, audit) |
| UI | `src/app/dashboard/modules/[module]/profile-panel.tsx`, `trust-panel.tsx`, `places-map.tsx` | tampilan workspace |
| Laporan | `src/app/report/identity/report-client.tsx` | laporan PDF A4 |

---

## 3. Jenis Input & Deteksi Otomatis

| Input | Deteksi (`resolveIdentityKind`) | Sumber data yang dijalankan |
|---|---|---|
| Username | bukan email / bukan angka | Maigret + Sherlock + user-scanner (kategori social/dev/creator/community) |
| Email | mengandung `@` | Gravatar (hash SHA-256), GitHub email publik, DNS MX, holehe, user-scanner email |
| Nomor telepon | pola angka/`+` | `libphonenumber-js` (negara & jenis, offline), ignorant, Google Maps |

**Input gabungan:** satu target utama + opsional satu email & satu nomor tambahan, digabung
ke graph yang sama. Sisi `target → input` berlabel "dicari bersama (input analis)" dan
**tidak** dihitung sebagai bukti keterkaitan — hanya bukti publik (`published`) yang
mengonfirmasi bahwa dua input milik orang yang sama.

---

## 4. Pipeline (urutan tahap)

1. **Deteksi jenis** → `resolveIdentityKind(target, kind)`.
2. **Pencarian utama** → `lookupIdentity` (paralel Maigret/Sherlock untuk username;
   Gravatar/GitHub/MX untuk email; metadata offline untuk nomor).
3. **Registrasi** → holehe (email) / ignorant (nomor): platform mana yang melaporkan
   kontak terdaftar (tanpa URL akun).
4. **Jejak akun** → user-scanner cross-scan; kontak yang dipublikasikan profil
   (`publishedContacts`) masuk graph sebagai node email/nomor.
5. **Pivot/ekspansi** → 2 tingkat: kontak dipublikasikan ditelusuri; handle baru menjadi
   node username. Batas: `EXPANSION_LIMITS` (2 tingkat, 8 email, 8 nomor, 12 akun,
   15 username, 40 dtk).
6. **Penyedia berbayar** (bila `includeSocialProviders`) → deteksi bot Instagram
   (`automation-lab/instagram-bot-detector`) + listing bisnis Google Maps
   (`compass/crawler-google-places`) + profiling lokasi (`profileLocationsWithApify`:
   akun TikTok/YouTube/LinkedIn, email → LinkedIn, nomor → WhatsApp & Telegram), berjalan bersamaan.
7. **Pemeriksaan laporan** → StopForumSpam, URLhaus/ThreatFox, daftar domain sekali pakai.
8. **Derivasi dari graph** → `buildIdentityProfile` (profil), `assessIdentityTrust`
   (skor/vonis), `inferLocation` (estimasi lokasi).
9. **Audit & respons** → catat ringkasan (bukan nilai), kembalikan `IdentityReport`.

---

## 5. Model Graph Identitas

Node (`IdentityNode`, jenis `kind`):

| kind | Arti | Contoh label |
|---|---|---|
| `target` | input utama | username/email/nomor |
| `profile` / `social` | akun yang ditemukan | `Instagram · johndoe` |
| `email` | alamat email | `jane@example.org` |
| `domain` | domain email | `example.org` |
| `phone_info` | metadata nomor (negara·jenis) | `Indonesia · Seluler` |
| `platform` | situs yang melaporkan kontak terdaftar | `Instagram` |
| `username` | handle akun lain | `johndoe2` |
| `place` | listing bisnis Google Maps | `Toko X` |
| `report` | laporan penyalahgunaan | `StopForumSpam` |

Edge (`IdentityEdge`) memakai tingkat bukti `evidence`:
`input` (diberikan analis) < `candidate` (kandidat) < `published` (dipublikasikan sumber)
< `metadata` (fakta offline). Hanya `published` yang menguatkan keterkaitan antar-identitas.

---

## 6. Inferensi Lokasi (fitur baru)

> Modul: `src/features/identity-osint/location.ts`. Ini adalah **sintesis/estimasi**,
> berbeda dari `locations` tally (yang hanya menampilkan nilai mentah field profil).

### 6.1 Sinyal yang diekstrak (`extractLocationSignals`)

Sumber sinyal: metadata user-scanner (field lokasi, bio), metadata nomor, listing Google Maps,
dan `locationSignals` per node dari actor Apify/API penyedia (lokasi profil X/GitHub/LinkedIn,
negara Instagram About/region TikTok, negara channel YouTube, geotag posting/video, negara
pembuatan video, kota alamat bisnis, kota yang disebut di bio). Tabel kekuatan per sinyal ada di
[`identity-osint.md` § Profiling lokasi (Apify)](./identity-osint.md#profiling-lokasi-apify).

Kamus kota (ibu kota provinsi + kota besar Indonesia + kota global, masing-masing dengan negaranya),
nama negara (Intl, Inggris/Indonesia) dan provinsi Indonesia; pencocokan memakai **batas kata** dan
kata kunci terpanjang dulu ("kuala lumpur" sebelum "lumpur", "usaha" bukan "USA").

### 6.2 Sintesis (`inferLocation`)

- **Kota** dan **negara** = skor tertinggi dengan bobot kuat 3 / sedang 2 / lemah 1 per sinyal.
- Negara dilengkapi dari kamus kota bila tidak ada sinyal negara; konflik negara dicatat di bukti.
- **Kandidat** = `"Kota, Negara"` (atau salah satu bila hanya satu yang tersedia).

### 6.3 Skor kepercayaan

| Kondisi | confidence |
|---|---|
| Kota didukung sinyal kuat (lokasi yang ditulis di profil), tanpa kota kuat lain dan tanpa konflik negara | `tinggi` |
| Kota hanya dari bio / geotag / alamat bisnis, atau ada konflik | `sedang` |
| Hanya negara / zona waktu / koordinat (tanpa kota) | `rendah` |
| Tidak ada sinyal sama sekali | (fungsi mengembalikan `null`) |

Setiap estimasi membawa `evidence[]` (alasan Bahasa Indonesia) dan seluruh sinyal
terurut; alamat bisnis dan listing diberi keterangan "bukan tempat tinggal / bukan posisi orang",
geotag diberi keterangan "tempat yang pernah dikunjungi, bukan alamat".

### 6.4 Integrasi

- `buildIdentityProfile` menambahkan `profile.location: LocationEstimate | null` dan
  menyisipkan "lokasi estimasi …" ke `headline`.
- Panel profil menampilkan kartu lokasi (badge kepercayaan berwarna) + daftar bukti.
- Laporan PDF menampilkan atribut "Lokasi estimasi" di Ringkasan profil.

---

## 7. Pembentukan Profil (`buildIdentityProfile`)

Diturunkan **hanya dari graph**; tidak ada nilai yang ditebak di luar sumber:

| Bagian profil | Diturunkan dari |
|---|---|
| `names` | field `name`/`fullname`/`display_name` metadata + nama tampilan Instagram |
| `usernames` | target (bila username) + handle akun + node `username` |
| `locations` | field `location`/`country`/`city` metadata + alamat listing bisnis |
| `location` | **inferensi lokasi** (bagian 6) |
| `organizations` | field `company`/`organization` + nama listing bisnis |
| `emails` / `phones` | node email / nomor + kontak yang dipublikasikan |
| `bios` | teks bio akun (maks. 8, dipotong 280 karakter) |
| `accounts` | node `profile` dengan kekuatan (corroborated/username_only/unverified) |
| `registeredPlatforms` | node `platform` |
| `places` | node `place` (listing Google Maps) |
| `reports` | node `report` (laporan penyalahgunaan) |
| `trust` / `risks` | `assessIdentityTrust` |
| `findings` / `recommendations` | kalimat ringkas dari data di atas |

---

## 8. Penilaian Verifikasi (trust-v6)

Dua keluaran terpisah: **skor** 0–100 (kekuatan bukti identitas valid) dan dua
**indeks risiko** (`scam`, `bot`). Vonis ditentukan indeks risiko, bukan skor.

- `scam_indication` bila indeks scam ≥ 60
- `bot_indication` bila indeks bot ≥ 60
- `valid` bila skor ≥ 70 & kedua indeks < 30 & akun conflicting ≤ confirmed
- `insufficient_data` bila skor tak tersedia
- selainnya `needs_review`

Faktor skor sejak trust-v6: jumlah akun valid, konfirmasi lintas platform, jejak registrasi, deteksi bot
Instagram. Keterkaitan email/nomor, laporan penyalahgunaan dan pola aktivitas manusia tidak lagi dinilai; laporan
dan pola aktivitas tetap menjadi sinyal indeks risiko.

(Rincian bobot faktor & sinyal — lihat [`identity-osint.md`](./identity-osint.md) §
"Verifikasi akun: valid, scam, atau bot".)

---

## 9. API & Route

| Endpoint | Metode | Fungsi |
|---|---|---|
| `/api/modules/osint/identity` | POST | `runIdentityAnalysis` — auth, rate-limit (5/menit), audit, timeout 300 dtk |
| `/api/modules/osint` | POST | OSINT phishing/domain (modul terpisah) |

Skema input (`IdentityRequestSchema`): `target` + `kind: auto|username|email|phone` +
`email`/`phone` opsional + `includeRegistrations` + `includeAi` + `includeSocialProviders`.

---

## 10. Keamanan, Privasi & Etika

- **Autentikasi:** hanya analis login (`getCurrentAnalystSession`).
- **Rate limiting:** 5 pencarian/menit + 1 pencarian aktif per user.
- **Audit:** mencatat jenis input, jumlah pivot, putusan, dan jumlah laporan — **bukan**
  nilai username/email/nomor/kontak.
- **Domain internal** (`INTERNAL_DOMAINS`) diblokir sebelum request keluar.
- **Mode senyap:** tidak pernah mengirim email reset/notifikasi ke target; tidak memindai
  kategori dewasa/politik/kesehatan perempuan; tanpa sweep handle.
- **Etika lokasi:** estimasi lokasi selalu berlabel "inferensi, bukan fakta"; listing
  bisnis ditegaskan sebagai alamat bisnis, bukan posisi seseorang. Profiling lokasi berhenti di
  kota/negara: alamat jalan, kode pos dan koordinat dari akun tidak disimpan, teks bio mentah tidak
  keluar dari adapter, dan database caller-ID / people-search / skip-trace tidak dipakai. Akun dari
  nomor (WhatsApp/Telegram) berstatus kandidat karena nomor prabayar didaur ulang.
- **AI:** hanya menerima ID node email/nomor, bukan nilai kontak.

---

## 11. Batasan yang Diketahui

- Target **nomor saja** sering berujung "data belum cukup" (tak ada basis data laporan
  nomor; user-scanner tidak memindai nomor). Dengan penyedia berbayar, WhatsApp/Telegram dapat
  memberi akun kandidat; @username Telegram bisa ditelusuri lewat "Perluas dari node ini".
- Estimasi lokasi hanya seakurat lokasi yang ditulis di profil, bio, geotag dan metadata; kepercayaan
  `sedang`/`rendah` harus dipahami sebagai petunjuk, bukan kesimpulan.
- Hasil actor bergantung pada paket dan versi Apify (uji 2026-12-06, free plan): bagian About
  Instagram (negara) tidak dikembalikan, dan `authorMeta.region` TikTok tidak lagi ada. Geotag hanya
  ada bila pemilik akun menandai lokasi pada posting/video.
- Reverse-geocoding GPS → nama tempat (Nominatim/OSM) **belum** diimplementasikan —
  kandidat perluasan berikutnya.

---

## 12. Pengujian

| Test | Cakupan |
|---|---|
| `tests/location.test.ts` | inferensi lokasi: sinyal, sintesis, skor kepercayaan |
| `tests/identity-profile.test.ts` | `buildIdentityProfile` (headline, temuan, dll.) |
| `tests/trust-score.test.ts` | trust-v6 faktor, indeks risiko, vonis |
| `tests/contact-osint.test.ts` | Gravatar/GitHub/MX, `phoneMetadata`, kontak publik |
| `tests/registration-check.test.ts` | holehe/ignorant (runner tiruan) |
| `tests/user-scanner.test.ts` | user-scanner (runner tiruan) |
| `tests/google-maps-places.test.ts` | listing bisnis Google Maps |
| `tests/instagram-bot-detector.test.ts` | deteksi bot Instagram |
| `tests/identity-combined.test.ts` | input gabungan |
| `tests/identity-analysis-budget.test.ts` | anggaran waktu pipeline |
| `tests/identity-report.test.ts` | laporan PDF |

Jalankan: `pnpm run typecheck && pnpm run test`.
