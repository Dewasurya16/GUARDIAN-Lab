# Rancangan Threat Hunting APT: Domain / IP / URL

Status: implementasi v1. Tanggal: 3 Desember 2026.

## Implementasi yang tersedia

- Tab Domain/IP/URL memakai pencocokan lokal deterministik dari snapshot server yang diimpor dari workbook; file Downloads tidak dibaca saat permintaan berjalan. Snapshot memuat 461 baris diterima, 458 pasangan indikator–kelompok unik, dan satu baris dikarantina. Asal duplikat dipertahankan.
- Hasil memisahkan reputasi dari asosiasi historis kelompok, serta membedakan kecocokan langsung, hostname URL, resolusi DNS dan hash payload dari laporan URLhaus. Pencocokan host tidak diperluas menjadi atribusi seluruh layanan bersama.
- Adapter ThreatFox, URLhaus, pencarian arsip urlscan dan laporan VirusTotal menggunakan timeout, cache lima menit, batas kueri per sumber, pembatasan lima pencarian per pengguna per menit, serta status gagal parsial. Source key hanya dibaca di server. `GET /api/modules/osint` mengembalikan kesiapan sumber tanpa key.
- `OSINT_VIRUSTOTAL_ENABLED=false` merupakan default pada template. Atas permintaan pengguna, lingkungan lokal telah diaktifkan dengan `OSINT_VIRUSTOTAL_ENABLED=true`. urlscan memakai API key bila tersedia dan mendukung pencarian anonim dengan kuota terbatas bila key kosong. AbuseIPDB memakai key terpisah `ABUSEIPDB_API_KEY`; key kosong tetap dilaporkan sebagai belum dikonfigurasi. Semua sumber siap otomatis terpilih saat halaman dibuka. ThreatFox dan URLhaus tetap menggunakan `ABUSECH_AUTH_KEY`.
- Target internal, alamat terreservasi dan URL berquery/fragmen tidak dikirim ke penyedia atau AI. Normalisasi menolak kredensial URL, mempertahankan case path/query, dan menerima indikator terdefang. Tidak ada kunjungan HTTP ke target, unduhan payload, atau pengiriman scan baru.
- Panel bukti, konteks kelompok, catatan tinjauan lokal dan ekspor JSON terdefang sudah tersedia. Query/fragmen pada indikator dihilangkan dari tampilan serta ekspor. Catatan tinjauan hanya disertakan pada ekspor; tidak disimpan ke server. Kegagalan audit tidak menghapus hasil tetapi ditampilkan kepada analis.
- Konteks MITRE saat ini berupa subset terkurasi untuk Sidewinder G0121, berdasarkan halaman resmi yang diperiksa 3 Desember 2026. Kelompok lain menyediakan tautan laporan sumber dan menyatakan teknik belum dikurasi. Tidak ada sinkronisasi STIX/TAXII otomatis atau penilaian konfirmasi APT dari tag malware.

### Memperbarui snapshot

Jalankan CLI lokal sebagai operator/admin yang berwenang: `python scripts/import-apt-mapping.py "lokasi/APT Mapping.xlsx"`. Importer hanya menggunakan pustaka standar Python, membatasi ukuran arsip, menolak formula/nilai nonteks pada kolom indikator, memvalidasi jenis, mengarantina nilai tidak valid, dan menulis snapshot secara atomik ke `src/features/apt-hunting/apt-mapping.json`. Review perubahan snapshot lalu jalankan pengujian terarah sebelum memulai ulang server/deploy. Workbook asli tidak diubah.

### Verifikasi implementasi

