# Analisis akun sosial, pemeriksaan sumber, dan skor otomatisasi

## Alur

1. Maigret dan Sherlock mencari username secara paralel, masing-masing maksimal 100 situs.
2. URL akun yang sama digabung menjadi **satu node profil** dengan tautan dan semua sumber asli. Node tautan terpisah dihapus. Kategori tampilan menggunakan “Akun media sosial”; kecocokan username tetap bukan bukti kepemilikan.
3. Server memeriksa URL profil dan mengambil metrik aktivitas dari API publik yang didukung. Hasil yang terbukti kosong/tidak ditemukan dihapus dari kartu dan graph sebelum AI dipanggil.
4. AI menilai graph serta jumlah posting/aktivitas, tanggal pembuatan akun, frekuensi, dan variasi interval posting. Penggabungan dan pemeriksaan sumber publik tetap berjalan saat AI dimatikan; skor dihitung dari metrik yang cukup. Pengambilan metrik penyedia diatur terpisah melalui pilihan includeSocialProviders.

Integrasi dan analisis khusus Bluesky sudah dihapus. Akun Bluesky masih dapat menjadi temuan scanner biasa tanpa pemanggilan API atau analisis khusus Bluesky.

Instagram/X juga diperiksa langsung berdasarkan input handle yang valid agar status `Unknown`/WAF dari scanner tidak menghilangkan kesempatan memperoleh metrik melalui penyedia. Kandidat langsung hanya masuk graph setelah profil dikonfirmasi API; kegagalan API tidak menambahkan akun fiktif. Key hilang tetap muncul sebagai status sumber tanpa request keluar. Akun yang sudah ditemukan scanner memakai node yang sama, tanpa duplikasi.

## Pemeriksaan halaman

HTTP 404/410, respons kosong, HTML dengan badan kosong tanpa konten media/aplikasi, dan judul/heading halaman yang jelas menyatakan profil tidak ada menyebabkan penghapusan. Frasa di bio atau posting tidak cukup untuk menghapus akun.

HTTP 403/429/5xx, CAPTCHA, halaman login, shell JavaScript, respons terlalu besar, DNS gagal, dan timeout menghasilkan status `unverified`. Akun tersebut dipertahankan karena kegagalan akses tidak membuktikan bahwa halaman kosong. Belum ada rendering browser atau pemeriksaan konten setelah login; beberapa soft-404 yang hanya terlihat setelah JavaScript berjalan belum dapat dikenali.

`filtering` mencatat profil diperiksa, dihapus, belum terkonfirmasi dan belum diperiksa akibat tenggat. Statistik `aggregation` khusus penggabungan scanner sebelum penyaringan, sehingga penghapusan halaman tidak disamakan dengan penghapusan duplikat.

Pemeriksaan publik berlangsung maksimal 20 detik bersama, atau 55 detik bila penyedia Instagram/X dikonfigurasi dan pengambilan metrik penyedia aktif, dengan maksimal 20 pekerja. Request halaman publik dibatasi 3,5–4,5 detik, respons 1 MB, dan maksimal dua pengalihan pada situs yang sama. Request penyedia tepercaya dibatasi 2 MB dan tidak mengikuti redirect. Halaman login/homepage/cross-site tidak diikuti. Sisa antrean tetap `unverified` saat tenggat berakhir. Batas endpoint dan klien kini 240 detik (scanner 110, pemeriksaan/penyedia hingga 55, AI 35 detik, ditambah overhead dan penghentian run).

Transport memvalidasi DNS lalu memasang IP hasil validasi pada socket HTTP/TLS. Host internal, IP privat/reserved, userinfo, port nonstandar dan redirect berbahaya ditolak. Cookie/kredensial aplikasi tidak diteruskan. Setiap pengalihan divalidasi ulang. Halaman mentah tidak disimpan atau dikirim ke AI.

## Data aktivitas yang tersedia

| Sumber | Data | Batas |
| --- | --- | --- |
| Instagram via Apify | Jumlah posting, tanggal bergabung dari About, waktu posting asli | Dua Actor resmi: profil dan posting. Maksimal 50 posting, tanpa pinned post/duplikat/penulis lain. Presisi tanggal bergabung biasanya bulan. Token, kredit dan paket yang mendukung About diperlukan. |
| X via TwitterAPI.io | `createdAt`, `statusesCount`, waktu tweet asli | Maksimal 3 halaman/60 tweet, termasuk balasan, tanpa retweet/ID duplikat/penulis lain. API key dan kredit penyedia diperlukan. |
| Mastodon: mastodon.social, mastodon.cloud, mastodon.xyz, mas.to, fosstodon.org | `created_at`, `statuses_count`, waktu status asli publik | Maksimal 40 status, tanpa boost, duplikat atau penulis lain. Server dapat membatasi akses atau membulatkan tanggal pembuatan. |
| GitHub | `created_at`, waktu event publik milik akun | Maksimal 100 event. **Event bukan posting media sosial**; jumlah repositori tidak digunakan sebagai jumlah posting dan total posting tetap null. |
| Platform lainnya | Pemeriksaan halaman profil | Tidak mengarang total posting, umur atau jadwal jika API/data publik belum tersedia. Skor belum tersedia. |

