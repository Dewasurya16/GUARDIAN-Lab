# Spec: Penguatan OTP dan MFA (Gelombang 2)

Tanggal: 2026-12-07 · Status: menunggu persetujuan
Melanjutkan: `docs/specs/2026-12-07-auth-otp-mfa-spec.md` (verifikasi email OTP + TOTP wajib, sudah berjalan).

Keputusan pengguna (2026-12-07): kerjakan ketujuh saran review OTP sekaligus.

| # | Saran | Bagian spec |
|---|-------|-------------|
| 1 | Kode cadangan sekali pakai | K1, R1 |
| 2 | Masa tunggu pemulihan email, admin tidak boleh pulih via email | K2, R2 |
| 3 | Peringatan dan penguncian setelah TOTP gagal berulang | K3, R3 |
| 4 | Step-up segar untuk aksi sensitif | K4, R4 |
| 5 | Tutup celah pendataan email (register + confirm) | K5, R5 |
| 6 | Konteks permintaan (IP, perangkat) di email keamanan | R6 |
| 7 | Bucket rate limit terpisah untuk konfirmasi pemulihan | R7 |

## 1. Outcome & Aktor

- **Analis yang HP-nya hilang tapi menyimpan kode cadangan** memulihkan akses saat itu juga, tanpa menunggu dan tanpa admin.
- **Analis yang HP-nya hilang dan tidak punya kode cadangan** memulihkan lewat email, tetapi baru berlaku 24 jam kemudian. Pemilik asli punya waktu untuk membatalkan.
- **Admin SOC** tidak bisa dipulihkan lewat email. Jalurnya: kode cadangan, atau reset oleh admin lain.
- **Pemilik akun** langsung diberi tahu (email + kanal Telegram SOC) ketika ada yang menebak kode authenticator berkali-kali.
- **Admin SOC** harus memasukkan kode authenticator yang baru (maksimal 5 menit) sebelum mengubah role, status, kata sandi, atau authenticator user lain.
- **Pihak luar** tidak bisa mengetahui apakah sebuah email terdaftar lewat halaman daftar maupun verifikasi.

**Di luar cakupan (tetap):** "ingat perangkat ini", passkey/WebAuthn, daftar sesi aktif, SMS OTP, lokasi/kota dari IP (butuh layanan GeoIP; tidak ditebak).

## 2. Keputusan Arsitektur

### K1: Kode cadangan adalah pemulihan instan, bukan pengganti TOTP di setiap login

Level `aal2` hanya bisa diterbitkan Supabase lewat `mfa.challengeAndVerify` (K1 spec sebelumnya). Aplikasi tidak bisa menaikkan sesi ke `aal2` hanya karena kode cadangan cocok. Karena itu kode cadangan yang valid **menghapus semua faktor TOTP**, persis seperti pemulihan email, lalu pengguna memasang authenticator baru dan menerima 10 kode cadangan baru.

Bedanya dengan email: tidak ada masa tunggu. Kode cadangan hanya pernah ditampilkan kepada sesi `aal2` (bukti kepemilikan HP lama), jadi tingkat buktinya lebih tinggi daripada akses kotak masuk.

Format: 10 kode, masing-masing 10 karakter Crockford Base32 (50 bit), ditampilkan `XXXXX-XXXXX`. Disimpan sebagai `HMAC-SHA256(OTP_PEPPER, "backup:<userId>:<kode>")`, memakai pepper yang sudah ada. Input dinormalisasi: huruf besar, spasi dan tanda hubung dibuang, `O`→`0`, `I`/`L`→`1`.

### K2: Pemulihan email dijadwalkan 24 jam, bisa dibatalkan, dan ditutup untuk admin

Kode email yang benar tidak lagi langsung menghapus faktor. Kode itu membuat **permintaan pemulihan** berstatus `pending` dengan `execute_after = now() + 24 jam`, lalu:

- Email "pemulihan dijadwalkan" dikirim berisi tautan pembatalan (token acak 32 byte, disimpan sebagai SHA-256).
- Tautan membuka halaman dengan tombol **Batalkan Pemulihan** (POST). GET tidak pernah mengubah data, karena pemindai email membuka tautan secara otomatis.
- Verifikasi TOTP yang berhasil oleh pemilik akun **membatalkan otomatis** permintaan yang masih `pending` (bukti HP masih dipegang).
- Setelah 24 jam, pengguna masuk dengan kata sandi, membuka halaman pemulihan, dan menekan **Selesaikan Pemulihan**. Baru saat itu faktor dihapus. Tidak perlu cron.
- Role `admin` ditolak di langkah kirim kode (`409 ADMIN_RECOVERY_BLOCKED`), dengan petunjuk memakai kode cadangan atau meminta admin lain.

