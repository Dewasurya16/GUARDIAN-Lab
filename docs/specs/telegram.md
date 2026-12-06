# GuardianLabBot

Menu bot mengikuti landing page: **Ruang Komando SOC** (ringkasan SOC, ringkasan keamanan AI 7 hari,
log audit) lalu delapan modul dengan urutan yang sama dengan landing page. Keluaran tiap modul berupa
teks di chat (paling banyak satu pesan Telegram), diringkas dari hasil yang sama dengan aplikasi web.
Fitur berjalan sebagai akun aplikasi yang tertaut dengan peran aplikasinya (`user_profiles.role`).
Modul yang memiliki alat MCP berjalan lewat alat MCP GUARDIAN yang sama dengan asisten suara (satu
kebijakan, batas laju, dan audit); QR dan Data Breach memakai fungsi yang sama dengan route web-nya,
sehingga batas laju, riwayat scan, dan audit dihitung bersama aplikasi web.
Fitur yang masih simulasi di aplikasi tetap simulasi; bot tidak membuatnya menjadi layanan live.

Pesan bebas dijawab AI Aivene menggunakan model `hosted/deepseek-v4.1-flash-1017`.
Sapaan dan pertanyaan umum mendapat balasan percakapan; permintaan pemeriksaan diarahkan
ke modul yang sesuai. AI tidak menjalankan tindakan otomatis, menyetujui HITL, atau mengklaim
hasil scan. Menu tetap berfungsi dengan pencocokan kata bila Aivene tidak tersedia. Teks percakapan
dikirim ke API Aivene tanpa perlu login bot; kode login, kata sandi, token dan ID akun tidak
disertakan oleh aplikasi ke dalam permintaan AI. Foto dan file tidak pernah dikirim ke AI.
Kunci hanya dibaca di server. Router AI modul aplikasi lain tetap terpisah.

## Ruang Komando SOC

Tombol **Ruang Komando SOC** pada menu utama membuka submenu (`menu:soc`). Semua menu hanya
membaca dan langsung dijalankan saat tombol ditekan (tanpa input):

1. **Ringkasan SOC** (`feature:overview`, alat `soc_overview`).
2. **Ringkasan Keamanan AI (7 hari)** (`feature:briefing`, alat `soc_ai_briefing`).
3. **Log Audit** (`feature:audit`, `audit_logs_search`): 5 catatan terbaru, khusus Admin SOC.
   Analis mendapat balasan "Fitur ini hanya untuk Admin SOC."

Bila peran akun tidak dapat dibaca, bot memakai peran analis.

## Modul (urutan landing page)

| Tombol | Input di chat | Keluaran | Jalur |
|---|---|---|---|
| OSINT Identitas (`osint_identity`) | username, opsional email dan nomor (maks. satu per jenis), dipisah koma/baris | ringkasan, skor verifikasi, estimasi lokasi, file graph HTML | `runIdentityAnalysis`, di latar belakang |
| Phising & Email Detector (`phishing`) | URL, domain, IP, alamat email; email mentah ditempel; file `.eml`/`.txt` ≤ 100 KB | risiko + verdict, typosquatting, umur domain, Reply-To/Return-Path, SPF/DKIM/DMARC, pola isi (OTP, mendesak), faktor skor | alat `phishing_analyze` (`url` atau `raw_email`) |
| QR Phising & QRIS (`qr`) | foto QR, gambar QR sebagai file ≤ 5 MB, atau isi QR (tautan, payload QRIS) | tautan: tujuan akhir, redirect, umur domain, sumber reputasi, temuan; QRIS: merchant, kota, NMID, jenis, nominal, checksum; Wi-Fi/SMS/kontak/skema aplikasi dijelaskan tanpa dibuka | `checkQrLink` (sama dengan `/api/modules/qr-phising`) |
| Malware & File Scan (`malware`) | SHA-256 | verdict, VirusTotal, MalwareBazaar, ThreatFox | alat `malware_hash_lookup` |
| Web Security Scan (`web`) | URL | grade, skor, HTTP→HTTPS, TLS dan masa berlaku, CAA, header gagal, 5 temuan teratas | alat `web_security_scan` (pasif) |
| OS Hardening Audit (`hardening`) | konfigurasi ditempel atau file teks ≤ 100 KB (UTF-8/UTF-16, mis. ekspor `secedit`) | skor CIS, risiko, kontrol gagal + perbaikan, CVE | alat `os_hardening_audit`; Linux/Windows, host, dan versi OS dibaca otomatis |
| Data Breach (`breach`) | domain instansi; `demo` untuk contoh | jumlah akun per tingkat, akun **disamarkan** (`ad•••@instansi.go.id`), sumber, tindakan, kesimpulan | `searchDataBreach` (sama dengan `/api/modules/data-breach`), OsintCat bila kuncinya ada, selain itu Lunar |
| SS7 Security Scan (`ss7`) | — | "masih dalam pengembangan" | — |

