# Plan: Verifikasi Email OTP dan 2FA TOTP Wajib

Spec: `docs/specs/2026-12-07-auth-otp-mfa-spec.md`

Urutan ini disusun agar penegakan gerbang (langkah 6) baru menyala setelah jalur pendaftaran TOTP (langkah 5) sudah bisa dipakai. Membalik urutannya akan mengunci semua akun termasuk akun pengembangan.

| # | Langkah | File utama | Uji |
|---|---|---|---|
| 1 | ✅ `OTP_PEPPER` di modul config sendiri (bukan `ServerEnvSchema`, lihat Q4), plus `.env.example` | `src/features/auth-otp/config.ts`, `.env.example` | unit |
| 2 | ✅ Inti OTP murni: buat kode 6 digit (`crypto.randomInt`), hash dengan pepper, bandingkan `timingSafeEqual`, hitung kedaluwarsa dan sisa percobaan. Tanpa I/O sama sekali | `src/features/auth-otp/otp-code.ts` | unit (TDD duluan) |
| 3 | ✅ dijalankan dan diverifikasi 2026-12-07: Migrasi `0008_auth_otp_codes.sql`: tabel, indeks, fungsi klaim atomik, RLS aktif tanpa policy klien (dijalankan pengguna di SQL Editor) | `supabase/migrations/` | verifikasi baca-saja |
| 4 | ✅ Service `issueOtp`/`verifyOtp` di atas port `OtpStore`, adapter Supabase, dan template email kode memakai kop yang sudah ada | `src/features/auth-otp/service.ts`, `supabase-store.ts`, `src/lib/email/otp-code.ts` | unit dengan ganda uji |
| 5 | ✅ Route `POST /api/auth/verify-email/send` dan `/confirm` (same-origin, Zod, pembatas laju, audit, jawaban seragam) | `src/app/api/auth/verify-email/*`, `src/features/auth-otp/email-verification*.ts` | route test |
| 6 | ✅ Register berubah (dengan `emailVerificationPolicy`, opsi A): `email_confirm: false`, hapus auto sign-in, kirim kode, kembalikan `nextStep: "verify_email"` | `src/app/api/auth/register/route.ts`, `src/lib/auth/register-analyst.ts` | route test + unit |
| 7 | ✅ Langkah kode di dalam formulir masuk/daftar (bukan halaman terpisah, lihat spec bagian 6): isian 6 digit, hitung mundur kirim ulang, status kirim/periksa/galat | `src/app/login/email-code-step.tsx`, `login-form.tsx` | render test, ⏳ visual |
| 8 | ✅ Route MFA `enroll`, `verify`, `recover/send`, `recover/confirm` membungkus `supabase.auth.mfa.*`, dengan pembersihan faktor yang gagal diverifikasi (R6) | `src/app/api/auth/mfa/*` | route test |
| 9 | ✅ Halaman `/login/otp/daftar` (QR + rahasia dalam bentuk teks + verifikasi) dan `/login/otp` (6 digit + tautan pemulihan), memakai `login-3d-shell` yang sudah ada | `src/app/login/otp/*` | visual |
| 10 | ✅ Halaman `/login/otp/pemulihan`: kode email, hapus faktor lama, paksa daftar ulang | `src/app/login/otp/pemulihan/*` | visual |
| 11 | ✅ **Gerbang**: `getCurrentAnalystSession()` mengembalikan `unauthenticated` dengan `reason: "mfa_required" \| "mfa_enrollment_required"` (lihat spec K3). Level dibaca lewat `loadVerifiedSession` (token yang sama diperiksa `getUser(token)`), **bukan** `getAuthenticatorAssuranceLevel()` yang membaca cookie tanpa verifikasi dan daftar faktor basi. `dashboard/layout.tsx` dan `login/page.tsx` mengalihkan; mode simulasi dilewati | `src/lib/auth/assurance.ts`, `session.ts`, `dashboard/layout.tsx`, `login/page.tsx` | unit + route test |
| 12 | ✅ `/api/auth/login` mengembalikan `nextStep`; `login-form.tsx` mengarahkan sesuai langkah itu | `login/route.ts`, `src/app/login/login-form.tsx` | route test + unit |
| 13 | ✅ Jalan terakhir admin (Q2): `DELETE /api/admin/users/[id]/mfa` dan tombol Reset Authenticator dengan dialog konfirmasi di `/dashboard/users`, tercatat audit, tanpa bisa menghapus faktor diri sendiri. Menghapus faktor terverifikasi juga mengakhiri semua sesi user itu (perilaku Supabase) | `src/app/api/admin/users/[id]/*`, `features/users` | unit + route test |
| 14 | Audit log untuk tujuh peristiwa R8, dan pembersihan kode kedaluwarsa | repository, route OTP | unit |
| 15 | Pemeriksaan anti-slop: zero kontrol mati, mobile tanpa overflow, target 44px, kontras AA terang dan gelap, keyboard penuh | semua halaman baru | visual + CDP |
| 16 | Verifikasi akhir: `pnpm typecheck`, `pnpm lint`, `pnpm test` dengan bukti keluaran | | Gate 2 |

