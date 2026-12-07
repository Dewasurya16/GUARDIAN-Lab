# Spec: Verifikasi Email OTP dan 2FA TOTP Wajib

Tanggal: 2026-12-07 · Status: menunggu persetujuan

Keputusan pengguna (2026-12-07): OTP dipakai untuk **2FA saat login** dan **verifikasi email saat daftar**; metode **TOTP authenticator dengan email sebagai cadangan**; **wajib untuk semua peran**.

## 1. Outcome & Aktor

- **Calon analis** mendaftar, lalu membuktikan email miliknya dengan kode 6 digit sebelum akun dapat dipakai.
- **Analis dan Admin** wajib mendaftarkan satu faktor TOTP (aplikasi authenticator) dan memasukkan kode itu setiap kali login di perangkat baru.
- **Pengguna yang kehilangan HP** memulihkan akses lewat kode email, lalu mendaftarkan ulang TOTP.
- **Admin SOC** dapat membaca setiap peristiwa OTP di log audit untuk kebutuhan forensik.

Di luar cakupan: SMS OTP (lihat Q3), WebAuthn/passkey, dan "ingat perangkat ini selama 30 hari". Kode cadangan sekali pakai semula di luar cakupan; sekarang dibahas di `2026-12-07-auth-mfa-hardening-spec.md`.

## 2. Keputusan Arsitektur

### K1 — TOTP memakai MFA bawaan Supabase, bukan buatan sendiri

`@supabase/auth-js` 2.120.0 menyediakan `auth.mfa.enroll/challenge/verify/unenroll` dan `getAuthenticatorAssuranceLevel()`. Konsekuensinya tingkat jaminan sesi (`aal1` setelah password, `aal2` setelah TOTP) tersimpan **di dalam JWT Supabase**, bukan di tabel buatan kita. Tidak ada tabel "sesi menunggu OTP" yang perlu dijaga konsistensinya, dan rahasia TOTP tidak pernah disimpan di basis data aplikasi.

### K1b — Aplikasi authenticator adalah pilihan pengguna, bukan ketergantungan

Dikonfirmasi pengguna (2026-12-07): yang dimaksud "Google auth" adalah **Google Authenticator sebagai sumber kode OTP**, bukan "Masuk dengan Google" (OAuth). OAuth Google berada di luar cakupan spec ini.

TOTP adalah standar terbuka (RFC 6238), sehingga QR dari `mfa.enroll` dapat dipindai Google Authenticator, Microsoft Authenticator, Authy, Aegis, atau pengelola sandi seperti 1Password. Guardians tidak mewajibkan satu aplikasi tertentu dan tidak menyebut satu merek pun sebagai syarat.

Catatan yang perlu muncul di teks halaman pendaftaran: Google Authenticator menyinkronkan rahasia TOTP ke akun Google penggunanya. Itu memudahkan pemindahan ke HP baru, tetapi membuat faktor kedua seaman akun Google tersebut. Untuk akun `admin`, aplikasi yang menyimpan rahasia secara lokal lebih kuat. Ini disampaikan sebagai saran, bukan paksaan, karena pilihan aplikasi ada di tangan pengguna.

### K2 — Email adalah jalur pemulihan, bukan faktor kedua yang setara

Ini keputusan keamanan yang paling penting dan sengaja berbeda dari permintaan harfiah "email sebagai cadangan".

Jika kode email bisa **menggantikan** TOTP di setiap login, maka kekuatan 2FA seluruh sistem turun menjadi sekuat kotak masuk email: penyerang yang memiliki password dan akses email selalu bisa memilih jalur yang lebih lemah. Faktor kedua yang punya pintu belakang permanen bukan faktor kedua.

Karena itu email dipakai begini: kode email membuktikan kepemilikan alamat, lalu **menghapus faktor TOTP lama dan memaksa pendaftaran faktor baru**. Penyerang yang menguasai email tetap harus melewati satu langkah yang terlihat jelas, dan korban langsung tahu karena TOTP lamanya berhenti berfungsi. Setiap pemulihan tercatat di log audit.

### K3 — Penegakan di sisi server, pengalihan di middleware hanya kenyamanan

`src/middleware.ts` hanya melihat nama cookie dan tidak memverifikasi tanda tangan JWT, sehingga **tidak boleh** menjadi satu-satunya penegak. Gerbang sesungguhnya ada di `getCurrentAnalystSession()`, yang sudah dipanggil `src/app/dashboard/layout.tsx` (satu pintu untuk 12 halaman dashboard) dan 27 route API.