Sherlock memprioritaskan beberapa server Mastodon di antara maksimal 100 situs agar temuan dapat memperoleh metrik publik. Mastodon/GitHub tidak memerlukan key baru. Instagram/X memakai penyedia di atas; Facebook dan platform yang belum didukung tetap ditelusuri tetapi belum memperoleh skor aktivitas.

## Konfigurasi Instagram dan X

Tambahkan ke `.env.local` di root proyek, lalu restart server:

```dotenv
APIFY_API_TOKEN=
APIFY_MAX_TOTAL_CHARGE_USD=0.05
TWITTERAPI_IO_API_KEY=
```

Key hanya digunakan di server, tidak memakai awalan `NEXT_PUBLIC_`, tidak dimasukkan ke URL, dan tidak diteruskan ke AI/audit. Alias `APIFY_TOKEN` dan `TWITTERAPI_IO_KEY` juga diterima. Nilai cap Apify harus lebih dari nol hingga maksimal USD 1 per Actor; nilai tidak valid memakai default USD 0,05. Hasil/status sumber menjelaskan key hilang, kredit/kuota, akses terbatas, privat atau kegagalan format. Tidak ada fallback kredensial dari browser.

Apify memakai `apify/instagram-profile-scraper` dengan `usernames` dan `includeAboutSection=true`, serta `apify/instagram-post-scraper` dengan `username`, `resultsLimit=50`, `skipPinnedPosts=true` dan `dataDetailLevel=basicData`. Kedua run dimulai paralel, masing-masing timeout server Apify 45 detik, cap biaya default USD 0,05 dan tanpa restart otomatis. Maksimal dua akun per platform per pencarian, sehingga maksimal empat run Apify (default total cap USD 0,20). Penghentian/batas biaya mengikuti mekanisme Apify; cap tidak berarti seluruh data selalu berhasil diperoleh.

Run ditunggu paling lama 40 detik; dataset run selesai atau timeout dapat menghasilkan data parsial. Run yang masih aktif dicoba di-abort dengan tenggat 2 detik ketika proses selesai/gagal/dibatalkan. Jika respons start terputus sebelum ID run diterima, server tidak dapat mengirim abort berdasarkan ID; timeout dan cap pada Apify tetap berlaku. Dataset dan run tersimpan pada akun Apify sesuai kebijakan retensi penyedia; aplikasi tidak membuat salinan berkas lokal atau meneruskan caption/kontak ke AI. Profil privat tidak menghasilkan sampel posting untuk analisis.

Tanggal About Instagram dapat memerlukan paket berbayar dan belum tentu tersedia pada semua akun. Bila tidak tersedia, umur tidak ditebak dari posting tertua. Skor hanya dihitung jika cakupan parameter lain memenuhi syarat minimal 80%. Tanggal yang hanya diketahui bulan ditampilkan sebagai bulan/tahun dan umur perkiraan.

TwitterAPI.io dipanggil dengan header `X-API-Key`. `GET /twitter/user/info?userName=...` mengonfirmasi username dan ID, kemudian `GET /twitter/user/last_tweets?userId=...&includeReplies=true` mengambil maksimal tiga halaman. Cursor selalu di-encode sebagai parameter dan dihentikan bila berulang. Flag akun privat/suspended tidak disamakan dengan bukti bot; hanya respons eksplisit `status:error` dan `msg:user not found` dianggap tidak ditemukan. Kegagalan tweet tidak membuang metadata profil yang valid.

Respons penyedia divalidasi, handle/ID penulis harus cocok dengan akun yang ditelusuri, lalu hanya metrik dan timestamp dipertahankan. Label `isAutomated`/verifikasi penyedia tidak dijadikan keputusan AI otomatis. Hasil lengkap dapat dipakai ulang dalam cache proses maksimal 200 akun selama 5 menit untuk mengurangi pengambilan ulang dan penggunaan kredit. Kegagalan/key hilang tidak dicache. Penyedia ini dapat menggunakan kredit/biaya sesuai paket akun; aplikasi tidak menjamin keduanya gratis.

Adapter penyedia: [social-provider-activity.ts](../../src/lib/tools/social-provider-activity.ts). Skor hanya berlaku untuk sampel posting sosial; platform tanpa metrik cukup tetap menampilkan alasan data belum cukup.

Metrik tersimpan pada `IdentityNode.activity`: sumber/URL/waktu pemeriksaan, tanggal pembuatan, umur hari, total posting jika ada, jenis sampel (posting/event), ukuran sampel, rentang jam, frekuensi per hari, median interval menit, koefisien variasi interval dan daftar waktu. Frekuensi dihitung dari `(n-1) / rentang hari`, bukan menganggap halaman terakhir sebagai seluruh riwayat. Waktu invalid, masa depan atau sebelum pembuatan akun tidak digunakan. ID duplikat disaring sebelum perhitungan; timestamp identik dari posting berbeda tetap dihitung.

