# OSINT Identitas: pemilih tool dan percepatan tahap

Tanggal: 2026-12-07 · Status: disetujui dan diimplementasikan (rencana: [2026-12-07-identity-tool-picker-plan.md](../plans/2026-12-07-identity-tool-picker-plan.md))

## Tujuan

Pencarian identitas (username/email/nomor) saat ini menjalankan semua tool dan bisa memakan 3–5 menit. Analis
ingin hasil lebih cepat. Karena waktu terbesar berasal dari tool eksternal (user-scanner ±1.200 situs, actor
Apify yang antre pada free plan, AI), percepatan utama datang dari **memilih tool yang dijalankan**, ditambah
tumpang-tindih tahap yang aman.

**Sasaran**
- Analis memilih tool per pencarian lewat preset **Cepat / Standar / Lengkap** atau **Kustom** (checkbox per tool).
- Form menampilkan perkiraan waktu dan apakah pilihan memakai kredit berbayar.
- Pencarian mode Lengkap sedikit lebih cepat karena actor Apify berbasis akun berjalan bersamaan dengan pivot.
- Hasil mencatat tool yang dijalankan dan yang tidak dipilih.

**Bukan sasaran**
- Hasil bertahap/streaming (opsi B, ditolak). Respons tetap satu kali di akhir.
- Mengubah bot Telegram dan MCP. Keduanya tetap memakai boolean yang ada.
- Mengukur durasi per tool di hasil (bisa menyusul).

**Anti-sasaran (gagal walau teknis berjalan)**
- Tool yang tidak dipilih terbaca sebagai hasil **nihil** atau menurunkan skor/menaikkan indeks risiko.
  Tool tidak dipilih = data tidak tersedia.
- Pilihan analis melewati kill switch server (`USER_SCANNER_ENABLED`, `IDENTITY_REGISTRATION_CHECKS`,
  `APIFY_LOCATION_SOURCES`, `INSTAGRAM_BOT_DETECTOR`, `GOOGLE_MAPS_LOOKUP`, `APIFY_LOCATION_PROFILING`, dll.).
  Pilihan hanya bisa mempersempit.
- Cakupan mode Lengkap berkurang akibat percepatan (mis. nomor hasil pivot tidak lagi dicek WhatsApp/Telegram).

## Pendekatan

| Opsi | Isi | Keputusan |
|---|---|---|
| A | Satu respons di akhir + pemilih tool + tumpang-tindih tahap | **Dipilih** (perubahan kecil, risiko rendah) |
| B | Hasil bertahap: graph muncul ±35 dtk lalu bertambah | Ditolak: route harus jadi streaming/job, pekerjaan jauh lebih besar |

## Daftar tool

Tool yang selalu aktif (cepat, gratis, dibutuhkan skor): metadata nomor offline (`libphonenumber-js`) dan
pemeriksaan laporan penyalahgunaan (StopForumSpam, URLhaus/ThreatFox, domain sekali pakai, ≤8 dtk).
Keduanya ditampilkan di daftar sebagai "selalu aktif".

| ID | Tool | Berlaku untuk | Perkiraan | Biaya |
|---|---|---|---|---|
| `maigret` | Maigret (100 situs) | username | ±35 dtk | gratis |
| `sherlock` | Sherlock (100 situs) | username | ±35 dtk (paralel dgn Maigret) | gratis |
| `user_scanner` | user-scanner | username ±85 dtk; email ±35–75 dtk | | gratis |
| `contact_lookup` | Gravatar, email publik GitHub, DNS MX | email | <5 dtk | gratis |
| `holehe` | Registrasi email (holehe) | email | ≤70 dtk | gratis |
| `ignorant` | Registrasi nomor (ignorant) | nomor | ≤45 dtk | gratis |
| `profile_check` | Cek halaman profil & aktivitas (GitHub, Mastodon, halaman publik) | akun hasil username | ≤20 dtk | gratis |
| `pivot` | Telusuri kontak yang dipublikasikan akun (2 tingkat) | semua | ≤40 dtk + scan email di latar | gratis |
| `instagram_x` | Profil & aktivitas Instagram (Apify) dan X (TwitterAPI.io) | akun IG/X | ≤55 dtk | berbayar |
| `instagram_bot` | Deteksi bot Instagram (Apify) | akun IG | ≤120 dtk | berbayar |
| `google_maps` | Listing bisnis Google Maps (Apify) | nomor, domain email | ±20 dtk | berbayar |
| `loc_tiktok` · `loc_youtube` · `loc_linkedin` | Profiling lokasi akun (Apify) | akun TikTok/YouTube/LinkedIn | ≤120 dtk | berbayar |
| `loc_email_linkedin` | Email → LinkedIn (Apify) | email | ≤120 dtk | berbayar |
| `loc_whatsapp` · `loc_telegram` | Registrasi & profil WhatsApp/Telegram (Apify) | nomor | ≤120 dtk | berbayar |
| `ai` | Penjelasan AI (Groq/Ollama) | semua | ≤35 dtk | gratis (kuota Groq) |

Perkiraan diambil dari batas waktu di kode dan pengukuran di `maigret.md`/`identity-osint.md`, bukan janji.

## Preset

| Preset | Tool | Perkiraan (target username) |
|---|---|---|
| **Cepat** | maigret, sherlock, contact_lookup, profile_check, pivot | ±65 dtk |
| **Standar** | Cepat + user_scanner, holehe, ignorant, ai | ±3 mnt (user-scanner username ±85 dtk mendominasi) |
| **Lengkap** | semua (perilaku saat ini) | ±4,5 mnt |

