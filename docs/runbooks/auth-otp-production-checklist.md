# Checklist Production: Verifikasi Email dan Authenticator (OTP/MFA)

Jalankan sebelum fitur ini aktif di lingkungan production. Centang setiap baris dan catat siapa yang memeriksa.

## Supabase

- [ ] Migrasi `0008_auth_otp_codes.sql`, `0009_auth_rate_limits_and_purge.sql`, dan `0010_auth_mfa_hardening.sql` sudah dijalankan di SQL Editor proyek production, berurutan.
- [ ] Objek migrasi 0010 ada: `SELECT proname FROM pg_proc WHERE proname IN ('replace_auth_backup_codes', 'schedule_auth_mfa_recovery', 'complete_auth_mfa_recovery', 'peek_auth_rate_limit');` mengembalikan empat baris, dan tabel `auth_backup_codes` serta `auth_mfa_recovery_requests` terlihat di Table Editor dengan RLS aktif.
- [ ] Job pembersihan ada: `SELECT jobname, schedule FROM cron.job WHERE jobname = 'guardians-purge-auth-codes';` mengembalikan satu baris.
- [ ] Authentication, Multi-Factor: **TOTP (App Authenticator) = Enabled**. SMS MFA boleh tetap mati.
- [ ] Authentication, URL Configuration: **Site URL** berisi domain production (bukan `http://localhost:3000`), dan domain itu ada di Redirect URLs.
- [ ] Authentication, OAuth Server: **mati** (tidak dipakai fitur ini).

## Environment aplikasi

- [ ] `OTP_PEPPER`: nilai acak baru khusus production, minimal 32 karakter, **tidak sama** dengan dev. Contoh pembuatan: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.
  Mengganti pepper membuat kode email yang sedang berjalan tidak berlaku (paling lama 10 menit); tidak mengunci siapa pun.
- [ ] `RESEND_API_KEY` terisi, dan `EMAIL_FROM` memakai domain yang sudah **Verified** di Resend (SPF dan DKIM lulus).
- [ ] `APP_URL` berisi domain production; tautan di email peringatan keamanan memakainya.
- [ ] `SUPABASE_SERVICE_ROLE_KEY` hanya ada di server, tidak pernah di variabel `NEXT_PUBLIC_*`.
- [ ] `NODE_ENV=production`: tanpa layanan email, registrasi ditolak (bukan dilewati seperti di dev).
- [ ] `TELEGRAM_SECURITY_CHAT_ID` berisi ID grup SOC, dan bot dari `TELEGRAM_BOT_TOKEN` sudah menjadi anggota grup itu. Boleh kosong: peringatan kode authenticator salah berulang tetap masuk log audit dan email pemilik akun, hanya tidak dikirim ke Telegram.

## Akun

- [ ] Minimal **dua admin aktif**, keduanya sudah memasang authenticator (halaman Kelola User tidak lagi menampilkan peringatan admin tunggal).
- [ ] Runbook jalan darurat sudah dibaca pemilik proyek Supabase: `docs/runbooks/mfa-break-glass.md`.

## Uji asap setelah deploy

- [ ] Daftar akun baru: kode email tiba, verifikasi berhasil, lalu diminta memasang authenticator.
- [ ] Masuk ulang: diminta kode 6 digit, kode benar membuka dashboard.
- [ ] Email "Peringatan keamanan: authenticator baru dipasang" tiba.
- [ ] Log Audit menampilkan "Authenticator dipasang" dan "Masuk dengan kode authenticator".
- [ ] Setelah memasang authenticator, 10 kode cadangan tampil sekali; tombol lanjut baru aktif setelah kotak "sudah menyimpan" dicentang.
- [ ] Di halaman kode, "Pakai kode cadangan" dengan satu kode yang disimpan: authenticator lama terhapus, halaman pemasangan baru terbuka, email "kode cadangan dipakai" tiba. Kode yang sama ditolak bila dipakai lagi.
- [ ] Pemulihan lewat email dengan akun analis uji: setelah kode email benar, halaman menampilkan jam pemulihan bisa diselesaikan (24 jam kemudian, WIB), dan email "pemulihan dijadwalkan" berisi tombol Batalkan Pemulihan. Tombol itu membatalkan permintaan; masuk dengan kode authenticator juga membatalkannya.
- [ ] Pemulihan lewat email dengan akun admin ditolak dan halaman menyarankan kode cadangan atau admin lain.
- [ ] Mengubah peran user, menghapus authenticator user lain, atau mengirim reset kata sandi lebih dari 5 menit setelah memasukkan kode authenticator memunculkan dialog kode authenticator; setelah kode benar, aksi berjalan tanpa diulang manual.
- [ ] Lima kode authenticator salah dalam satu jam: email peringatan ke pemilik akun dan pesan ke grup SOC (bila `TELEGRAM_SECURITY_CHAT_ID` diisi). Pesan Telegram menyamarkan email.
- [ ] Mendaftar ulang dengan email yang sudah terdaftar menampilkan layar yang sama dengan pendaftaran baru, dan pemilik email menerima "Ada yang mencoba mendaftar dengan email Anda".

## Batas yang diketahui

- Pendaftaran dengan email terdaftar menjawab sama persis dengan pendaftaran baru, tetapi waktunya sedikit lebih cepat (tanpa simpan profil dan log audit). Batas 5 pendaftaran per IP membuat pengukuran waktu itu mahal; tidak ada penundaan buatan.
- Kuncian setelah 15 kode salah per jam (atau 30 per hari) membaca hitungan lewat fungsi `peek_auth_rate_limit` dari migrasi 0010. Bila fungsi itu belum ada atau database tidak terjangkau, hitungan dibaca dari memori proses saja dan kuncian praktis tidak berlaku; log server menulis "Shared rate limit peek unavailable". Batas 10 percobaan per 10 menit per user tetap berlaku. Karena itu migrasi 0010 wajib sebelum deploy cabang ini.