45 pengujian terarah mencakup matcher, source adapter, route, render panel dan ekspor, serta regresi OSINT termasuk status DNS dan mode lokal. TypeScript dan lint terarah lulus. Build produksi menggunakan direktori terpisah dan `--no-lint`; lint dijalankan terpisah dengan resolver dependensi pnpm yang sudah terpasang. Uji live pasif untuk `103.159.133[.]205` pada 3 Desember 2026 berhasil menghubungi ThreatFox dan URLhaus; keduanya tidak menemukan hasil dalam cakupan saat diperiksa, sementara kecocokan historis lokal tetap menunjuk Earth Estries. Ini bukan verifikasi atribusi saat ini. Panel hasil diperiksa melalui render komponen dan pratinjau desktop; alur interaktif dalam aplikasi memerlukan sesi login analis.

Pembaruan aktivasi sumber: 66 pengujian terarah (termasuk environment/logger) lulus setelah penambahan AbuseIPDB, pencarian urlscan anonim, dan pemilihan VirusTotal. Uji live pasif pada `8.8.8.8` berhasil mendapatkan arsip urlscan, laporan VirusTotal, serta hasil pemeriksaan AbuseIPDB. Key AbuseIPDB sudah dikonfigurasi di lingkungan lokal dan adapter mengembalikan status `ok`; server pengembangan juga telah memuat ulang environment. Jangan menggunakan key abuse.ch untuk AbuseIPDB: keduanya layanan berbeda.

### Perilaku AbuseIPDB

Adapter hanya memanggil `GET /api/v2/check` dengan header `Key` dan `maxAgeInDays=90`; tidak mengirim laporan baru. Untuk IP input, alamat diperiksa langsung. Untuk domain/URL, maksimal satu IP publik dari hasil DNS diperiksa dan jumlah IP yang tercakup ditampilkan; tidak ada resolusi DNS tersembunyi bila konteks infrastruktur dimatikan. IP privat/terreservasi disaring. Jumlah laporan, skor reputasi penyedia, jumlah pelapor dan waktu laporan terakhir ditampilkan tanpa komentar mentah. Respons alamat berbeda, 401, 429 atau format tidak valid bukan hasil bersih. Laporan abuse hanya menambah alasan tinjauan, tidak mengidentifikasi APT.

### Threat hunting bertahap dan perkiraan pelaku (`staged-hunt-v1`)

Modul `src/lib/tools/apt-hunt-pipeline.ts` berjalan setelah `finishHuntReport` (opsi `includeDeepHunt`, default aktif) dan mengisi `hunt.analysis`:

1. **Indikator awal**: ringkasan kecocokan APT Mapping, reputasi dan status sumber.
2. **Pivot infrastruktur**: host dari URL dan IP publik hasil DNS (maks. 4) diperiksa ulang di ThreatFox + URLhaus dan dicocokkan ke workbook. IP privat tidak pernah dipivot; bila klasifikasi memblokir lookup keluar, tahap ini dilewati. Bukti pivot diberi awalan `pivot-N:` dan relasi `pivot_*`.
3. **Korelasi**: indeks bukti ber-ID dan kandidat per kelompok dengan **batas keyakinan**: `sedang` hanya bila ada kecocokan langsung/host URL **dan** laporan berbahaya saat ini pada indikator yang sama atau target; selain itu `rendah`. `tinggi` tidak pernah otomatis karena tidak ada sumber yang menyebut kelompok untuk indikator tersebut. Famili malware ThreatFox dicatat terpisah dan bukan identitas pelaku.
4. **Analisis AI** (bila "ringkasan AI" dipilih dan data publik): model menerima bukti sebagai data tidak tepercaya di dalam penanda acak, lalu mengusulkan hipotesis utama + alternatif, bukti yang melemahkan, celah bukti dan langkah lanjutan. Validator menghapus ID bukti yang tidak ada, menurunkan kelompok di luar kandidat menjadi `model_knowledge` (actorId null, `rendah`), menurunkan keyakinan ke batas kandidat, dan menghapus URL. Kegagalan/respons tidak valid → status `unavailable`.
5. **Perkiraan pelaku**: hipotesis AI tervalidasi bila menunjuk kandidat; jika tidak, kandidat deterministik terkuat; tanpa kandidat → "Belum dapat diatribusikan".