Sifat yang diandalkan (sebagaimana diimplementasikan): sesi yang belum lolos OTP dinyatakan sebagai `{ status: "unauthenticated", reason: "mfa_required" | "mfa_enrollment_required" }`, memperluas `reason: "unavailable"` yang sudah ada. Semua route yang memeriksa `status === "unauthenticated"` otomatis menjawab 401, dan yang memeriksa `status === "authenticated"` otomatis menolak. Gerbangnya gagal ke posisi aman tanpa menyentuh route itu satu per satu; hanya `dashboard/layout.tsx` dan `login/page.tsx` yang membaca `reason` untuk mengalihkan ke layar kode.

Level jaminan dibaca dari token yang sama yang diperiksa server (`getSession()` lalu `getUser(token)`), dan daftar faktor diambil dari jawaban server itu. `getAuthenticatorAssuranceLevel()` tanpa argumen tidak dipakai: ia membaca cookie tanpa verifikasi, dan daftar faktornya basi setelah pemulihan menghapus faktor, sehingga menimbulkan putaran pengalihan.

### K4 — Verifikasi email tidak memakai tautan ajaib Supabase

Registrasi sekarang memakai `email_confirm: true` (`src/app/api/auth/register/route.ts:148`), artinya email tidak pernah dibuktikan. Spec ini mengubahnya menjadi `false` dan mengirim kode 6 digit lewat Resend yang sudah terpasang, agar tampilan email tetap memakai kop GUARDIANS yang sama dan seluruh alur tetap di dalam aplikasi.

### K5 — Mode simulasi lokal tidak terkena OTP

Sesi simulasi hanya hidup di luar produksi dan sudah diblokir keras di `parseSimulationCookieValue`. Memaksa TOTP di sana hanya akan menghambat pengembangan dan demo tanpa menambah keamanan apa pun di produksi.

## 3. Aturan Bisnis & Invarian

| # | Aturan |
|---|---|
| R1 | Akun yang emailnya belum terverifikasi tidak bisa login dan tidak punya sesi. Registrasi tidak lagi otomatis masuk. |
| R2 | Kode OTP email: 6 digit acak kriptografis, berlaku 10 menit, sekali pakai, maksimal 5 percobaan salah per kode. |
| R3 | Kode OTP tidak pernah disimpan sebagai teks terbuka. Yang tersimpan adalah HMAC-SHA256 berkunci `OTP_PEPPER` atas `tujuan:userId:kode`, dibandingkan dengan `timingSafeEqual`. HMAC dipakai karena hash biasa atas ruang sejuta kode dibalik dengan mencoba semuanya; tujuan dan userId di dalam MAC membuat satu hash hanya sah untuk kode yang diterbitkan untuknya. |
| R4 | Kirim ulang kode dibatasi: jeda 60 detik antar permintaan, maksimal 5 permintaan per email per jam, dan dibatasi juga per alamat IP. |
| R5 | Semua peran wajib punya satu faktor TOTP terverifikasi. Sesi `aal1` tidak pernah mendapat akses ke `/dashboard` maupun route API yang memeriksa sesi. |
| R6 | Pendaftaran TOTP hanya sah setelah pengguna memasukkan satu kode yang benar. Faktor yang belum terverifikasi dihapus, tidak dibiarkan menggantung. |
| R7 | Pemulihan lewat email menghapus seluruh faktor TOTP pengguna dan mewajibkan pendaftaran ulang sebelum dashboard terbuka. |
| R8 | Peristiwa yang wajib masuk `audit_logs`: `email_verification_sent`, `email_verified`, `mfa_enrolled`, `mfa_verified`, `mfa_failed`, `mfa_recovery_used`, `mfa_unenrolled`. Klasifikasi `internal_sensitive`. |
| R9 | Pesan galat tidak pernah membocorkan apakah sebuah email terdaftar, dan tidak pernah menampilkan kode maupun rahasia TOTP di log. |
| R10 | Kode kedaluwarsa dan kode terpakai dibersihkan otomatis, tidak menumpuk di basis data. |
| R11 | Mode simulasi lokal melewati OTP sepenuhnya, dan tetap mustahil di produksi. |

## 4. Kontrak API

Semua route menolak permintaan lintas origin (`isSameOrigin`) dan menjawab dengan bentuk galat `{ error: { code, message, requestId } }` yang sudah dipakai di proyek ini.