Kode cadangan dan reset admin juga membatalkan permintaan `pending` milik user yang sama.

### K3: Kegagalan TOTP dihitung terpisah dari percobaan

Limiter `mfa_verify_user` (10 per 10 menit) tetap ada untuk semua percobaan. Ditambah dua penghitung yang **hanya bertambah saat kode salah**:

| Penghitung | Ambang | Akibat |
|-----------|--------|--------|
| `mfa_fail_hour` | 5 kegagalan / 1 jam | Email peringatan + audit `mfa_failure_alert` + pesan Telegram SOC (sekali, tepat saat hitungan ke-5) |
| `mfa_fail_hour` | 15 kegagalan / 1 jam | Verifikasi TOTP dikunci sampai jendela berakhir (`423 MFA_LOCKED`) |
| `mfa_fail_day` | 30 kegagalan / 24 jam | Dikunci sampai jendela harian berakhir |

Pemeriksaan kunci memakai fungsi baru `peek_auth_rate_limit` yang membaca tanpa menambah. Peluang tebakan acak turun dari sekitar 0,43% per hari menjadi sekitar 0,009% per hari (30 tebakan × 3 kode sah ÷ 10⁶).

Risiko yang diterima: penyerang yang sudah tahu kata sandi bisa mengunci TOTP korban. Korban tetap bisa masuk lewat kode cadangan, dan email peringatan menyuruh ganti kata sandi.

Kanal Telegram memakai env opsional baru `TELEGRAM_SECURITY_CHAT_ID`. Jika kosong, notifikasi Telegram dilewati tanpa error. Pesan Telegram tidak memuat email lengkap (hanya nama + 3 huruf awal email) karena kanal itu bisa beranggota banyak.

### K4: Step-up segar dibaca dari klaim `amr` JWT

JWT Supabase memuat `amr: [{ method, timestamp }]`. Aksi sensitif mensyaratkan entri `method = "totp"` dengan umur ≤ 300 detik. Jika tidak terpenuhi, server menjawab `403 MFA_STEP_UP_REQUIRED` (kode yang sama dengan alur ganti HP yang sudah ada). Klien membuka dialog kode authenticator, memanggil `POST /api/auth/mfa/verify` yang sudah ada, lalu mengulang aksi.

Aksi sensitif:
- `PATCH /api/admin/users/[id]` (role, status)
- `DELETE /api/admin/users/[id]/mfa`
- `POST /api/admin/users/[id]/reset-password`
- `POST /api/auth/mfa/replace/start` (sebelumnya cukup `aal2`)
- `POST /api/auth/mfa/backup-codes` (buat ulang kode cadangan)

**Asumsi yang harus dibuktikan dulu (Task 0 di plan):** verifikasi TOTP ulang pada sesi `aal2` memperbarui `timestamp` entri `totp`. Jika ternyata tidak, rencana cadangan: tabel `auth_step_ups(user_id, session_id, verified_at)` diisi oleh route verify, dan `session_id` dibaca dari klaim JWT. Plan memuat kedua jalur; hanya satu yang dikerjakan.

Mode simulasi tidak memakai step-up (tidak ada TOTP di sana).

### K5: Register dan confirm menjawab sama untuk email terdaftar dan tidak

- **Register:** jika email sudah terdaftar dan mode verifikasi `required`, server menjawab **persis seperti pendaftaran baru** (`201`, `nextStep: "verify_email"`), lalu mengirim email ke pemilik alamat: "Ada yang mencoba mendaftar dengan email Anda". Email ini ikut limiter `email_send_address`. Mode `skipped_dev` tetap menjawab `409` agar pengembangan lokal tidak membingungkan.
- **Confirm:** `already_verified` dan `not_found` dijawab sama, `400 OTP_NOT_FOUND`, dengan pesan "Kode tidak berlaku. Jika akun Anda sudah aktif, langsung masuk saja."

## 3. Aturan Bisnis & Invarian

