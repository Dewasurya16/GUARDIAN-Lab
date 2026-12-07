# Profil target dan laporan PDF (Identity OSINT)

Melengkapi [identity-osint.md](identity-osint.md). Berlaku untuk pencarian username, email, dan nomor telepon.

## Tujuan

Setelah pencarian selesai, analis mendapat:

1. **Panel "Profil target"** di halaman modul: ringkasan data yang ditemukan, temuan utama, dan rekomendasi.
2. **Laporan PDF** ukuran A4 yang memvisualkan skor, indeks risiko, akun, kontak, lokasi bisnis, dan peta hubungan.

## Profil (`src/features/identity-osint/profile.ts`)

`buildIdentityProfile(report)` adalah fungsi murni (tanpa jaringan, bisa dipakai server dan browser). Semua nilai
diambil dari graph yang sudah ada; tidak ada yang ditebak, dan setiap nilai menyimpan asal sumbernya.

| Bagian | Sumber data |
| --- | --- |
| Nama | metadata user-scanner (`name`, `fullname`, `full_name`, `display_name`) dan nama tampilan Bot Detector Instagram |
| Username | target (bila username), username dari user-scanner, node `username` hasil perluasan |
| Lokasi | metadata `location`/`country`/`city`, alamat listing Google Maps |
| Organisasi | metadata `company`/`organization`, nama listing Google Maps |
| Email | node `email` dan target email, dengan catatan: dilaporkan, email sekali pakai, domain tanpa MX |
| Nomor telepon | node nomor (bukan metadata) dan target nomor, dengan negara/jenis nomor |
| Akun | setiap profil dengan kekuatan bukti: **dikuatkan sumber**, **hanya kecocokan username**, atau **belum terverifikasi** |
| Kategori platform | pengelompokan sederhana berdasarkan nama situs/URL (media sosial, developer, profesional, dan lain-lain) |
| Temuan utama | sinyal risiko scam/bot, pengurangan skor, konsistensi nama, jejak registrasi, listing bisnis |
| Rekomendasi | tindakan sesuai klasifikasi (aman, bot, scam, perlu tinjauan, data belum cukup) |

Nilai yang sama digabung tanpa membedakan huruf besar/kecil dan dihitung jumlah kemunculannya. Nilai dari akun yang
hanya cocok pada username tetap ditampilkan, dengan peringatan bahwa akun itu bisa milik orang lain.

## Laporan PDF

- Tombol **"Buat laporan PDF"** pada panel profil menyimpan laporan ke `sessionStorage`
  (`guardian:identity-profile-report`) lalu membuka `/report/identity` di tab baru.
- Halaman `/report/identity` berada di luar `/dashboard` agar bingkai SOC tidak ikut tercetak. Halaman memeriksa sesi
  analis yang sama dengan dashboard (tanpa sesi → `/login`).
- Tombol **"Unduh PDF"** membuat laporan resmi GUARDIANS (`src/lib/reports/identity-pdf.ts`, kop dan format yang sama
  dengan laporan modul lain). Tombol **"Kirim PDF ke Email Saya"** melampirkan file yang sama. Nama berkas:
  `GUARDIANS-Profil-OSINT-<target>-<tanggal>.pdf`. Peta hubungan grafis di halaman pratinjau tampil sebagai tabel
  "Hubungan Antar Temuan" di PDF. (Diubah 2026-12-06; sebelumnya dialog cetak browser.)
- Laporan dibuat sepenuhnya di browser. Data tidak dikirim ulang ke server dan tidak disimpan permanen; menutup tab
  menghapusnya.
- Laporan yang dinilai dengan versi aturan lama (sebelum trust-v6) dinilai ulang dengan aturan terbaru saat laporan dibuka, sehingga faktor yang sudah dihapus tidak tercetak.

### Isi laporan

1. Sampul: target, jenis input, klasifikasi, waktu pemeriksaan, analis, versi metode.
2. Skor verifikasi (gauge), risiko scam dan risiko bot (meter dengan ambang 30 dan 60), enam angka ringkas.
3. Ringkasan profil, temuan utama, rekomendasi.
4. Rincian penilaian: bar tiap faktor, tabel pengurangan skor, tabel sinyal risiko.
5. Akun: bar kekuatan bukti, kategori platform, dan semua akun unik yang tersimpan, termasuk kandidat yang diberi label belum terverifikasi.
6. Profil dan bukti AI bila tersedia, hasil Apify Bot Detector (termasuk kegagalan atau data tanpa skor), metrik aktivitas, kontak, jejak registrasi, lokasi umum yang dipublikasikan, listing bisnis Google Maps, dan laporan penyalahgunaan.
7. Peta hubungan: target di tengah, maksimal 28 temuan paling relevan (laporan, kontak, lokasi, akun yang dikuatkan
   sumber, platform terdaftar). Hanya hubungan langsung yang digambar.
8. Sumber data beserta statusnya, metode, dan batasan.

### Aturan visual

- Warna status (hijau/kuning/oranye/merah) selalu disertai ikon dan teks, tidak pernah warna saja.
- Palet kategori (biru, oranye, aqua, kuning, magenta) sudah diperiksa untuk pembaca buta warna; setiap warna
  didampingi legenda atau label langsung.
- Teks hasil scraping ditampilkan sebagai teks biasa. Tautan hanya dibuat untuk URL `http(s)`.
- Bagian mengalir antarhalaman; kartu, baris tabel, dan peta tidak terpotong di tengah.

## Pengujian

- `tests/identity-profile.test.ts`: agregasi profil.
- `tests/identity-report.test.ts`: render laporan, kasus bot, teks berbahaya, laporan minimal.
  `REPORT_PREVIEW_DIR=.data/report-preview` menulis berkas HTML contoh untuk pemeriksaan visual.

## Batasan

- PDF memakai dialog cetak browser; tidak ada pembuatan PDF di server, sehingga bot Telegram dan Nara belum dapat
  mengirim berkas PDF.
- Peta hubungan adalah ringkasan 28 node. Tabel hasil dicetak lintas halaman tanpa batas 40 akun; jumlah hasil tetap mengikuti cakupan sumber yang benar-benar diperiksa.
- Kota/wilayah dari profil dan detail alamat yang dipublikasikan bisnis tidak dianggap sebagai lokasi pribadi atau lokasi saat ini.
- Laporan memuat data pribadi. Simpan dan bagikan sesuai kebijakan instansi.
