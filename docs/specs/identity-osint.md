# Identity OSINT

Pencarian menerima tiga jenis input dan menggabungkan hasilnya dalam satu graph.
Lihat juga [konfigurasi, cakupan dan pengujian Maigret](./maigret.md).

## Jenis input

| Input | Sumber | Catatan |
|---|---|---|
| Username | Maigret + Sherlock (maks. 100 situs per mesin), lalu pemeriksaan profil dan aktivitas | Setelah itu pivot kontak berjalan (lihat di bawah). |
| Email | Gravatar (hash SHA-256 email), pencarian email publik GitHub, DNS MX domain | Email tidak diubah menjadi username. Domain internal (`INTERNAL_DOMAINS`) diblokir sebelum ada request keluar. |
| Nomor telepon | Metadata offline `libphonenumber-js` (negara, jenis nomor, format E.164) | Nomor tanpa kode negara dianggap nomor Indonesia (`+62`). Bila penyedia diaktifkan, Apify mencari listing bisnis publik dan memeriksa registrasi WhatsApp/Telegram beserta profil publiknya (kandidat; lihat "Profiling lokasi"). Database caller-ID dan data broker tidak dipakai. |

## Pemilih tool & preset

Analis memilih tool yang dijalankan per pencarian ([tools.ts](../../src/features/identity-osint/tools.ts),
form [identity-tool-picker.tsx](../../src/app/dashboard/modules/[module]/identity-tool-picker.tsx)). Rancangan:
[2026-12-07-identity-tool-picker-spec.md](./2026-12-07-identity-tool-picker-spec.md).

| Preset | Tool | Perkiraan (username) |
|---|---|---|
| Cepat | Maigret, Sherlock, Gravatar/GitHub/DNS MX, cek halaman profil, pivot | ±65 dtk |
| Standar (default awal) | Cepat + user-scanner, holehe, ignorant, AI | ±3 mnt |
| Lengkap | semua, termasuk Instagram/X, bot Instagram, Google Maps dan profiling lokasi Apify | ±4,5 mnt |
| Kustom | checkbox per tool (18 tool) | dihitung dari pilihan |

- **API.** `tools` (daftar ID) di `IdentityRequestSchema`. Bila ada, boolean `includeAi`/`includeSocialProviders`/`includeRegistrations` tidak lagi memilih tool. Tanpa `tools` (Telegram, MCP, klien lama), tool diturunkan dari boolean seperti sebelumnya (`legacyTools`). Target username tanpa Maigret, Sherlock atau user-scanner ditolak (422).
- **Selalu aktif:** metadata nomor (offline) dan pemeriksaan laporan penyalahgunaan.
- **Tool tidak dipilih** tidak menambah sumber dan faktor skornya kosong (`null`), bukan nihil. Kill switch server tetap menang atas pilihan.
- **Hasil** menyimpan `tools: { selected, preset }`. Dashboard ("Sumber dan cakupan") dan laporan cetak ("Sumber data") menampilkan baris "Preset … · dipilih: … · tidak dipilih: …". Tertulis "dipilih" karena kill switch bisa mencegah tool berjalan; daftar sumber menunjukkan yang benar-benar berjalan. Audit mencatat ID tool dan preset saja.
- **Form.** Pilihan terakhir diingat browser (`localStorage`, `guardian.identity.tools.v1`). Perkiraan waktu memakai waktu tipikal per tool, dijumlahkan per tahap (`estimateSeconds`). Ada peringatan kredit bila tool berbayar dipilih. "Perluas dari node ini" memakai pilihan yang sama tanpa AI.
- **Dua gelombang Apify.** Setelah cek profil, actor berbasis akun (bot Instagram, lokasi TikTok/YouTube/LinkedIn) berjalan **bersamaan dengan pivot**. Setelah pivot, berjalan laporan penyalahgunaan, Google Maps, actor berbasis kontak (email → LinkedIn, WhatsApp, Telegram) dan actor akun untuk akun baru hasil pivot (`skipAccounts`). Batas per sumber (3 akun lokasi, 5 akun bot) berlaku untuk kedua gelombang bersama.
- Pengujian: `tests/identity-tools.test.ts`, `tests/identity-tool-gating.test.ts`, `tests/identity-analysis-tools.test.ts`, `tests/identity-tool-picker.test.ts`.

## Platform tempat email/nomor terdaftar (holehe / ignorant)

Untuk email: **holehe 1.61** (`scripts/holehe_lookup.py`), hanya kategori `social_media`, `medias`, `music`, `programing`, `productivity` (±45 situs). Modul pemulihan kata sandi (adobe, mail_ru, odnoklassniki, samsung) dan kategori sensitif/dewasa tidak dijalankan. Untuk nomor: **ignorant 1.2** (`scripts/ignorant_lookup.py`; Instagram, Snapchat, Amazon), memakai kode negara + nomor nasional dari `libphonenumber-js`.

- Situs hanya menjawab "sudah terdaftar", **tanpa URL akun**. Setiap situs menjadi satu node `platform` (▣ oranye) bersama: email dan nomor yang terdaftar di situs yang sama tersambung ke node yang sama, dan akun hasil username/email pada host yang sama (`x.com` = `twitter.com`) diberi sisi "akun pada platform yang sama (petunjuk, bukan bukti)". Panel **Platform terdaftar** menampilkan matriks platform × email × nomor × akun.
- Semua sisi registrasi bertingkat `candidate`. Jalur melalui node platform **tidak** dihitung sebagai keterkaitan input gabungan (`combined.corroborated`) dan tidak dihitung sebagai keterkaitan akun; jumlah platform dipakai pada faktor "Jejak registrasi" `trust-v6` (bobot 17 untuk target username, 49 untuk target email/nomor).
- Dijalankan untuk email/nomor input, input gabungan, dan kontak hasil pivot, dengan batas 3 email + 3 nomor per pencarian (`REGISTRATION_LIMITS`); sisanya dicatat sebagai dilewati dan dapat diperluas manual. Opsi `includeRegistrations` (default aktif, juga di Telegram); `IDENTITY_REGISTRATION_CHECKS=false` mematikan di server. Email domain internal tidak dikirim.
- Status sumber: `limited` bila sebagian situs rate-limit/berubah, `blocked` bila paket belum terpasang, `unavailable` bila timeout atau output tidak valid. Tidak ada status "bersih" palsu.
- Pemasangan: `.venv-maigret/Scripts/python.exe -m pip install -r scripts/requirements-maigret.txt`. Pengujian `tests/registration-check.test.ts` memakai runner tiruan (tanpa jaringan).