Perkiraan memakai waktu tipikal per tool (bukan batas waktu maksimum) dan model tahap yang sama dengan
`estimateSeconds` di form: jumlah dari waktu terlama per tahap.
| **Kustom** | checkbox per tool, dikelompokkan: Pencarian username · Email & nomor · Profil & perluasan · Berbayar (Apify/TwitterAPI) · AI | dihitung dari pilihan |

Pada mode Cepat untuk target nomor hanya metadata offline yang berjalan; form menampilkan catatan bahwa
registrasi nomor (`ignorant`) ada di Standar.

## Perilaku

**API.** `IdentityRequestSchema` mendapat `tools?: ToolId[]` (enum, unik). Bila ada, `tools` menentukan tool;
boolean lama diabaikan. Bila tidak ada, tool diturunkan dari boolean seperti sekarang:
`includeRegistrations` → user_scanner, holehe, ignorant; `includeSocialProviders` (default `includeAi`) →
semua tool berbayar; `includeAi` → ai; maigret, sherlock, contact_lookup, profile_check, pivot selalu.
Telegram dan MCP tidak berubah.

**Gating.** Satu himpunan `tools` diteruskan dari `runIdentityAnalysis` ke tiap tahap. Setiap tool mengecek
pilihan **dan** kill switch server yang sudah ada. `RegistrationOptions` dipisah menjadi email (holehe) dan
nomor (ignorant). `profileLocationsWithApify` menerima daftar sumber yang diiriskan dengan
`APIFY_LOCATION_SOURCES`. Bila Maigret dan Sherlock sama-sama tidak dipilih untuk target username, akun hanya
datang dari user-scanner; bila tidak ada satu pun tool pencarian username, form menolak dengan pesan jelas.

**Tool tidak dipilih.** Tidak menambah entri sumber berstatus nihil/gagal. Laporan menyimpan
`tools: { selected: ToolId[]; preset: "fast" | "standard" | "full" | "custom" }`. Dashboard menampilkan satu
baris "Preset … · dipilih: … · tidak dipilih: …" di atas daftar sumber; laporan cetak menampilkan baris yang sama.
Ditulis "dipilih", bukan "dijalankan": kill switch server bisa mencegah tool terpilih berjalan, dan yang
benar-benar berjalan terlihat di daftar sumber. Laporan lama tanpa `tools` tidak menampilkan baris ini.
Faktor skor yang datanya berasal dari tool tidak dipilih bernilai `null` (sudah demikian untuk jejak
registrasi dan user-scanner; diuji untuk setiap tool).

**Tumpang-tindih tahap (mode apa pun).** Setelah cek profil selesai, actor Apify berbasis **akun** (bot
Instagram, lokasi TikTok/YouTube/LinkedIn) dimulai bersamaan dengan pivot. Setelah pivot selesai, berjalan:
laporan penyalahgunaan, Google Maps, actor berbasis **kontak** (email → LinkedIn, WhatsApp, Telegram), dan
actor berbasis akun hanya untuk akun baru hasil pivot yang belum diperiksa, dalam sisa batas
(`LOCATION_LIMITS`, `INSTAGRAM_BOT_LIMIT`). Hasil: cakupan sama, hemat hingga durasi pivot (±30–60 dtk) pada
mode Lengkap. Gelombang kontak dimulai begitu pivot selesai, tanpa menunggu gelombang akun. Run di atas batas 5 run bersamaan (free plan) diantrekan Apify sebagai `READY`, seperti tahap Apify sebelumnya.

**Form.** Tiga checkbox lama diganti pemilih preset (tombol segmen) dan panel Kustom yang bisa dibuka.
Di bawahnya: perkiraan waktu dari pilihan dan peringatan kredit bila ada tool berbayar. Teks loading
"hingga 5 menit" diganti perkiraan itu. Pilihan terakhir diingat per browser (`localStorage`); default awal
**Standar** (keputusan builder, lihat di bawah). "Perluas dari node ini" memakai pilihan yang sama, tanpa AI.

**Audit.** Metadata audit menambah `tools.selected` (ID saja, tanpa nilai input).

## Batasan

- Kill switch dan batas biaya server tetap berlaku; `APIFY_API_TOKEN` tidak ada → sumber `blocked` seperti sekarang.
- Batas 5 pencarian/menit dan satu pencarian aktif per pengguna tidak berubah.
- Batas privasi profiling lokasi (kota/negara, tanpa caller-ID/broker) tidak berubah.

## Keputusan yang diambil builder (mohon dicek)

1. Default awal **Standar** (gratis, ±2–3 mnt), bukan Lengkap: lebih cepat dan tidak memakai kredit Apify
   tanpa sengaja. Analis yang memilih Lengkap akan diingat browser-nya.
2. Laporan penyalahgunaan dan metadata nomor selalu aktif (≤8 dtk, dibutuhkan indeks risiko scam).
3. Perkiraan waktu statis per tool, bukan diukur per pencarian.
4. Tidak ada status sumber baru ("tidak dipilih"); cukup baris ringkasan tool.

## Pengujian

- Skema: `tools` valid/tidak valid, turunan dari boolean lama (kompatibilitas Telegram/MCP).
- Per tool: tidak dipilih → runner tidak dipanggil, tidak ada sumber nihil, faktor skor `null`.
- Kill switch tetap menang atas pilihan.
- Tumpang-tindih: actor akun dimulai sebelum pivot selesai (runner tiruan dengan jeda); akun baru hasil pivot
  tetap diperiksa di gelombang kedua tanpa melebihi batas; nomor hasil pivot tetap dicek WhatsApp/Telegram/Maps.
- UI: preset mengisi checkbox, perkiraan waktu, `localStorage`.
- `pnpm run typecheck`, `pnpm run lint`, `pnpm exec vitest run` untuk tes identitas yang ada.