## Catatan Teknis

- **CSP sudah aman.** `img-src` di `src/lib/http/csp.ts:20` sudah memuat `data:`, jadi QR TOTP dari Supabase (SVG sebagai data URI) langsung tampil tanpa mengendurkan kebijakan.
- **Tanpa dependensi baru.** TOTP ditangani Supabase, QR datang siap pakai dari `mfa.enroll`, email lewat Resend yang sudah ada, pembatas laju memakai `SlidingWindowRateLimiter`. `jsqr` yang ada di proyek hanya untuk membaca QR di modul QR-phishing, bukan membuatnya.
- **Jangan jalankan `pnpm build` bila dev server aktif di port 3000** (merusak `.next` yang sedang dipakai).
- **Vitest dijalankan dari cwd `D:\` huruf besar**, sesuai catatan drive-letter proyek ini.
- **Migrasi 0008 dijalankan pengguna** di Supabase SQL Editor; Claude hanya memverifikasi hasilnya lewat kueri baca-saja.

## Urutan Commit yang Disarankan

1. Langkah 1-4: fondasi OTP tanpa perubahan perilaku yang terlihat.
2. Langkah 5-7: verifikasi email aktif.
3. Langkah 8-10: jalur TOTP bisa dipakai tetapi belum dipaksa.
4. Langkah 11-13: gerbang menyala. Ini commit yang perlu pengumuman ke pengguna (Q1).
5. Langkah 14-16: audit, poles, verifikasi.

## Tahap 2: Pengerasan dan Kenyamanan (disetujui 2026-12-07, saran 2 sampai 8)

| # | Langkah | Keputusan desain | Uji |
|---|---|---|---|
| 17 | ✅ Label ramah peristiwa MFA dan OTP di Log Audit | Peta label di satu modul murni; aksi yang tidak dikenal tetap tampil apa adanya | unit |
| 18 | ✅ Email peringatan keamanan: authenticator dipasang, dipulihkan lewat email, direset admin | Tidak pernah melempar galat (seperti email sambutan): peringatan yang gagal tidak boleh membatalkan aksi yang sudah berhasil | unit |
| 19 | ✅ Cegah admin terkunci: banner di Kelola User bila admin aktif kurang dari 2, plus runbook jalan darurat lewat Supabase Dashboard | Tanpa skema baru; memakai `countActiveAdmins` yang sudah ada | render test |
| 20 | ✅ dijalankan dan diverifikasi 2026-12-07 (tabel, hak akses anon ditolak, fungsi menghitung, job pg_cron aktif): Migrasi `0009`: pembatas laju di Postgres untuk rute auth, dan pembersihan terjadwal kode OTP serta baris pembatas laju lewat `pg_cron` | Jendela tetap (fixed window) dengan `INSERT ... ON CONFLICT DO UPDATE` atomik, dijalankan service role saja. Bila database gagal, jatuh ke pembatas di memori (perlindungan per instance tetap ada) dan dicatat di log. Tanpa Redis: tidak menambah infrastruktur | unit + verifikasi baca-saja setelah dijalankan pengguna |
| 21 | ✅ Rute auth memakai pembatas Postgres: kirim/konfirmasi kode email, verifikasi TOTP, kirim/konfirmasi pemulihan, registrasi, reset authenticator admin | Kunci diberi awalan per rute; batas dan jendela sama dengan sebelumnya | route test |
| 22 | ✅ Halaman `/dashboard/keamanan`: status authenticator dan "Ganti HP" saat sesi aal2 | Faktor baru didaftarkan dan diverifikasi dulu, baru faktor lama dihapus (admin API). Karena penghapusan faktor terverifikasi mengakhiri semua sesi, pengguna diarahkan masuk lagi dengan HP baru, dan ini dikatakan sebelum mulai | unit + route test + visual |
| 23 | ✅ Checklist environment production di runbook | `OTP_PEPPER` baru per lingkungan, domain `EMAIL_FROM` terverifikasi, Site URL Supabase, TOTP aktif | dokumen |