- [ ] R1.1 Setiap user punya paling banyak satu set kode cadangan aktif. Membuat set baru menghapus set lama dalam satu transaksi.
- [ ] R1.2 Satu kode cadangan hanya bisa dipakai sekali, dijamin oleh `UPDATE ... WHERE used_at IS NULL` atomik.
- [ ] R1.3 Kode cadangan dalam bentuk asli hanya ada di response pembuatan, tidak pernah di log, audit, atau database.
- [ ] R1.4 Pemakaian kode cadangan dibatasi 5 percobaan / 10 menit per user (`mfa_backup_user`).
- [ ] R2.1 Paling banyak satu permintaan pemulihan `pending` per user (partial unique index).
- [ ] R2.2 Faktor hanya dihapus lewat pemulihan email jika `status = 'pending'` dan `now() >= execute_after`, diputuskan oleh jam database.
- [ ] R2.3 User role `admin` tidak bisa membuat permintaan pemulihan email.
- [ ] R2.4 Pembatalan lewat token tidak butuh sesi. Token salah atau sudah dipakai dijawab sama: `404 RECOVERY_NOT_FOUND`.
- [ ] R3.1 Selama terkunci, kode TOTP tidak dikirim ke Supabase sama sekali.
- [ ] R3.2 Peringatan kegagalan terkirim tepat sekali per jendela jam (saat hitungan = 5).
- [ ] R4.1 Step-up hanya diterima dari klaim yang berasal dari token yang sudah divalidasi server (`loadVerifiedSession`).
- [ ] R5.1 Response register untuk email baru dan email terdaftar tidak bisa dibedakan dari status, bentuk body, maupun header.
- [ ] R6.1 Email `mfa_recovery`, "pemulihan dijadwalkan", "TOTP gagal berulang", dan "kode cadangan dipakai" memuat alamat IP dan ringkasan perangkat ("Chrome di Windows"). User-agent tidak dikenal ditulis "Perangkat tidak dikenali".
- [ ] R7.1 Konfirmasi pemulihan memakai bucket `mfa_recovery_confirm_ip` sendiri, terpisah dari `email_confirm_ip`.

## 4. Siklus Status

```
Permintaan pemulihan email:
  (tidak ada) --kode email benar--> pending
  pending --pembatalan token | TOTP berhasil | kode cadangan | reset admin--> cancelled
  pending --now() >= execute_after + tombol Selesaikan--> completed
  cancelled / completed: final

Kode cadangan:  aktif --dipakai--> used (final) | aktif --set baru dibuat--> dihapus
Kunci TOTP:     terbuka --gagal ke-15/jam atau ke-30/hari--> terkunci --jendela habis--> terbuka
```

Halaman `/login/otp/pemulihan` punya status: **memuat**, **gagal memuat** (tombol Coba Lagi), **belum ada permintaan** (minta kode email / pakai kode cadangan), **dijadwalkan** (waktu siap dalam WIB + tombol Batalkan), **siap** (tombol Selesaikan Pemulihan), **admin diblokir** (petunjuk kode cadangan / admin lain).

## 5. Model Data & Batas Kepercayaan

Migrasi `0010_auth_mfa_hardening.sql`, dijalankan pengguna di SQL Editor:

```
auth_backup_codes
  id UUID PK, user_id UUID FK auth.users ON DELETE CASCADE,
  code_hash TEXT CHECK hex64, used_at TIMESTAMPTZ NULL, created_at TIMESTAMPTZ DEFAULT now()
  UNIQUE (user_id, code_hash)

auth_mfa_recovery_requests
  id UUID PK, user_id UUID FK auth.users ON DELETE CASCADE,
  status TEXT CHECK IN ('pending','cancelled','completed') DEFAULT 'pending',
  execute_after TIMESTAMPTZ NOT NULL, cancel_token_hash TEXT NOT NULL CHECK hex64 UNIQUE,
  requested_ip INET NULL, requested_user_agent TEXT NULL CHECK length <= 300,
  created_at TIMESTAMPTZ DEFAULT now(), resolved_at TIMESTAMPTZ NULL
  UNIQUE INDEX (user_id) WHERE status = 'pending'

FUNCTION replace_auth_backup_codes(p_user_id UUID, p_hashes TEXT[]) RETURNS INTEGER
FUNCTION peek_auth_rate_limit(p_key TEXT, p_window_seconds INTEGER)
  RETURNS TABLE (hit_count INTEGER, retry_after_seconds INTEGER)
FUNCTION schedule_auth_mfa_recovery(p_user_id UUID, p_delay_seconds INTEGER, p_cancel_token_hash TEXT, p_ip INET, p_user_agent TEXT)
  RETURNS TABLE (id UUID, execute_after TIMESTAMPTZ)   -- membatalkan pending lama lalu insert, satu transaksi
FUNCTION complete_auth_mfa_recovery(p_user_id UUID)
  RETURNS TABLE (id UUID, status TEXT)                 -- 'completed' | 'not_ready' | 'none', jam database
```