Keyakinan selalu kategoris (rendah/sedang/tinggi), tidak pernah persentase. Ekspor JSON menyertakan `stagedHunt`; audit mencatat actorId, keyakinan, dasar, jumlah pivot dan status AI. Pengujian: `tests/apt-hunt-pipeline.test.ts` dan render panel di `tests/apt-hunt-panel.test.ts` (offline, tanpa panggilan live ke sumber atau model).

## Tujuan

Analis memasukkan domain, IP publik, atau URL. Sistem membandingkannya dengan indikator pada APT Mapping dan memperkaya bukti melalui sumber intelijen yang diizinkan. Hasil menampilkan nama kelompok yang tercatat beserta sumber dan jenis kecocokannya. Kecocokan bukan konfirmasi pelaku, kompromi, ataupun aktivitas yang masih berlangsung.

## Temuan pada workbook

Workbook memiliki tujuh sheet: dua rekap dan lima sheet kelompok. Pemeriksaan tanggal 3 Desember 2026 menghasilkan 462 baris indikator pada sheet kelompok, termasuk tiga duplikat indikator–kelompok; jenis sebelum deduplikasi adalah 134 IP, 84 domain, 15 URL tanpa skema, 228 hash dengan panjang lazim, dan satu nilai SHA-256 tidak valid. Ada 15 URL di sheet Amaranth-Dragon yang tidak muncul pada dua sheet rekap; karena itu kedua sheet rekap saja tidak cukup sebagai sumber impor.

| Kelompok dalam workbook | IP | Domain | URL | Hash dengan panjang lazim | Perlu ditinjau |
|---|---:|---:|---:|---:|---:|
| Earth Estries (label workbook: Salt Typhoon) | 10 | 56 | 0 | 23 | 0 |
| Amaranth-Dragon (terkait ekosistem APT41) | 5 | 3 | 15 | 40 | 0 |
| TGR-STA-1030 (label workbook: UNC6619) | 12 | 12 | 0 | 11 | 0 |
| Earth Lamia | 17 | 13 | 0 | 154 | 1 |
| SideWinder (label workbook: APT-C-17) | 90 | 0 | 0 | 0 | 0 |