## Skor otomatisasi berbobot (heuristic-v1)

Endpoint menghitung `IdentityNode.botAssessment` setelah pengambilan metrik publik dan sebelum AI dipanggil. Skor tidak bergantung pada AI dan tidak dipindahkan antar akun. Graph, daftar pilihan akun, panel hasil, kalkulator manual, dan ekspor JSON menggunakan rumus yang sama.

| Parameter | Bobot | Skor parameter (0–100) |
| --- | ---: | --- |
| Usia akun | 10% | clamp(100 × (1 − usia hari / 365), 0, 100) |
| Frekuensi posting | 30% | clamp(posting per hari, 0, 100) |
| Keteraturan waktu | 40% | clamp(100 × (1 − CV interval), 0, 100) |
| Konten berulang | 20% | posting duplikat setelah kemunculan pertama ÷ ukuran sampel × 100 |

Skor akhir = pembulatan Σ(skor parameter × bobot) / Σ(bobot tersedia). Data kosong tidak dianggap nol. Minimal 20 posting asli, rentang 24 jam, cakupan bobot 80%; frekuensi dan CV wajib tersedia. Event GitHub tidak memenuhi syarat posting sosial. Total posting sepanjang umur akun hanya konteks, tidak diberi bobot terpisah agar tidak menggandakan sinyal frekuensi.

0–30 = indikasi otomatisasi rendah; 31–69 = perlu pemeriksaan lanjutan; 70–100 = indikasi otomatisasi tinggi. Syarat tidak terpenuhi menghasilkan skor null serta alasan spesifik. Cakupan adalah kelengkapan bobot, bukan tingkat keyakinan statistik. Rumus, bobot, dan ambang ini merupakan rancangan produk yang belum dikalibrasi pada dataset berlabel atau per platform, bukan probabilitas bot atau verifikasi manusia.

Teks tweet/caption Instagram diproses sementara untuk pencocokan duplikat persis setelah normalisasi Unicode NFKC, huruf kecil, dan spasi. Hanya posting milik akun, ID unik, dan timestamp valid dalam sampel terpilih yang dibandingkan. Persentase duplikat tersedia hanya jika teks seluruh posting dari sampel timestamp yang sama lengkap dan tidak kosong. Gambar atau kemiripan makna tidak dibandingkan; data hilang tidak dianggap unik. Teks mentah tidak disimpan dalam laporan, audit, cache hasil, atau dikirim ke AI. Hanya persentase dan ukuran sampel yang dipertahankan. Mastodon yang belum menyediakan teks terolah tetap memakai cakupan metrik tersedia.

## Alur antarmuka

Tab **Akun sosial & skor bot** menerima username (awalan @ dibuang), menelusuri sumber, lalu menampilkan jumlah akun, jumlah yang memiliki skor, dan jumlah yang belum cukup data. Pilih akun atau filter hasil untuk melihat indikator skor, kontribusi poin, metrik, status penyedia, sumber, waktu pengamatan, dan batasan. Laporan per akun dapat diunduh sebagai JSON. Hasil kosong, kegagalan sumber, dan loading memiliki status tersendiri. Tab **Kalkulator parameter manual** memakai rumus yang sama dengan label input analis; mengubah input menghapus hasil lama sampai perhitungan dijalankan lagi.

`includeSocialProviders` memisahkan pengambilan metrik Instagram/X dari `includeAi`. UI mengirim kedua pilihan secara eksplisit dan menjelaskan penggunaan kredit penyedia. Untuk klien lama yang tidak mengirim pilihan baru, perilaku sebelumnya dipertahankan: penyedia mengikuti `includeAi`. Mastodon/GitHub tetap diperiksa melalui API publik. AI opsional melengkapi tinjauan bukti, ringkasan, dan sitasi; angka prediksi AI lama pada `accountAnalyses` dipertahankan untuk kompatibilitas respons namun tidak ditampilkan sebagai skor resmi. Kegagalan AI tidak menghapus `botAssessment`.

## Verifikasi

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run lint

# Opsional: API publik dan AI nyata memakai konfigurasi server yang tersedia
$env:RUN_ACCOUNT_SMOKE='1'
npm.cmd test -- tests/account-activity.test.ts -t 'real services'
```

Sumber API: [Apify Profile Scraper](https://apify.com/apify/instagram-profile-scraper), [input Post Scraper](https://apify.com/apify/instagram-post-scraper/input-schema), [run Actor](https://docs.apify.com/api/v2/actors-runs-post), [profil TwitterAPI.io](https://docs.twitterapi.io/api-reference/endpoint/get_user_by_username), [tweet TwitterAPI.io](https://docs.twitterapi.io/api-reference/endpoint/get_user_last_tweets), [akun dan status Mastodon](https://docs.joinmastodon.org/methods/accounts/), [field akun Mastodon](https://docs.joinmastodon.org/entities/Account/), [event publik GitHub](https://docs.github.com/en/rest/activity/events).