Catatan modul:

- **OSINT Identitas**: input tidak valid ditolak tanpa menjalankan pencarian dan modul tetap terpilih.
  Analisis berjalan **di latar belakang** (batas 3 menit; maks. 1 per akun Telegram dan 2 serentak per
  proses) karena Maigret/Sherlock dapat melebihi batas waktu webhook. Bot langsung membalas "Analisis
  dimulai", lalu mengirim ringkasan dan file `graph-osint-YYYY-MM-DD.html` (SVG statis tanpa script, CSP
  `default-src 'none'`). Penyedia berbayar Instagram/X dan narasi AI tidak dipakai dari chat. Job hidup
  di proses server: bila server restart, job hilang dan pengguna perlu mengirim ulang.
- **Phising**: satu token (tanpa spasi) diperiksa sebagai target; teks lain dibaca sebagai email.
  Telegram memotong pesan di atas 4.096 karakter, jadi email panjang sebaiknya dikirim sebagai `.eml`.
  `raw_email` tidak dipakai dari asisten suara (isinya bukan ucapan pengguna). "OSINT Domain, IP, URL"
  tidak ada di landing page dan kini tercakup di modul ini.
- **QR**: foto didekode di server dengan `sharp` + `jsqr` (ukuran dan wilayah yang sama dengan
  dekoder browser), maks. 3 kode per gambar. Daftar domain resmi QR dibaca untuk pemeriksaan tiruan.
  Tiap tautan memakai batas 10 per menit milik pengguna yang sama dengan web.
- **Malware**: bot tidak menerima file sampel. Aplikasi web meng-hash file di browser agar sampel tidak
  sampai ke server; bot mengikuti janji itu dan menjelaskan cara menghitung SHA-256.
- **Data Breach**: maks. tiga pencarian per 10 menit per akun, dihitung bersama aplikasi web. Chat
  tersimpan di server Telegram, jadi alamat akun disamarkan dan kata sandi tersamar tidak ditampilkan;
  daftar lengkap ada di aplikasi web. Audit mencatat jumlah dan kanal `telegram`, tidak mencatat akun.
- Foto tanpa modul terpilih dibaca sebagai QR; file `.eml` tanpa modul terpilih dibaca sebagai email.
  File lain meminta pengguna memilih modul. Tombol dari menu lama (mis. `menu:osint`) dijawab dengan
  menu terbaru; teks pesan bot di bawah tombol tidak pernah dipakai sebagai input.
- Tautan dan domain yang diperiksa ditulis tersamar (`hxxps://contoh[.]com`) dan pratinjau tautan
  dimatikan, sehingga Telegram tidak mengambil tautan berbahaya.

## Setup

