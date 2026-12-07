# Checklist Production: Verifikasi Email dan Authenticator (OTP/MFA)

Jalankan sebelum fitur ini aktif di lingkungan production. Centang setiap baris dan catat siapa yang memeriksa.

## Supabase

- [ ] Migrasi `0008_auth_otp_codes.sql` dan `0009_auth_rate_limits_and_purge.sql` sudah dijalankan di SQL Editor proyek production.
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

## Akun

- [ ] Minimal **dua admin aktif**, keduanya sudah memasang authenticator (halaman Kelola User tidak lagi menampilkan peringatan admin tunggal).
- [ ] Runbook jalan darurat sudah dibaca pemilik proyek Supabase: `docs/runbooks/mfa-break-glass.md`.

## Uji asap setelah deploy

- [ ] Daftar akun baru: kode email tiba, verifikasi berhasil, lalu diminta memasang authenticator.
- [ ] Masuk ulang: diminta kode 6 digit, kode benar membuka dashboard.
- [ ] Email "Peringatan keamanan: authenticator baru dipasang" tiba.
- [ ] Log Audit menampilkan "Authenticator dipasang" dan "Masuk dengan kode authenticator".