## Jejak akun, email & nomor (user-scanner)

**user-scanner 1.5.2.6** ([kaifcodec/user-scanner](https://github.com/kaifcodec/user-scanner), MIT) via `scripts/user_scanner_lookup.py` → `src/lib/tools/user-scanner.ts`.

| Input | Yang dijalankan | Hasil ke graph |
|---|---|---|
| Username (target) | `-u` kategori `social,dev,creator,community` (±1.200 situs; `USER_SCANNER_USERNAME_CATEGORIES`), paralel dengan Maigret/Sherlock | Node akun (digabung dengan node Maigret pada URL yang sama) + metadata profil |
| Email (target, input gabungan, hasil pivot) | `-e` ±190 situs non-sensitif | Node `platform` "email terdaftar (user-scanner)" (berbagi node dengan holehe) + akun yang ditautkan profil email (mis. Gravatar → akun terverifikasi) |
| Nomor | user-scanner tidak memindai nomor | Nomor diambil dari metadata profil (`phone_numbers` Gravatar, SourceForge, …); registrasi nomor tetap memakai ignorant |

- **Mengambil email & nomor:** email (`email`, `emails`, `public_emails`) dan nomor (`phone_numbers`) dari metadata akun menjadi `publishedContacts` → node kontak dengan sisi "dipublikasikan di metadata <situs> (user-scanner)". Untuk semua jenis input, kontak baru dari profil yang ditemukan bisa ditelusuri dalam batas pivot. Alamat noreply/placeholder dan domain internal dibuang.
- **Cross-scan terverifikasi:** `--cross-scan --cross-links verified --cross-emails verified --cross-sweep 0` — hanya tautan yang diverifikasi platform dan email yang dipublikasikan di field email situs; tanpa sweep handle (menghindari tabrakan username). Setiap akun membawa rating user-scanner: **confirmed** (profil target sendiri menautkan akun → bukti `published`), **likely**, **candidate**, **conflicting** (metadata bertentangan → tidak dianggap tersedia, kontaknya tidak diikuti).
- **Mode senyap & etika:** tidak pernah `--allow-loud` (modul yang mengirim email reset/notifikasi ke target), tidak pernah `--hudson` (kebocoran infostealer pihak ketiga), `--no-nsfw`, kategori `adult`, `dating`, `women_health`, `political` tidak dipindai.
- **Batas:** 1 username + 2 email per pencarian (`USER_SCANNER_LIMITS`); email hasil pivot dipindai di latar belakang (sinyal permintaan, bukan batas 40 dtk pivot) lalu digabung di akhir. Telegram hanya memindai input (tanpa pivot) karena batas 180 dtk. Waktu: username ±85 dtk, email ±35–75 dtk.
- **Penyaringan profil:** akun yang sudah diambil user-scanner tidak dihapus/diturunkan oleh pemeriksaan halaman (banyak situs memblokir fetch halaman tetapi menjawab API); kontak digabung, bukan ditimpa.
- **Toggle:** ikut `includeRegistrations`; `USER_SCANNER_ENABLED=false` mematikan di server. Status sumber `blocked` bila belum terpasang, `unavailable` bila gagal/timeout, `limited` bila >1/3 modul gagal.
- Panel **Jejak akun · user-scanner**: ringkasan run, email/nomor dari metadata, tabel akun + rating + metadata.
- Pengujian: `tests/user-scanner.test.ts` (runner tiruan dari bentuk output nyata).

## Deteksi bot Instagram (Apify `automation-lab/instagram-bot-detector`)

Actor yang sama dengan yang diekspos `mcp.apify.com/?tools=…automation-lab/instagram-bot-detector`. MCP ditujukan untuk klien AI, sehingga server memanggil actor ini lewat Apify Actor Runs API di `src/lib/tools/instagram-bot-detector.ts`: `POST /v2/acts/automation-lab~instagram-bot-detector/runs` → `GET /v2/actor-runs/{runId}?waitForFinish=…` sampai selesai → `GET /v2/datasets/{defaultDatasetId}/items`. Token diambil dari `APIFY_API_TOKEN` di env dan dikirim lewat header `Authorization`, tidak lewat `?token=` di URL. ID run dicatat di pesan sumber; run yang terputus karena timeout dihentikan (`/abort`) agar tidak terus memakai kredit.

- **Kapan berjalan:** setelah graph selesai (bersamaan dengan pemeriksaan laporan), hanya jika penyedia berbayar aktif untuk pencarian (`includeSocialProviders`, default mengikuti `includeAi`), `APIFY_API_TOKEN` tersedia, dan `INSTAGRAM_BOT_DETECTOR` bukan `false`. Telegram tidak menjalankannya.
- **Target:** node profil Instagram di graph, urut bukti terkuat (published → user-scanner likely → tersedia → lainnya); akun *conflicting* dilewati; maks. **5 akun dalam satu run** (`maxRecentPosts: 6`, tanpa login).
- **Biaya:** pay-per-event ±$0,005 per run + ±$0,0006 per profil, dibatasi `APIFY_MAX_TOTAL_CHARGE_USD`.
- **Hasil per node (`instagramBot`):** `botScore` 0–100, `riskLevel`, `isLikelyBot`, `confidence` (cakupan bukti 0–1), `reasonTags` (label Indonesia di `instagram-bot-labels.ts`), metrik (followers, following, posting, engagement, rasio, verified, privat, foto default).
- **Kegagalan** (token ditolak, kuota 402/429, timeout, format salah) dicatat di sumber "Deteksi bot Instagram (Apify)" dan tidak dianggap hasil nihil.
- **Penilaian:** faktor `instagram_bot` (bobot 17), pengurangan skor, dan sinyal indeks risiko bot yang menentukan putusan bot pada `trust-v6` (lihat tabel di bawah). Model actor berbasis aturan dari metadata publik; ini indikasi, bukan bukti.
- Pengujian: `tests/instagram-bot-detector.test.ts`.

## Lokasi bisnis Google Maps (Apify `compass/crawler-google-places`)

`src/lib/tools/google-maps-places.ts`, divisualisasikan di panel **Lokasi bisnis · Google Maps** (peta Leaflet, ubin OpenStreetMap) dan sebagai node `place` (⌖) di graph.

- **Apa yang dicari.**
  - Nomor telepon di graph (target, input gabungan, atau nomor yang dipublikasikan akun).
  - Domain email perusahaan.
  - Webmail (gmail, yahoo, dll.) dan domain internal (`INTERNAL_DOMAINS`) tidak pernah dicari.
  - Maksimal 3 pencarian × 5 tempat per pencarian.
- **Pencocokan ketat.** Listing hanya dipakai bila mencantumkan **nomor yang sama persis** (E.164) atau website di **domain email yang sama**. Hasil pencarian lain dibuang dan jumlahnya dilaporkan.
- Satu listing menjadi satu node meskipun ditemukan lewat beberapa pencarian. Setiap kecocokan yang sah tetap memiliki sisi tersendiri dari nomor atau email terkait, dengan tautan Google Maps dan waktu pemeriksaan. Kecocokan domain memberi konteks bisnis, bukan bukti kepemilikan email.
- **Lingkup.**
  - Hanya data listing bisnis publik: nama, kategori, alamat, koordinat, rating, status klaim, dan status tutup.
  - Ulasan, data pribadi pengulas, gambar, enrichment kontak/leads, dan analisis kompetitor dimatikan di input Actor.
  - Lokasi yang ditampilkan adalah alamat yang diiklankan bisnis, bukan posisi seseorang.
- **Sinyal untuk analis.**
  - Nomor/domain yang dipakai bisnis terdaftar (sisi `published` dari node kontak ke node tempat).
  - Listing **belum diklaim pemilik** (tidak terverifikasi Google).
  - Bisnis tutup permanen/sementara.
- **Gating.** Sama dengan penyedia berbayar lain (`includeSocialProviders`): token `APIFY_API_TOKEN` dan kill switch `GOOGLE_MAPS_LOOKUP=false`. Tidak dijalankan dari Telegram.
- **Biaya.** ±$0,004 per tempat, maksimal ±$0,04 per pencarian. Actor mewajibkan batas run minimal $0,50 (`GOOGLE_MAPS_MAX_CHARGE_USD`); itu batas atas, bukan biaya yang ditagih.
- **Transport.** Memakai Actor Runs API bersama (`src/lib/tools/apify-runs.ts`, juga dipakai Bot Detector Instagram).
- **Pengujian.** `tests/google-maps-places.test.ts`. Uji langsung: `+1 650-253-0000` → Googleplex; domain `apify.com` → kantor Apify, Praha (18 detik).
- **Pengaruh ke penilaian.** Hasil ini bukan faktor skor verifikasi. Pada `trust-v6`, listing yang **sudah diklaim pemilik dan tidak tutup** mengurangi indeks risiko scam 10 poin (lihat "Indeks risiko"); listing yang belum diklaim, berstatus klaim tidak diketahui, atau tutup tidak mengubah penilaian.

## Profiling lokasi (Apify)

Dari username, email atau nomor sampai **estimasi lokasi tingkat kota/negara**, dengan bukti per sumber. Pengambilan data:
[apify-location.ts](../../src/lib/tools/apify-location.ts) (actor baru) serta adapter Instagram/X/GitHub yang sudah ada.
Penggabungan dan skor kepercayaan: [location.ts](../../src/features/identity-osint/location.ts). Setiap nilai disimpan
mentah di node (`locationSignals`), lalu disimpulkan di `inferLocation`.

| Di graph | Sumber | Yang disimpan |
|---|---|---|
| Akun Instagram | `apify/instagram-profile-scraper` + `apify/instagram-post-scraper` (run yang sudah ada untuk aktivitas, tanpa biaya tambahan) | Negara "Account based in" (About), kota alamat bisnis, tag lokasi posting milik akun (maks. 10 tempat) |
| Akun X | TwitterAPI.io (panggilan yang sudah ada) | Field lokasi profil |
| Akun GitHub | API publik GitHub (gratis) | Field lokasi profil |
| Akun TikTok | `clockworks/tiktok-profile-scraper`, maks. 3 akun × 8 video terbaru | Negara pembuatan video, geotag video, region akun |
| Channel YouTube | `streamers/youtube-channel-scraper`, maks. 3 channel | Negara di bagian About channel |
| Profil LinkedIn | `harvestapi/linkedin-profile-scraper`, mode **tanpa** pencarian email, maks. 3 profil | Lokasi profil (kota, negara) |
| Email | `oday/mawsool-email-linkedin-lookup`, maks. 3 email | Profil LinkedIn yang cocok **persis** (node profil baru, bukti `published`) dan lokasinya |
| Nomor | `vero-api/whatsapp-scraper`, maks. 3 nomor | Registrasi WhatsApp (node platform, kandidat), nama/kategori bisnis, kota alamat bisnis, kota yang disebut di about |
| Nomor | `akula.marketing/Telegram-Get-Phone-Info`, nomor pertama saja | Registrasi Telegram, @username (node profil kandidat + node username untuk "Perluas dari node ini"), kota yang disebut di bio |

**Inferensi.** Bobot per sinyal: kuat 3, sedang 2, lemah 1. Kota dan negara dipilih dari skor tertinggi.

| Sinyal | Kota | Negara |
|---|---|---|
| Lokasi yang ditulis di profil (X, GitHub, LinkedIn, user-scanner) | kuat | sedang |
| Negara yang dilaporkan platform (Instagram About, region TikTok) | – | kuat |
| Negara di channel YouTube | – | sedang |
| Geotag posting/video | sedang bila ≥ 3 posting, selainnya lemah | lemah |
| Negara pembuatan video TikTok | – | sedang bila ≥ 3 video, selainnya lemah |
| Kota yang disebut di bio/about | sedang | lemah |
| Alamat bisnis (Instagram, WhatsApp, Google Maps) | lemah | lemah |
| Metadata nomor telepon | – | sedang |

- Kepercayaan `tinggi`: kota didukung sinyal kuat, tanpa kota lain yang juga kuat dan tanpa konflik negara. `sedang`: kota hanya dari bio, geotag atau alamat bisnis, atau ada konflik. `rendah`: hanya negara/zona waktu.
- Negara dilengkapi dari kamus kota bila tidak ada sinyal negara. Bila sinyal menunjuk negara lain, estimasi memakai negara kota dan konfliknya dicatat di bukti.
- Pembacaan teks tempat: batas kata ("usaha" bukan "USA", "balik" bukan "Bali"); format "Kota, Provinsi", "Kota, Wilayah, Negara" (LinkedIn) dan "Kota, ST" (AS); segmen jalan/kelurahan dilewati. Kata umum yang juga nama kota (malang, medan, palu, solo, …) di bio hanya dihitung bila ditulis kapital. Teks yang bukan nama tempat ("Planet Earth") tidak dijadikan kota.
- Geotag adalah tempat yang pernah dikunjungi, bukan alamat. Geotag hanya masuk estimasi (tidak bisa mengalahkan lokasi yang ditulis di profil) dan tidak masuk daftar "Lokasi yang dicantumkan".

**Batas privasi (keputusan desain).**
- Hasil berhenti di kota/negara. Alamat jalan, kode pos dan koordinat dari akun tidak disimpan, karena bisnis rumahan mencantumkan alamat rumah. Koordinat tetap hanya dari listing Google Maps.
- Teks bio, about, caption dan deskripsi mentah tidak keluar dari adapter; yang disimpan hanya nama tempat yang dikenali.
- Tidak diambil: foto profil, status terakhir online, riwayat kerja/pendidikan, email LinkedIn, data bocoran. Opsi actor yang terkait dimatikan.
- Tidak dipakai: database caller-ID (Truecaller dan sejenisnya), people-search dan skip-trace. Datanya tidak dipublikasikan pemilik, sebagian besar hanya untuk AS, dan berisiko di bawah UU PDP.
- Akun dari nomor (WhatsApp/Telegram) berstatus **kandidat**: nomor prabayar didaur ulang operator, jadi akun bisa milik pengguna sebelumnya. Nomor yang tidak ditemukan di Telegram bukan bukti nomor tidak dipakai, karena pemilik dapat menyembunyikannya.
- AI tidak menerima sinyal lokasi.

**Gating dan biaya.**
- Memakai opt-in penyedia berbayar yang sama (`includeSocialProviders`) dan token `APIFY_API_TOKEN`. Tidak dijalankan dari bot Telegram; dari MCP hanya dengan `paid_providers`.
- Kill switch `APIFY_LOCATION_PROFILING=false`. Daftar sumber aktif `APIFY_LOCATION_SOURCES` (`tiktok,youtube,linkedin,email-linkedin,whatsapp,telegram`; kosong = semua).
- Batas biaya per run `APIFY_LOCATION_MAX_CHARGE_USD` (default 0,1; maks. 1).
- Perkiraan biaya maksimum per pencarian: TikTok $0,072; Telegram $0,05; WhatsApp $0,006 per nomor; LinkedIn $0,004 per profil; email → LinkedIn $0,002 per email; YouTube $0,0013 per channel.
- Run berjalan dalam dua gelombang (lihat "Pemilih tool & preset"): TikTok, YouTube dan LinkedIn bersamaan dengan pivot; email → LinkedIn, WhatsApp, Telegram dan akun baru hasil pivot setelahnya, bersama bot detector dan Google Maps. Satu sumber yang gagal tidak menghentikan yang lain, dan kegagalan tidak pernah dilaporkan sebagai hasil nihil.

**Jaringan.** Transport bersama ([apify-runs.ts](../../src/lib/tools/apify-runs.ts)) memulai run tanpa menahan koneksi (`waitForFinish=0`), lalu polling dengan tunggu ≤ 10 detik. Baca data diulang bila koneksi direset; start run maks. 2 kali. Runner Instagram mendapat perlakuan yang sama dan kini menerima status `TIMED-OUT` (data parsial) sesuai ejaan Apify; sebelumnya ditulis `TIMED_OUT` sehingga data parsial selalu dibuang. Pengukuran 2026-12-06 di jaringan pengembangan:
- Request start yang ditahan 60 detik untuk actor lambat (TikTok, Telegram) selalu direset.
- Sekitar 8% GET biasa ke API Apify direset.
- Run di atas batas paket (5 run bersamaan pada free plan) diterima Apify dengan status `READY` dan diantrekan, bukan ditolak.

**Uji langsung (2026-12-06, akun free plan).**

| Sumber | Target uji | Hasil |
|---|---|---|
| LinkedIn | `linkedin.com/in/williamhgates` (contoh di README actor) | "Seattle, Washington, United States" → **Seattle, Amerika Serikat (tinggi)** |
| YouTube | `@Apify` | Czechia |
| Email → LinkedIn | email demo di input contoh actor | Cocok persis; lokasi berformat "Kota, Wilayah, Negara" terbaca sebagai kota + negara |
| WhatsApp, Telegram | +1 202-555-0123 (rentang fiktif, tidak pernah dialokasikan) | Tidak terdaftar; jalur negatif dan transport berfungsi |
| TikTok | `@apifytech`, `@natgeo` | Profil terbaca; video tanpa `locationCreated`/`locationMeta`. `authorMeta.region` tidak lagi dikembalikan actor |
| Instagram | `nasa`, `natgeo` | Posting terbaru tanpa tag lokasi. Bagian About (negara) tidak dikembalikan pada free plan |
| X, GitHub | NASA ("Pale Blue Dot"), torvalds ("Portland, OR") | "Pale Blue Dot" diabaikan; "Portland, OR" → Portland, Amerika Serikat |

Jalur positif geotag Instagram/TikTok dan profil bisnis WhatsApp/Telegram belum teruji langsung, karena tidak ada sampel publik bertag yang dicoba. Keduanya diuji dengan data berbentuk output actor.

**Pengujian.** `tests/location.test.ts`, `tests/apify-location.test.ts`, `tests/apify-runs.test.ts`, `tests/social-provider-activity.test.ts`, `tests/identity-analysis-location.test.ts`, `tests/profile-panel.test.ts`.

## Input gabungan (username + email + nomor)

Nama fitur: **OSINT analisis akun media sosial, email, nomor telepon**. Analis dapat mengisi username saja, atau menggabungkannya dengan email dan/atau nomor (maks. satu per jenis). Target utama: username, bila kosong email, bila kosong nomor. API: `target`/`kind` untuk target utama, `email` dan `phone` opsional untuk input tambahan (`IdentityRequestSchema`).

- Input tambahan diberi node dengan ID yang sama dengan node hasil pivot (`email-<hash>`, `phone-<hash>`), lalu ditelusuri (Gravatar/GitHub/MX untuk email, metadata offline untuk nomor). Bila akun hasil username mempublikasikan email/nomor itu, sisi `published` tersambung ke node yang sama.
- Sisi `target → input` berlabel "dicari bersama (input analis)" dengan bukti `input` (garis putus-putus) dan **tidak** dihitung sebagai bukti keterkaitan.
- `combined.corroborated` berisi input yang didukung jalur bukti publik. Untuk target username, langkah pertama dapat berupa kandidat profil dari pencarian username; langkah berikutnya tetap memerlukan bukti publik, seperti kontak di bio. Handle yang sama, platform registrasi, dan listing bisnis tidak menjembatani dua identitas. Keterkaitan dihitung ulang setelah perluasan; input yang sudah dicari tidak ditelusuri ulang.
- Pipeline lengkap ada di `runIdentityAnalysis` (`src/lib/tools/identity-analysis.ts`) dan dipakai oleh route web serta bot Telegram. Audit hanya mencatat jenis input gabungan dan jumlah yang terkonfirmasi, bukan nilainya.

## Perluasan graph dari username, email, dan nomor

Otomatis, di [identity-pivot.ts](../../src/lib/tools/identity-pivot.ts):

1. Pencarian username menemukan kandidat akun (Maigret/Sherlock); pencarian email menemukan akun lewat sumber seperti Gravatar/GitHub. Pencarian nomor memetakan metadata penomoran, jejak registrasi dan, bila tersedia, listing bisnis—bukan menebak akun sosial.
2. Setiap profil diperiksa dan kontak yang **dipublikasikan pemilik akun** dibaca:
   - API: email publik dan bio GitHub, bio dan kolom profil Mastodon, bio X, bio dan kontak bisnis Instagram.
   - Situs lain: tautan `mailto:`/`tel:`, email di teks halaman, dan nomor hanya bila berada di dekat kata kunci
     (WA, HP, telp, phone, kontak, …). Email milik situs itu sendiri diabaikan; halaman dengan lebih dari 3 email
     atau 3 nomor dianggap direktori dan dilewati.
   Hanya email literal dan nomor yang valid yang diambil; tidak ada kontak yang ditebak dari username.
3. **Tingkat 1:** kontak ditelusuri (Gravatar, email publik GitHub, DNS MX, metadata nomor). Kontak yang dibagikan banyak profil diprioritaskan.
4. **Tingkat 2:** akun baru dari tingkat 1 diperiksa kontaknya (sumber gratis saja; Instagram/X berbayar tidak dipanggil), lalu kontak barunya ditelusuri.
5. Kontak pada akun tingkat terdalam tetap masuk graph tetapi tidak ditelusuri otomatis.
6. Handle akun yang berbeda dari username awal menjadi node **username**; akun dengan handle sama terhubung ke satu node.

Batas (`EXPANSION_LIMITS`): 2 tingkat, 8 email, 8 nomor, 12 akun tambahan, 15 username, 40 detik.

Manual: pilih node username (#), email (@) atau nomor (☎) di graph lalu **Perluas dari node ini**. Pencarian lengkap
dijalankan untuk node itu (tanpa AI) dan hasilnya digabung ke graph yang sama
([graph-merge.ts](../../src/features/identity-osint/graph-merge.ts)); skor verifikasi dihitung ulang dari graph gabungan.
Setiap perluasan terhitung dalam batas 5 pencarian per menit.

Node dideduplikasi menurut URL akun kanonis, kontak/handle yang sudah dinormalisasi, atau ID listing Google Maps. Bukti dari jalur yang berbeda tetap menjadi hubungan tersendiri. Dashboard menampilkan ringkasan dan graph terlebih dahulu; rincian pemeriksaan dan sumber dapat dibuka sesuai kebutuhan.

## Ketahanan jaringan

Diukur 2026-12-06 di jaringan pengembangan: sekitar separuh koneksi TLS **baru** ke Supabase dan API di belakang
Cloudflare direset saat *handshake*, sementara koneksi yang sudah terbentuk tetap berjalan; resolver DNS Node memakai
`127.0.0.1` yang tidak melayani. Akibatnya pencarian identitas sempat gagal dengan "Silakan login kembali" dan
sumber DNS MX, GitHub, Gravatar serta StopForumSpam tampil "tidak tersedia". Penanganannya
([network-retry.ts](../../src/lib/http/network-retry.ts)):

| Bagian | Perilaku |
|---|---|
| Sesi login (Supabase) | Request baca (cek sesi, profil analis) diulang hingga 4 kali bila koneksi direset. Request tulis (login, refresh token) tidak pernah diulang. |
| Sesi tidak dapat diperiksa | Bila Supabase tetap tidak terjangkau, route identitas menjawab **503** "coba lagi; tidak perlu login ulang", bukan 401. Query profil yang gagal karena jaringan tidak lagi dilaporkan sebagai akun nonaktif. |
| GitHub, Gravatar, StopForumSpam, URLhaus/ThreatFox | Diulang hingga 3 kali bila koneksi direset, dalam batas waktu yang sama. Jawaban HTTP (404, 429, 5xx) tidak diulang. |
| DNS MX | Bila resolver sistem tidak terjangkau (ECONNREFUSED, timeout), MX ditanyakan ke `DNS_FALLBACK_SERVERS` (default 1.1.1.1, 8.8.8.8). Hanya domain email yang dikirim. Jawaban "tidak ada MX" tidak ditanyakan ulang. |
| Maigret | 1 kali ulang per situs (lihat [maigret.md](./maigret.md)). |
| Status pivot | "Batas waktu perluasan tercapai" hanya bila pencarian kontak benar-benar terpotong, bukan saat menunggu scan user-scanner email yang punya anggaran sendiri. |

## Dasar pencarian (nomor kasus dan tujuan)

Setiap pencarian wajib menyertakan **nomor kasus / surat tugas** (3–100 karakter) dan **tujuan** (10–300 karakter).
Tanpa keduanya, pencarian tidak dijalankan (`422 JUSTIFICATION_REQUIRED` di API).

| Kanal | Cara mengisi |
|---|---|
| Web | Kolom "Dasar pencarian (wajib)" di formulir. "Perluas dari node ini" memakai dasar laporan yang sedang dibuka. |
| Telegram | Baris `Kasus:` dan `Tujuan:` di bawah username/email/nomor. |
| MCP / Nara | Argumen `case_ref` dan `purpose` di `osint_identity_lookup`; bila kosong, Nara meminta keduanya. |

Keduanya dicatat di metadata log audit (`caseRef`, `purpose`) dan payload riwayat, dan tampil di hasil, ringkasan
Telegram, serta laporan cetak. Dasar hukum (UU PDP Pasal 20) ditetapkan di tingkat instansi (DPIA / rekam pemrosesan).

## Retensi riwayat

Riwayat OSINT Identitas yang **tidak** dilampirkan ke kasus dihapus setelah `IDENTITY_HISTORY_RETENTION_DAYS` hari
(bawaan 90, rentang 1–3650; nilai di luar rentang memakai 90). Penghapusan berjalan saat server mulai lalu tiap 6 jam
(`src/instrumentation.ts`) dan dicatat `identity_history_purged` (jumlah, batas hari, cutoff) di log audit. Riwayat yang
menjadi bukti kasus disimpan bersama kasusnya; riwayat modul lain tidak tersentuh.

## Privasi

- Penjelasan AI berjalan di Ollama lokal. Groq (luar negeri) hanya dipakai bila `IDENTITY_AI_CLOUD_TRANSFER_APPROVED=true`,
  setelah instansi memiliki dasar transfer data pribadi ke luar negeri (UU PDP Pasal 56).
- Audit log hanya mencatat jumlah pivot (`emails`, `phones`, `skipped`), bukan nilai kontak.
- Pivot tidak menambahkan nilai kontak ke data AI; AI hanya menerima ID node email/nomor dan label hubungannya.
  (Bio GitHub yang sudah dikirim ke AI sebelum fitur ini tetap dapat memuat kontak yang ditulis pemilik akun.)
- `GRAVATAR_API_KEY` opsional; tanpa key dipakai profil publik Gravatar yang dibatasi laju.

## Verifikasi akun: valid, scam, atau bot (`trust-v6`)

Setelah pencarian dan pivot, username dan setiap email di graph diperiksa ke basis data laporan. Sejak `trust-v6`,
hasilnya tidak lagi menjadi faktor skor; laporan hanya dipakai indeks risiko scam, temuan, dan bagian laporan:

| Sumber | Yang diperiksa | Kekuatan |
|---|---|---|
| StopForumSpam (gratis, tanpa key) | Username (teks) dan email (hanya hash MD5) | Email: kuat. Username: lemah, karena username bisa dipakai orang lain. |
| URLhaus + ThreatFox (`ABUSECH_AUTH_KEY`) | Domain email selain webmail umum | IOC ThreatFox: kuat. Host URLhaus pernah menyebar malware: lemah. |
| Daftar domain sekali pakai (lokal) | Domain email | Lemah |
| Nomor telepon | Tidak ada sumber otomatis; tersedia tautan manual cekrekening.id (Kominfo) | — |

Setiap laporan menjadi node ⚠ di graph yang terhubung ke username, email, atau domain yang dilaporkan.

`trust-v6` (`assessIdentityTrust` di `src/features/identity-osint/trust-score.ts`) menghasilkan dua hal yang terpisah: **skor** 0–100 dan dua **indeks risiko** (scam dan bot). Skor menggambarkan seberapa kuat bukti bahwa identitas itu nyata; klasifikasi aman / scam / bot ditentukan oleh indeks risiko (lihat "Indeks risiko" dan "Putusan").

Skor 0–100 (makin tinggi makin konsisten sebagai akun valid) adalah rata-rata berbobot dari faktor yang datanya tersedia. Bobot bergantung pada jenis target utama (`kind`); tiap kolom berjumlah 100:

| Faktor | Bobot: target username | Bobot: target email/nomor | Aturan |
|---|---|---|---|
| Jumlah akun valid | 41 | 17 | 20 poin per akun valid yang **dikuatkan sumber** (bukti `published`, atau user-scanner confirmed/likely); 10 poin per akun yang hanya dapat diakses dengan username sama (bisa milik orang lain); maks. 100 |
| Konfirmasi lintas platform (user-scanner) | 25 | 17 | (25 × akun confirmed + 12 × likely − 15 × conflicting, 0–100) × 60% + konsistensi nama antarprofil × 40%; bila salah satu tidak ada, pakai yang tersedia |
| Jejak registrasi email/nomor | 17 | 49 | 15 poin per platform yang melaporkan email/nomor terdaftar (holehe, ignorant, user-scanner), maks. 100 (7 platform); nol jejak menurunkan skor (email baru/sekali pakai) |
| Deteksi bot Instagram (Apify) | 17 | 17 | Per akun: **tidak terindikasi bot** (bukan `isLikelyBot`, risiko bukan sedang/tinggi, `botScore` < 40) = **100**; risiko sedang = 100 − `botScore`; terindikasi bot = 100 − `botScore`, maks. 30. Dirata-rata dengan bobot `confidence` actor (min. 0,2; default 0,5). Profil yang berhasil dibaca actor juga dihitung sebagai akun valid. |

**Dihapus di `trust-v6`:** faktor *Keterkaitan email/nomor*, *Laporan penyalahgunaan* dan *Pola aktivitas manusia*.
Bobot faktor yang tersisa mempertahankan proporsi `trust-v5` (username 25/15/10/10, email/nomor 10/10/30/10) dan
diskalakan ke 100. Yang tetap berjalan:
- Laporan penyalahgunaan tetap diperiksa dan menjadi sinyal indeks risiko scam, temuan, serta bagian laporan PDF.
- Skor otomatisasi aktivitas tetap menjadi sinyal indeks risiko bot.
- Jumlah akun yang terhubung ke email/nomor tetap dihitung (`counts.linkedAccounts`).

Pemeriksaan laporan tidak lagi wajib. Akibatnya, StopForumSpam yang gagal tidak lagi membuat skor menjadi
"Data belum cukup".

Pencarian email/nomor tidak mengenumerasi username (email tidak diubah menjadi username), sehingga akun hasil kecocokan username sedikit atau tidak ada; bukti terkuat bahwa kontak itu benar-benar dipakai adalah jumlah platform yang melaporkannya terdaftar, maka jejak registrasi berbobot 49 dan faktor berbasis akun diturunkan. Target **nomor saja** dengan platform terdaftar dari ignorant kini mendapat skor (jejak registrasi 49 ≥ syarat cakupan 40%); tanpa platform terdaftar dan tanpa akun, hasilnya tetap **data belum cukup**. Putusan scam atau bot tetap dapat muncul bila indeks risikonya mencapai 60.

Pengurangan eksplisit (`adjustments`, ditampilkan di panel "Pengurangan skor"), diterapkan setelah rata-rata berbobot:

| Kondisi | Pengurangan |
|---|---|
| Akun Instagram terindikasi bot (Apify: `isLikelyBot` dengan keyakinan ≥ 0,5, atau risiko `high`) | −(botScore − 40) × 0,75, min. 15, maks. 45 (botScore 100 → **−45**); +5 per akun bot tambahan; total maks. 50 |
| Akun Instagram risiko sedang | −(botScore − 40) ÷ 4 (mis. 60 → −5) |
| user-scanner berjalan untuk username/email target tetapi **tidak mendeteksi** akun maupun registrasi | **−15**, dan faktor lintas platform bernilai 0 |
| user-scanner menemukan akun, tetapi tidak satu pun confirmed/likely | −5 |
| user-scanner tidak berjalan (nonaktif/belum terinstal/gagal) atau target berupa nomor | tidak ada pengurangan |

### Indeks risiko (`trust-v6`, tidak berubah dari `trust-v5`)

`risks.scam` dan `risks.bot` masing-masing berisi `score` 0–100, `level`, dan daftar `signals` (`label`, `points`, `detail`). Kedua indeks dihitung terpisah dari skor dan tetap dihitung walaupun skor tidak tersedia.

Ambang (`RISK_HIGH` = 60, `RISK_MEDIUM` = 30, fungsi `riskLevel()`):

| Nilai indeks | Level | Akibat |
|---|---|---|
| ≥ 60 | tinggi | Menentukan putusan scam / bot |
| 30–59 | sedang | Menghalangi putusan "aman" |
| < 30 | rendah | Tidak mengubah putusan |

**Indeks risiko scam** = jumlah poin semua sinyal, dibatasi 0–100:

| Sinyal | Poin | Sumber data |
|---|---|---|
| Email/domain dilaporkan | 70, +10 per laporan kuat tambahan, maks. 100 | Laporan berkekuatan kuat di `abuse.hits` (email atau domain yang sama persis; lihat tabel sumber di atas) |
| Email sekali pakai | 25 | Laporan bersumber "Domain sekali pakai" (daftar lokal domain email sekali pakai) |
| Kecocokan laporan lemah | 15 per kecocokan, maks. 30 | Laporan lemah lain di `abuse.hits` (username yang sama di StopForumSpam, host yang pernah memuat malware) |
| Domain email tanpa MX | 20 | Node `domain` yang detailnya memuat "tidak memiliki record MX" (pemeriksaan DNS MX di `contact-osint.ts`) |
| Nomor VoIP / tarif premium | 10 | Node metadata nomor (`phone_info`, bukti `metadata`) yang labelnya memuat jenis "VoIP" atau "Tarif premium" (`libphonenumber-js`) |
| Tanpa jejak registrasi | 10 | Target email/nomor, pemeriksaan registrasi sudah berjalan (holehe, ignorant, user-scanner email), tetapi tidak ada node `platform` dan tidak ada node akun |
| Kontak tidak terhubung ke akun | 10 | Input gabungan (`combined.inputs`) yang tidak masuk `combined.corroborated`; 10 poin berapa pun jumlahnya |
| Identitas bertentangan | 10 | Akun user-scanner *conflicting* lebih banyak dari *confirmed* |
| Listing bisnis terverifikasi (peringan) | −10 | Node `place` Google Maps yang sudah diklaim pemilik (`unclaimed` = `false`) dan tidak tutup; hanya berlaku bila sudah ada minimal satu sinyal lain dan tidak ada laporan kuat |

Satu laporan kuat sudah bernilai 70, jadi selalu berujung putusan scam. Tanpa laporan kuat, gabungan sinyal lemah juga dapat mencapai 60, mis. email sekali pakai (25) + domain tanpa MX (20) + satu kecocokan lemah (15).

**Indeks risiko bot** = poin sinyal **terbesar** (bukan jumlah), +10 bila dua sinyal sama-sama ≥ 70 (detektor Instagram dan pola posting saling menguatkan), maks. 100:

| Sinyal | Poin | Sumber data |
|---|---|---|
| Bot Instagram terdeteksi (Apify) | maks(70, `botScore` tertinggi di antara akun terindikasi bot), +5 per akun terindikasi tambahan, maks. 100 | `instagramBot` berstatus `ok`: `isLikelyBot` dengan keyakinan ≥ 0,5 (default 0,5), atau risiko `high` |
| Instagram risiko sedang | `botScore` tertinggi × 0,6 (dibulatkan), maks. 55 | Hanya bila tidak ada akun terindikasi bot: akun Instagram yang tidak "bersih" (risiko `medium`, `botScore` ≥ 40, atau `isLikelyBot` dengan keyakinan < 0,5) |
| Pola posting otomatis | maks(70, rata-rata skor otomatisasi akun yang ≥ 70) | Lebih dari separuh akun yang punya skor otomatisasi aktivitas (`botAssessment.score`) bernilai ≥ 70 |
| Sebagian akun berpola otomatis | 40 | Ada akun berskor otomatisasi ≥ 70, tetapi tidak lebih dari separuh |
| Aktivitas perlu diperiksa | rata-rata skor otomatisasi × 0,4 (dibulatkan) | Tidak ada akun ≥ 70, tetapi rata-rata skor otomatisasi ≥ 31 |

Tiga sinyal aktivitas saling eksklusif (paling banyak satu yang muncul), begitu pula dua sinyal Instagram. "Instagram risiko sedang" (maks. 55) dan "Aktivitas perlu diperiksa" (maks. 28) tidak pernah mencapai ambang 60 sendirian.

### Putusan

Diperiksa berurutan; aturan pertama yang cocok berlaku:

1. Indeks risiko scam ≥ 60 → **Indikasi scam / penyalahgunaan** (`scam_indication`); skor dibatasi maks. 20.
2. Indeks risiko bot ≥ 60 → **Akun tidak valid — indikasi bot** (`bot_indication`); skor dibatasi maks. 40, pengurangan tetap berlaku. Satu akun Instagram terindikasi bot sudah cukup (sinyalnya minimal 70).
3. Skor tidak tersedia → **Data belum cukup** (`insufficient_data`).
4. Skor ≥ 70 **dan** indeks scam < 30 **dan** indeks bot < 30 **dan** akun *conflicting* tidak lebih banyak dari *confirmed* → **Aman — indikasi akun valid** (`valid`).
5. Selain itu → **Perlu tinjauan analis** (`needs_review`).

Skor tidak tersedia (`null`, alasannya di `reasons`) bila salah satu berlaku:

- Tidak ada akun di graph — kecuali target email/nomor yang memiliki minimal satu platform terdaftar.
- Bobot faktor yang datanya tersedia < 40% (`MIN_COVERAGE`). Pada `trust-v5` syaratnya 50%, tetapi faktor laporan
  (bobot 25) hampir selalu tersedia. Tanpa faktor itu, username yang hanya punya akun mencakup 41% dan tetap dinilai.

Laporan yang dinilai dengan versi lama dinilai ulang dengan aturan terbaru saat dibuka di halaman laporan PDF
(`trustForPrint`), sehingga faktor yang sudah dihapus tidak muncul lagi.

Aturan 1 dan 2 tetap berlaku saat skor tidak tersedia; skor tetap kosong dan putusan mengikuti indeks risiko.

Ini heuristik transparan, bukan probabilitas terkalibrasi. "Tidak ada laporan" berarti tidak ditemukan
di sumber di atas, bukan bebas catatan kriminal; tidak ada API publik untuk catatan kriminal.
Audit log hanya menyimpan putusan, skor, dan jumlah laporan.