1. Buat bot di [BotFather](https://t.me/BotFather): nama **GuardianLabBot**.
   Username Telegram harus unik dan tersedia; jika `GuardianLabBot` sudah diambil,
   pilih username lain berakhiran `bot`. Nama tampilan tetap GuardianLabBot.
2. Simpan token di `.env.local` proyek, jangan kirim di chat atau commit ke Git:

   ```dotenv
   TELEGRAM_BOT_TOKEN=
   TELEGRAM_WEBHOOK_SECRET=
   TELEGRAM_APP_URL=https://domain-aplikasi-anda
   TELEGRAM_LOGIN_URL=
   TELEGRAM_LOCAL_URL=http://127.0.0.1:3001
   AI_AIVENE=
   BASE_URL_AIVENE=https://api.aivene.com/v1
   ```

   Secret webhook minimal 32 karakter acak URL-safe. Setup pengembangan telah menambahkan
   secret acak ke konfigurasi lokal jika belum tersedia. `TELEGRAM_APP_URL` harus origin HTTPS
   publik yang menuju aplikasi ini, bukan localhost. Domain/tunnel harus dikelola pengguna.
   Isi `TELEGRAM_LOGIN_URL` jika tautan login publik harus membuka URL HTTPS tertentu,
   misalnya `https://guardians.my.id/`. URL ini tidak mengubah tujuan webhook.
   Token tidak menggunakan prefix `NEXT_PUBLIC_`. Username bot tidak dapat dibuat melalui API.
3. Jalankan aplikasi dan konfigurasi profil bot:

   ```powershell
   npm.cmd run dev -- --port 3001
   npm.cmd run telegram:setup
   npm.cmd run telegram:poll
   ```

   Polling mengambil pesan dan meneruskannya hanya ke server localhost dengan secret webhook.
   Jalankan tepat satu poller, terpisah dari Next.js. Offset disimpan setelah respons berhasil.
   Bila webhook aktif, poller menolak mulai tanpa mengubahnya diam-diam.
4. Untuk simulasi di server, isi `TELEGRAM_APP_URL` dengan origin publik
   (misalnya `https://guardians.my.id`) dan jalankan setelah aplikasi aktif:

   ```sh
   node scripts/telegram-bot.mjs simulate
   ```

   Simulasi memeriksa `/api/telegram/webhook` dengan JSON yang sengaja tidak valid.
   Hasil yang benar adalah `401` tanpa secret lalu `400 Invalid JSON` dengan secret;
   tidak ada pesan yang diproses dan webhook Telegram tidak berubah. Jika tes dengan
   secret tetap `401`, periksa bahwa proses aplikasi membaca `TELEGRAM_WEBHOOK_SECRET`
   yang sama dengan skrip dan reverse proxy meneruskan header secret.
   Gunakan `node scripts/telegram-bot.mjs simulate --local` untuk menguji server
   loopback dari `TELEGRAM_LOCAL_URL` tanpa menghubungi domain publik. Origin
   publik dan tautan login tidak berubah.

5. Produksi, tanpa poller. Jalankan dari proses/container dengan environment produksi
   yang sama dengan aplikasi yang menerima webhook:

   ```sh
   node scripts/telegram-bot.mjs webhook
   ```

   Skrip memeriksa endpoint terlebih dahulu, mendaftarkan URL `/api/telegram/webhook`
   tanpa membuang antrean update, lalu memverifikasi URL yang tercatat di Telegram.
   Profil dan perintah bot tidak diubah. Untuk bot baru, `npm run telegram:setup`
   tetap tersedia untuk mengatur profil dan perintah.
   Jangan menjalankan webhook dan polling sekaligus. Tidak ada registrasi otomatis saat build.

## Login

- Chat AI Aivene terbuka tanpa login: kirim pesan biasa, `/ai pertanyaan`, atau pilih
  **AI Assistant**. `/start` membuka petunjuk chat. Login hanya diperlukan untuk
  pemeriksaan keamanan, input fitur dan akses akun; AI tidak dapat memberikan hak akses.
- **Login dari bot (utama):** kirim `/login` di chat pribadi bot. Bot
  membalas kode 8 karakter (`XXXX-XXXX`, 31 simbol tanpa huruf/angka ambigu, ±39,6 bit),
  berlaku 5 menit, beserta URL login. Bot memakai `TELEGRAM_LOGIN_URL` publik bila diisi,
  atau `TELEGRAM_APP_URL` + `/dashboard/telegram`. Tanpa origin publik, bot menampilkan
  alamat lokal dari `TELEGRAM_LOGIN_URL` atau `TELEGRAM_LOCAL_URL` (default `http://localhost:3001`).
  Tombol URL hanya muncul bila alamatnya HTTPS publik; Telegram menolak tombol localhost.
- Di aplikasi lokal: login akun Supabase aktif, buka **Telegram Bot**, isi **Masukkan kode
  dari bot**. Halaman menampilkan nama akun Telegram peminta (`preview`) dan peringatan;
  analis menekan **Hubungkan akun ini** (`confirm`). Bot lalu mengirim notifikasi tautan
  ke akun Telegram tersebut sehingga tautan yang tidak diharapkan langsung diketahui.
- Kode disimpan sebagai hash, sekali pakai; `/login` baru membatalkan kode lama. Lima kode
  salah per akun aplikasi mengunci percobaan selama 10 menit (HTTP 429). Endpoint tetap
  memeriksa Origin dan sesi; akun simulasi tidak dapat ditautkan.
- **Alur lama (masih tersedia di bagian lanjutan halaman):** klik **Buat kode login bot**
  lalu kirim `/login KODE` ke bot. Kode acak 192 bit, SHA-256, sekali pakai, 10 menit.
- Sesi bot berlaku 24 jam. Satu akun aplikasi ditautkan ke satu identitas Telegram.
  Profile `is_active` dan keberadaan Auth user diperiksa sebelum akses fitur, termasuk setelah AI.
- Pilih **AI Assistant** atau kirim `/ai` untuk memulai percakapan tanpa login.
  `/ai pertanyaan` langsung meminta balasan AI. Perintah `/ai` dan `/menu` membatalkan
  input pemeriksaan yang tertunda. Akun yang kedaluwarsa atau dicabut tetap dapat memakai chat umum.
- `/menu` membuka fitur; `/logout` menghapus tautan bot. Tombol cabut di aplikasi menghapus
  seluruh tautan dan kode akun. Logout web saja tidak mencabut sesi bot yang terpisah.
- Web App tetap memerlukan sesi login aplikasi; identitas Telegram bukan pengganti autentikasi
  Supabase. Tidak ada password/token Supabase dalam chat atau query URL, dan tidak ada
  impersonasi melalui service role untuk mengeksekusi fitur.

## Perlindungan prompt injection

Diterapkan di `src/lib/telegram/guard.ts` dan dipakai oleh `ai.ts` / `bot.ts`:

1. **Sanitasi input**: NFKC, hapus karakter tak terlihat (zero-width, bidi override, tag
   Unicode, kontrol), batasi 1.500 karakter.
2. **Deteksi sebelum model**: aturan berbobot (override instruksi EN/ID, permintaan membuka
   system prompt, ganti peran, DAN/jailbreak, markup chat `<|im_start|>`/`[INST]`,
   permintaan hak akses, probe secret/token, eksfiltrasi via tautan, blob ter-encode). Skor ≥3
   diblokir tanpa memanggil model; versi teks yang spasinya dirapatkan juga diperiksa.
   Kata "jailbreak" saja tidak memblokir pertanyaan edukatif.
3. **Isolasi**: pesan pengguna dibungkus penanda acak per permintaan yang tidak bisa ditebak;
   system prompt berisi canary token.
4. **Validasi output**: balasan yang memuat canary/penanda, secret server, atau meminta
   password/OTP/token diganti balasan aman; tautan di luar origin aplikasi dihapus.
5. **Strike**: 3 upaya dalam 15 menit menjeda AI Assistant untuk akun Telegram itu;
   `/menu` tetap berfungsi. Error internal executor tidak lagi dikirim ke chat.

Heuristik mengurangi risiko, tidak menjamin. Model tidak memiliki tool atau data akun, sehingga
injeksi yang lolos tidak dapat memberi hak akses atau menjalankan fitur.

## Operasional dan batas

- Pesan grup/channel, forwarded bot identity, callback pengguna lain, input terlalu besar,
  secret salah, duplicate update dan lebih dari 10 update/menit/pengguna ditolak. Webhook menerima
  update sampai 64 KB. Teks maks. 1.500 karakter untuk AI dan 4.096 karakter untuk input Phising,
  OS Hardening, dan QR. File diunduh lewat `getFile` dengan batas ukuran sebelum dan saat unduhan.
- Bot melindungi konten balasan dan tidak menyimpan teks percakapan. Telegram sendiri menerima
  isi pesan yang dikirim pengguna; pilih data sesuai kebijakan organisasi.
- Penyimpanan `.data/telegram/state.json` berisi hash kode, ID tautan, expiry, limiter dan
  deduplikasi. Atomic rename dan directory lock mencegah pemakaian kode dua kali antar worker.
  Permission file 0600 adalah best effort pada Windows. Lindungi direktori dengan ACL host.
- Deploy pada satu host dengan volume `.data` persisten. Semua worker harus memakai volume
  yang sama. Jangan deploy replika dengan filesystem terpisah atau ephemeral serverless.
  Untuk skala horizontal, pindahkan state ke database transaksional terlebih dahulu.
- Jika proses mati saat memegang `.data/telegram/lock`, operasi gagal tertutup. Setelah
  memastikan semua worker berhenti, administrator boleh menghapus direktori lock kosong.
- Update dicatat sebelum diproses untuk mencegah pemrosesan ulang. Jika delivery Telegram
  gagal setelah itu, balasan dapat hilang; pengguna dapat mengirim `/menu` kembali. Ini bukan
  jaminan exactly-once delivery atau antrean pekerjaan yang tahan semua jenis crash.
- Tidak ada token, domain publik, atau bot live yang dibuat otomatis. Pengujian offline
  tidak membuktikan keberhasilan registrasi bot atau login melalui Telegram nyata.

Referensi: [Bot API](https://core.telegram.org/bots/api),
[Mini Apps](https://core.telegram.org/bots/webapps).