| Metode & Path | Masukan | Keluaran sukses | Galat khas |
|---|---|---|---|
| `POST /api/auth/verify-email/send` | `{ email }` | `202 { ok, cooldownSeconds, expiresInSeconds }`, sama persis untuk email tak terdaftar, sudah terverifikasi, atau masih dalam jeda | `RATE_LIMITED` 429 (per IP dan per alamat), `EMAIL_SEND_FAILED` 503 |
| `POST /api/auth/verify-email/confirm` | `{ email, code }` | `200 { ok, outcome: "verified" \| "already_verified" }` | `OTP_INVALID` 400 (+`attemptsRemaining`), `OTP_NOT_FOUND` 400, `OTP_EXPIRED` 410, `OTP_ATTEMPTS_EXCEEDED` 429 |
| `POST /api/auth/mfa/enroll` | — (perlu sesi `aal1`) | `200 { factorId, qrCodeSvg, secret, otpauthUri }` | `MFA_ALREADY_ENROLLED` 409 |
| `POST /api/auth/mfa/verify` | `{ factorId?, code }` (factorId hanya saat mendaftar) | `200 { ok, enrolled }`, cookie sesi naik ke `aal2` | `MFA_CODE_INVALID` 400, `RATE_LIMITED` 429 (10 per 10 menit per pengguna) |
| `POST /api/auth/mfa/recover/send` | tanpa body (alamat diambil dari sesi `aal1`, tidak pernah dari permintaan) | `202 { ok, cooldownSeconds }` | `COOLDOWN_ACTIVE` 429, `MFA_NOT_ENROLLED` 409, `EMAIL_SEND_FAILED` 503 |
| `POST /api/auth/mfa/recover/confirm` | `{ code }` | `200 { ok, next: "enroll" }` | galat kode sama dengan verifikasi email |

Semua route MFA menjawab `MFA_NOT_ENABLED` 503 bila TOTP dimatikan di proyek Supabase (Authentication, Multi-Factor).

**Catatan K2 (terverifikasi di `@supabase/auth-js` 2.120.0):** sesi `aal1` tidak boleh `unenroll` faktor yang sudah terverifikasi. Pemulihan karena itu memakai `auth.admin.mfa.deleteFactor` dengan service role, setelah dua bukti diperiksa server: sesi `aal1` (kata sandi) dan kode email pemulihan.

`POST /api/auth/login` berubah: respons sukses menambah `nextStep: "dashboard" \| "verify_email" \| "enroll_mfa" \| "verify_mfa"`. Klien memakai itu untuk menentukan tujuan, dan tidak lagi selalu ke `/dashboard`.

## 5. Skema Basis Data

Migrasi `0008_auth_otp_codes.sql`. Tidak ada kolom baru di `user_profiles`: status verifikasi email dibaca dari `auth.users.email_confirmed_at` milik Supabase.

```
auth_otp_codes
  id            uuid primary key default gen_random_uuid()
  user_id       uuid not null references auth.users(id) on delete cascade
  purpose       text not null check (purpose in ('email_verify','mfa_recovery'))
  code_hash     text not null
  expires_at    timestamptz not null
  consumed_at   timestamptz
  attempt_count integer not null default 0
  ip_address    inet
  created_at    timestamptz not null default now()

  index (user_id, purpose) where consumed_at is null
  index (expires_at)
```

Fungsi `claim_auth_otp_attempt(user, tujuan, maks)` mengunci kode aktif terbaru (`FOR UPDATE`) dan menaikkan `attempt_count` **sebelum** aplikasi membandingkan hash, lalu mengembalikan status `claimed`, `expired`, atau `exhausted` menurut jam basis data. Tanpa ini, tebakan paralel melewati batas 5 percobaan.

RLS: aktif, **tanpa policy untuk peran `anon` maupun `authenticated`**, dan hak tabel serta fungsi dicabut eksplisit dari kedua peran itu (default privileges Supabase memberikannya langsung, sehingga mencabut dari `PUBLIC` saja tidak cukup). Tabel ini hanya disentuh service role dari server. Pengguna tidak pernah perlu membaca baris kodenya sendiri, dan menutup akses klien menghilangkan seluruh kelas kebocoran kode.

## 6. Alur Pengguna

**Daftar**
1. Isi formulir daftar di `/login?mode=register`. Akun dibuat, belum terverifikasi, belum ada sesi.
2. Formulir yang sama berganti ke langkah kode. Kode masuk ke email. Email tidak ditaruh di URL (log server, riwayat, Referer), dan halaman tidak berpindah sehingga kata sandi yang baru diketik tetap ada di memori.
3. Kode benar, akun terverifikasi, formulir langsung masuk dengan kredensial itu (sesi `aal1`), lalu dialihkan ke pendaftaran TOTP.