Angka adalah baris, bukan indikator unik. Misalnya, `103.159.133[.]205` tercatat untuk Earth Estries pada sheet kelompok dan juga dibahas dalam [laporan Trend Micro](https://www.trendaisecurity.com/es-es/resources-insights/trendai-security-blog/earth-estries). Ini adalah contoh bukti historis, bukan penetapan pemilik IP saat ini. Sheet `Earth Lamia (China-nexus)` sel B70 berlabel SHA-256 tetapi berisi 59 karakter, sehingga harus dikarantina. URL sheet Amaranth tidak mempunyai skema; huruf besar/kecil pada path dan query harus dipertahankan. Beberapa URL menggunakan layanan berbagi umum, sehingga host layanan bersama tidak boleh disimpulkan sebagai infrastruktur APT.

Nama dan alias workbook adalah klaim sumber lokal. Simpan label mentah serta sumber hubungan alias terpisah; jangan otomatis menyamakan kelompok hanya karena label `aka`. Misalnya [Check Point](https://research.checkpoint.com/2026/9th-february-threat-intelligence-report/) menyatakan Amaranth-Dragon *terkait* APT41; [Unit 42](https://unit42.paloaltonetworks.com/shadow-campaigns-uncovering-global-espionage/) menyebut TGR-STA-1030 sebagai klaster sementara yang juga dilacak sebagai UNC6619. Jangan menyatakan keduanya sebagai identitas yang dipastikan.

## Alur pengguna dan rancangan tampilan

1. Tab default **Domain / IP / URL** mempertahankan input yang sudah ada, mendeteksi jenis indikator, dan menampilkan tombol **Mulai threat hunting**. Pilihan sumber menampilkan apakah tersedia, perlu key, atau belum dikonfigurasi. Pemeriksaan default pasif; tidak mengunjungi target dan tidak mengirim URL ke layanan pemindaian aktif.
2. Proses menampilkan status per sumber: selesai, tidak ditemukan, dilewati, batas kuota, atau gagal; pencocokan lokal tetap dapat selesai saat penyedia eksternal gagal.
3. Ringkasan menampilkan target yang aman/terdefang, klasifikasi, waktu pemeriksaan, serta dua hasil terpisah: **reputasi indikator** dan **kaitan kelompok**. Hasil lokal yang cocok menampilkan **Kecocokan historis pada APT Mapping — perlu verifikasi**, nama kelompok, indikator yang cocok, sheet/sel, dan alasan. Jika tak cocok: **Tidak ada kecocokan pada sumber yang diperiksa**, bukan aman.
4. Panel bukti menampilkan setiap sumber, jenis kecocokan, waktu observasi asli bila tersedia, waktu pengambilan, status, tautan sumber, dan kualitas/keterbatasan. Indikator yang diturunkan dari DNS dicatat terpisah dari input serta waktu resolusinya. Sumber yang menyalin feed yang sama tidak dihitung sebagai konfirmasi independen.
5. Panel **Konteks kelompok** menampilkan nama, alias sesuai sumber, deskripsi, dan teknik ATT&CK yang memiliki relasi terdokumentasi. TTP yang hanya dimiliki kelompok ditandai konteks; tidak boleh disebut teramati pada insiden hanya dari IOC.
6. Analis dapat membuka bukti, menandai tinjauan, dan mengekspor laporan terdefang. Pemblokiran atau penyimpanan ke insiden melalui alur persetujuan yang telah ada, tidak otomatis.

Contoh hasil yang diharapkan:

```text
TARGET         103.159.133[.]205                 IP publik
REPUTASI       Menunggu hasil sumber
KAITAN APT     Earth Estries — kecocokan historis lokal
BUKTI          APT Mapping · Earth Estries · B5 · IP sama persis
KETERBATASAN   Waktu pengamatan indikator pada workbook tidak tersedia;
               IP dapat berpindah pemilik. Verifikasi konteks dan tanggal.
TINDAKAN       Lihat bukti   Buka laporan sumber   Ekspor laporan
```

Contoh bersifat ilustrasi dari isi workbook; pemeriksaan sumber langsung atas target tersebut belum dijalankan. Jika beberapa kelompok cocok, tampilkan semuanya dengan bukti masing-masing. Jangan gunakan skor 0–100 atau persentase kepastian tanpa kalibrasi.

## Sumber yang diusulkan

| Sumber | Kegunaan | Akses dan batasan | Peran dalam atribusi |
|---|---|---|---|
| APT Mapping lokal | Kecocokan IOC–kelompok dari lima sheet | Gratis secara operasional; tanggal/sumber asli per baris tidak tersedia | Klaim historis dari workbook, perlu validasi independen |
| [MITRE ATT&CK STIX](https://attack.mitre.org/resources/attack-data-and-tools/) | Referensi kelompok, alias, teknik dan relasi | Data tersedia publik; simpan versi dan tanggal pembaruan | Konteks TTP, bukan feed otomatis pemetaan seluruh IOC |
| [ThreatFox Community API](https://threatfox.abuse.ch/api/) | Cari IOC, malware, tag, referensi | Auth-Key diperlukan; fair use dan pembatasan penggunaan komersial berlaku | Hanya tampilkan kelompok jika sumber memberi hubungan eksplisit yang dapat ditelusuri |
| [URLhaus Community API](https://urlhaus.abuse.ch/api/) | Reputasi malware URL/host dan payload | Auth-Key diperlukan; fair use, penggunaan komersial dapat memerlukan layanan berbayar | Bukti malware; tag/famili saja bukan identitas APT |
| [urlscan.io Search API](https://docs.urlscan.io/pages/api-intro) | Cari hasil pemindaian yang sudah ada untuk domain/IP/URL | Kuota berbeda per akun; cakupan hasil bergantung paket | Bukti observasi infrastruktur, bukan atribusi dengan sendirinya |
| DNS/RDAP | Resolusi dan konteks registrasi | DNS adalah observasi saat itu; RDAP bergantung registri | Hubungan infrastruktur saja, bukan atribusi |
| [AbuseIPDB Check API](https://docs.abuseipdb.com/#check-endpoint) | Jumlah laporan penyalahgunaan IP dan skor reputasi penyedia dalam 90 hari | API key terpisah; kuota mengikuti paket akun; hanya lookup, tanpa submit laporan | Indikasi reputasi IP; tidak menetapkan identitas APT |
| [VirusTotal Public API](https://docs.virustotal.com/docs/difference-public-private) | Reputasi tambahan jika berlisensi | Public API diperuntukkan nonkomersial/akademik; penggunaan pemerintah tercantum pada private API | Opsional hanya setelah hak penggunaan dikonfirmasi; reputasi bukan atribusi |

Ketersediaan gratis, kuota, redistribusi, dan hak penggunaan institusi diverifikasi saat konfigurasi; jangan berasumsi semua API gratis cocok untuk instansi. Gunakan pencarian pasif urlscan secara default. [Pengiriman scan](https://docs.urlscan.io/pages/api-best-practices) dapat membocorkan URL atau data pribadi; lakukan hanya melalui tindakan eksplisit dan pengaturan visibilitas yang sesuai.

## Impor dan pencocokan

- Impor seluruh sheet kelompok secara eksplisit. Pertahankan sheet, sel, nilai mentah, jenis, label kelompok, versi workbook (hash file), serta waktu impor. Rekap digunakan untuk rekonsiliasi, bukan sumber tunggal. Simpan semua asal pada indikator duplikat; jangan menimpa hubungan banyak-ke-banyak.
- Refang hanya di memori untuk parsing dan kueri terkontrol; tampilkan indikator berbahaya sebagai teks terdefang tanpa tautan aktif. Klasifikasi tipe dengan validator IP, IDNA/domain, URL, dan hash yang ketat. Nilai tidak valid dikarantina dengan alasan dan sel asal. Jangan memodifikasi workbook asli.
- IP dibandingkan setelah normalisasi alamat; domain dibandingkan per hostname utuh, lowercase, IDNA dan titik akhir normal. Exact match tidak melebar otomatis ke parent/subdomain, CDN, shared hosting, ASN, atau IP hasil DNS. Hubungan itu ditampilkan sebagai konteks terpisah.
- URL: pertahankan path dan query dengan case aslinya. Cocok tepat hanya jika skema, host, port, path dan query sesuai setelah normalisasi aman. Karena URL sumber tanpa skema, kesamaan host+path+query ditampilkan sebagai **kecocokan URL tanpa skema**, dengan skema tidak diketahui; tidak memilih HTTP atau HTTPS. URL yang berbagi host tidak dianggap identik. Jangan membuang atau mengurutkan query secara diam-diam.
- Sebelum mengirim indikator ke penyedia, terapkan klasifikasi dan SSRF guard; data internal/sensitif tidak dikirim keluar. Batasi ukuran input/impor, validasi tipe, pembatasan akses dan log audit tanpa key, password atau query URL sensitif.
- Deduplicasi klaim berdasarkan identitas asli feed, bukan hanya nama penyedia. Simpan waktu observed/first-seen/last-seen jika disediakan dan bedakan dari waktu impor/pemeriksaan. Data tanpa tanggal diberi status **waktu observasi tidak diketahui**.

## Tingkat bukti dan keputusan

Gunakan label kategoris yang menjelaskan fakta, bukan probabilitas:

1. **Kecocokan historis lokal**: exact IP/domain, URL tepat, atau kecocokan URL tanpa skema pada workbook; catat jenisnya. Ini bukti bahwa workbook membuat klaim, bukan bukti independen atau keberadaan ancaman sekarang.
2. **Kaitan didukung sumber eksternal**: sumber independen secara eksplisit mengaitkan indikator yang sama dengan kelompok yang sama dan waktu/konteksnya relevan. Lampirkan sumber asli dan tanggal; jika sumber berasal dari feed yang sama, jangan sebut independen.
3. **Hubungan tidak langsung**: indikator terkait melalui resolusi DNS, hash payload, atau infrastruktur lain yang terdokumentasi; tampilkan mata rantai dan batas waktu. Hubungan IP bersama, tag malware, atau TTP umum sendiri tidak cukup untuk menamai APT sebagai pelaku.
4. **Belum ada kaitan / tidak dapat dinilai**: tidak ada bukti yang memenuhi syarat atau sumber penting gagal. Daftar hasil kosong tidak berarti indikator aman.

Penetapan akhir tetap keputusan analis. Jika sumber bertentangan, pertahankan seluruh klaim dan tampilkan pertentangan; tidak memilih satu secara otomatis. Laporan membedakan reputasi, asosiasi historis, waktu, dan kualitas sumber.

## Integrasi teknis yang direncanakan

- UI: perluas `OsintWorkspace` dan kartu hasil; jangan mengubah default Domain/IP/URL atau mengembalikan kalkulator manual.
- API: perluas `POST /api/modules/osint` dengan hasil `aptMatches`, `evidence`, dan `sourceStatus`; pertahankan struktur hasil lama selama migrasi. Pastikan hasil pencocokan lokal diproses sebelum sumber eksternal dan gagal parsial tidak menggagalkan seluruh pencarian.
- Modul baru: normalisasi IOC, importer versioned, penyimpanan relasi IOC–aktor–bukti, adapter sumber, dan korelator deterministik. Lakukan pekerjaan jaringan paralel dengan timeout, cache dan kuota per sumber. Import dijalankan oleh admin secara terkontrol; tidak membaca file Downloads pada setiap permintaan.
- Pertahankan target URL asli secara aman untuk pencocokan URL: alur sekarang meneruskan `normalizedDomain` ke enrichment sehingga path tidak digunakan. Pemisahan host/URL ini perlu dirancang pada API dan tidak mengubah validasi keamanan yang ada.
- AI opsional hanya merangkum bukti terstruktur dan keterbatasan; tidak boleh menciptakan aktor, referensi, tanggal, atau mengubah hasil korelasi deterministik.

## Penerimaan dan pengujian

1. Impor mencakup 15 URL tanpa skema, mencegah duplikasi sheet rekap, mempertahankan 3 duplikat sebagai asal terpisah, dan mengarantina hash B70.
2. IP yang tercantum menampilkan kelompok serta sel asal; indikator yang tidak tercantum menampilkan tidak ada kecocokan. Uji juga konflik banyak kelompok dan data tanpa tanggal.
3. Perbedaan huruf besar/kecil path, query URL, subdomain, dan hostname layanan bersama tidak menghasilkan exact match palsu; URL tanpa skema diberi label khusus.
4. Sumber 401/429/timeout/tidak dikonfigurasi ditampilkan sebagai kegagalan atau tidak tersedia, bukan bersih; hasil lokal tetap terlihat. Sumber berulang dari feed sama tidak dihitung independen.
5. Data sensitif tidak keluar; SSRF dan validasi tetap berlaku; log/ekspor tidak membocorkan key atau query sensitif.
6. UI dapat digunakan melalui keyboard dan layar kecil; ekspor mencantumkan versi workbook, sumber, status, jenis hubungan, waktu dan batasan. Uji pencocokan dengan fixture sintetis dan beberapa baris workbook yang disetujui.