Semua tabel: RLS aktif tanpa policy, `REVOKE ALL ... FROM PUBLIC, anon, authenticated`, hanya `service_role`. Semua fungsi `SECURITY INVOKER`, `SET search_path = ''`, `EXECUTE` hanya untuk `service_role` (pola migrasi 0008/0009).

Env baru (opsional): `TELEGRAM_SECURITY_CHAT_ID`, divalidasi zod sebagai integer (boleh negatif untuk grup). Konstanta: `RECOVERY_DELAY_SECONDS = 86_400`, `STEP_UP_MAX_AGE_SECONDS = 300`, `BACKUP_CODE_COUNT = 10`.

Route baru:

| Route | Sesi | Body (zod) | Limiter |
|-------|------|------------|---------|
| `POST /api/auth/mfa/backup-codes` | aal2 + step-up | kosong | `mfa_backup_generate_user` 5/jam |
| `POST /api/auth/mfa/backup/redeem` | aal1 | `{ code: string ≤ 20 }` | `mfa_backup_user` 5/10 mnt |
| `GET /api/auth/mfa/recover/status` | aal1 | – | – |
| `POST /api/auth/mfa/recover/complete` | aal1 | kosong | `mfa_recovery_confirm_ip` |
| `POST /api/auth/mfa/recover/cancel` | tanpa sesi | `{ token: string 43 karakter base64url }` | `mfa_recovery_cancel_ip` 20/10 mnt |

## 6. Acceptance Criteria

- **AC1** Given user baru selesai memasang authenticator, When kode TOTP pertama benar, Then layar menampilkan 10 kode cadangan sekali, dengan tombol Salin dan Unduh .txt, dan lanjut hanya setelah centang "Saya sudah menyimpan kode ini".
- **AC2** Given user di layar kode login, When memasukkan kode cadangan yang benar, Then semua faktor TOTP terhapus, audit `mfa_backup_code_used` tercatat, email peringatan terkirim, dan user diarahkan memasang authenticator baru.
- **AC3** Given kode cadangan yang sama dipakai dua kali (termasuk dua request paralel), Then tepat satu berhasil.
- **AC4** Given analis memasukkan kode email pemulihan yang benar, Then faktor **tidak** terhapus, status `pending` dengan waktu siap +24 jam, dan email berisi tautan pembatalan terkirim.
- **AC5** Given permintaan `pending`, When pemilik memasukkan kode TOTP benar di login, Then permintaan menjadi `cancelled` dan email "pemulihan dibatalkan" terkirim.
- **AC6** Given permintaan `pending` yang belum 24 jam, When Selesaikan ditekan, Then `409 RECOVERY_NOT_READY` dan faktor tetap ada.
- **AC7** Given user role `admin`, When meminta kode pemulihan email, Then `409 ADMIN_RECOVERY_BLOCKED` dan tidak ada email terkirim.
- **AC8** Given 5 kode TOTP salah dalam 1 jam, Then tepat satu email peringatan dan satu pesan Telegram terkirim. Given 15 salah, Then percobaan ke-16 dijawab `423 MFA_LOCKED` tanpa memanggil Supabase.
- **AC9** Given admin login 10 menit lalu, When mengubah role user lain, Then `403 MFA_STEP_UP_REQUIRED`; setelah memasukkan kode di dialog, aksi yang sama berhasil tanpa mengisi ulang form.
- **AC10** Given email yang sudah terdaftar, When didaftarkan ulang, Then status dan bentuk body sama dengan pendaftaran baru, dan pemilik email menerima pemberitahuan.
- **AC11** Given email `mfa_recovery` terkirim, Then memuat baris "Alamat IP" dan "Perangkat".
- **AC12** Given 30 percobaan salah di verifikasi email dari satu IP, Then konfirmasi pemulihan dari IP yang sama tetap diterima.
- **AC13** Semua UI baru punya status memuat, kosong, dan gagal; target sentuh ≥ 44px; dialog step-up bisa ditutup dengan Escape dan fokus kembali ke tombol pemicu.