Akun yang mendaftar kemarin dan baru login hari ini: Supabase menjawab `email_not_confirmed` (kata sandi sudah dicek lebih dulu), lalu formulir masuk membuka langkah kode yang sama dan mengirim kode baru.
4. `/login/otp/daftar`: QR ditampilkan, pengguna memindai dengan authenticator, memasukkan satu kode, sesi naik ke `aal2`, masuk dashboard.

**Login harian**
1. Email dan password benar di `/login`.
2. Dialihkan ke `/login/otp`, memasukkan 6 digit dari authenticator.
3. Masuk dashboard.

**Kehilangan HP**
1. Di `/login/otp`, tekan "Tidak bisa membuka aplikasi authenticator".
2. `/login/otp/pemulihan`: kode dikirim ke email terdaftar.
3. Kode benar, faktor lama dihapus, pengguna mendaftarkan TOTP baru, masuk dashboard.

## 7. State UI, Aksesibilitas, dan Salinan Teks

- Setiap halaman baru memiliki **Loading**, **Empty/awal**, dan **Error** yang nyata. Kirim ulang punya status terkirim, menunggu hitung mundur, dan gagal.
- Isian kode: satu `<input>` dengan `inputMode="numeric"`, `autoComplete="one-time-code"`, `maxLength={6}`, bukan enam kotak terpisah. Enam kotak merusak tempel-salin, pembaca layar, dan autofill OTP di iOS dan Android.
- Target sentuh minimal `44x44px`, kontras WCAG AA pada mode terang dan gelap, fokus terlihat pada semua kontrol, `Escape` menutup dialog.
- Rahasia TOTP bisa disalin sebagai teks untuk pengguna yang tidak dapat memindai QR, dan QR punya `alt` yang menjelaskan fungsinya.
- Teks memakai bahasa manusia tanpa istilah teknis yang tidak perlu: "Masukkan 6 digit dari aplikasi authenticator Anda", bukan "Submit TOTP challenge". Tidak ada klaim keamanan yang dikarang.
- Tombol menyebut tindakan nyata: "Kirim Ulang Kode", "Verifikasi dan Masuk", "Daftarkan Perangkat Baru".

## 8. Risiko & Keputusan yang Perlu Ditegaskan

| # | Risiko | Penanganan |
|---|---|---|
| Q1 | TOTP wajib untuk semua peran akan mengunci akun yang sudah ada sekarang; semuanya langsung diarahkan ke pendaftaran TOTP saat login berikutnya. | Perilaku ini memang diinginkan, tetapi perlu pengumuman ke pengguna sebelum rilis. Tidak ada migrasi data yang diperlukan. |
| Q2 | Pengguna kehilangan HP **dan** akses email akan terkunci total. | Admin dapat menghapus faktor lewat `/dashboard/users` sebagai jalan terakhir, tercatat di audit log. Ditambahkan dalam langkah 11. |
| Q3 | SMS OTP tidak dipakai. | Disengaja: modul `ss7-workspace` aplikasi ini sendiri mengajarkan bahwa SMS dan OTP dapat diintersepsi. Memakai SMS untuk mengamankan GUARDIANS akan bertentangan dengan materi yang diajarkannya. |
| Q4 | `OTP_PEPPER` adalah rahasia baru yang wajib ada. | Divalidasi di `src/features/auth-otp/config.ts` (minimal 32 karakter) dan gagal keras saat fitur OTP pertama kali dipakai. Sengaja tidak di `ServerEnvSchema`, karena skema itu juga menjaga router AI dan worker scan yang tidak boleh ikut mati. Ditambahkan ke `.env.example`. |
| Q6 | Seseorang bisa mendaftarkan email orang lain lebih dulu; akun itu tidak pernah aktif, tetapi pemilik asli menerima `EMAIL_ALREADY_REGISTERED`. | Belum ditangani. Sebelum spec ini kondisinya lebih buruk (akun langsung aktif). Usulan lanjutan: daftar ulang menimpa akun yang belum terverifikasi dan berumur lebih dari 24 jam. |
| Q7 | Mode `skipped_dev` (keputusan pengguna 2026-12-07, opsi A): di luar produksi tanpa Resend, akun langsung aktif. | Ditentukan `emailVerificationPolicy`. Produksi tanpa Resend menolak pendaftaran (`EMAIL_NOT_CONFIGURED` 503), tidak pernah membuat akun tanpa verifikasi. |
| Q5 | Pembatas laju saat ini ada di memori per proses, sehingga tidak berlaku lintas instance. | Cukup untuk penerapan satu instance sekarang. Batas percobaan per kode (R2) tersimpan di basis data, jadi perlindungan inti tetap berlaku walau ada banyak instance. |
