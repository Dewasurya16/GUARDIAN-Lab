# Plan: Penguatan OTP dan MFA (Gelombang 2)

**Goal**: Menutup jalur samping MFA (pemulihan, tebakan, aksi sensitif, pendataan email) sesuai tujuh saran review.
**Tech Stack**: Next.js App Router (route handlers `runtime = "nodejs"`), TypeScript, Supabase (Auth MFA + Postgres lewat service role), zod, Vitest, Resend.
**Spec**: `docs/specs/2026-12-07-auth-mfa-hardening-spec.md`

Perintah standar (jalankan dari `D:\` huruf besar, lihat catatan memori Vitest):
- Tes satu file: `npx vitest run tests/<file>.test.ts`
- Semua: `npm run typecheck` lalu `npm test` lalu `npm run lint`
- `npm run build` hanya jika port 3000 kosong (dev server tidak jalan).

Prasyarat: perubahan reCAPTCHA yang sedang di-stage di `main` di-commit atau dipindah lebih dulu, lalu pekerjaan ini berjalan di branch `feat/mfa-hardening`.

---

### Task 0: Spike, apakah `amr.timestamp` diperbarui saat TOTP diverifikasi ulang (sekali pakai)

**Files**: skrip sementara di scratchpad, tidak di-commit.

**Steps**:
- [ ] Masuk di dev (akun uji dengan TOTP), catat `amr` dari access token (decode bagian payload).
- [ ] Tunggu > 60 detik, panggil `POST /api/auth/mfa/verify` dengan kode baru dari sesi yang sama, decode token baru.
- [ ] **Jika** `timestamp` entri `totp` bertambah: pakai Jalur A di Task 6. **Jika tidak**: pakai Jalur B. Catat hasilnya di bagian "Hasil Spike" di bawah plan ini sebelum lanjut.

---

### Task 1: Migrasi 0010

**Files**:
- Create: `supabase/migrations/0010_auth_mfa_hardening.sql`
- Modify: `src/lib/db/database.types.ts` (tambah dua tabel dan empat fungsi, tulis manual sesuai pola yang ada)

**Produces** (SQL, persis seperti spec bagian 5): tabel `auth_backup_codes`, `auth_mfa_recovery_requests`; fungsi `replace_auth_backup_codes`, `peek_auth_rate_limit`, `schedule_auth_mfa_recovery`, `complete_auth_mfa_recovery`. Jalur B Task 0 menambah tabel `auth_step_ups(user_id UUID, session_id UUID, verified_at TIMESTAMPTZ, PRIMARY KEY (user_id, session_id))`.

**Steps**:
- [ ] Tulis migrasi dengan `BEGIN/COMMIT`, `IF NOT EXISTS`, `CREATE OR REPLACE`, REVOKE/GRANT pola 0008.
- [ ] `complete_auth_mfa_recovery`: `SELECT ... FOR UPDATE` baris pending; tidak ada → `'none'`; `execute_after > now()` → `'not_ready'`; selain itu set `status='completed', resolved_at=now()` → `'completed'`.
- [ ] Pengguna menjalankan di SQL Editor. Claude memverifikasi read-only lewat REST: `select id from auth_backup_codes limit 1` dan `rpc peek_auth_rate_limit` mengembalikan 0 baris/0 hit tanpa error.
- [ ] `npm run typecheck` → 0 error. Commit `feat(db): add backup codes, delayed MFA recovery and rate limit peek`.

---

### Task 2: Limiter, `peek` dan bucket baru (saran 7)

**Files**:
- Modify: `src/lib/auth/shared-rate-limiter.ts`, `src/lib/tools/web-rate-limiter.ts`, `src/app/api/auth/mfa/recover/confirm/route.ts`
- Test: `tests/shared-rate-limiter.test.ts` (buat jika belum ada)

**Produces**:
- `RateLimitStore.peek(bucketKey: string, windowSeconds: number): Promise<{ hits: number; retryAfterSeconds: number }>`
- `SharedRateLimiter.peek(key: string): Promise<{ hits: number; retryAfterSeconds: number }>` (fallback: `SlidingWindowRateLimiter.count(key, now?)` baru)
- Ekspor baru: `mfaRecoveryConfirmIpRateLimiter("mfa_recovery_confirm_ip", 30, 10m)`, `mfaRecoveryCancelIpRateLimiter("mfa_recovery_cancel_ip", 20, 10m)`, `mfaFailureHourly("mfa_fail_hour", 15, 60m)`, `mfaFailureDaily("mfa_fail_day", 30, 24h)`, `mfaBackupRedeemRateLimiter("mfa_backup_user", 5, 10m)`, `mfaBackupGenerateRateLimiter("mfa_backup_generate_user", 5, 60m)`

**Steps**:
- [ ] RED: `peek` tidak menambah hitungan (dua kali `peek` setelah satu `check` tetap 1); store melempar error → fallback dipakai.
- [ ] GREEN, lalu ganti `emailCodeConfirmIpRateLimiter` di `recover/confirm` menjadi `mfaRecoveryConfirmIpRateLimiter`.
- [ ] Tes + typecheck hijau. Commit `feat(auth): add rate limit peek and split recovery bucket`.

---

### Task 3: Konteks permintaan di email (saran 6)

**Files**:
- Create: `src/lib/http/client-context.ts`
- Modify: `src/lib/email/otp-code.ts`, `src/lib/email/security-alert.ts`, `src/app/api/auth/mfa/recovery-deps.ts`, `src/features/auth-mfa/supabase-mfa-port.ts`
- Test: `tests/client-context.test.ts`, `tests/email-otp-code.test.ts`, `tests/security-alert-email.test.ts`

**Produces**:
- `interface ClientContext { ipAddress: string | null; device: string }`
- `summarizeUserAgent(ua: string | null): string` → `"<Browser> di <OS>"` untuk Chrome, Edge, Firefox, Safari, Opera × Windows, macOS, Android, iOS, Linux; selain itu `"Perangkat tidak dikenali"`.
- `readClientContext(request: Request): ClientContext`
- `sendOtpCodeEmail(input & { context?: ClientContext })`, `sendSecurityAlertEmail(input & { context?: ClientContext })`: jika `context` ada, `facts` bertambah `Alamat IP` (atau "Tidak tercatat") dan `Perangkat`.
- `createSupabaseMfaPort(context: { ipAddress: string | null; device?: string })`

**Steps**:
- [ ] RED: UA Chrome Windows, Safari iPhone, string kosong, UA 2.000 karakter (dipotong sebelum regex); email `mfa_recovery` memuat "Alamat IP".
- [ ] GREEN. Edge (`Edg/`) harus dicek sebelum Chrome.
- [ ] Tes + typecheck hijau. Commit `feat(email): include request IP and device in security emails`.

---

### Task 4: Jenis peringatan baru + notifikasi Telegram SOC

**Files**:
- Create: `src/lib/telegram/security-notify.ts`
- Modify: `src/lib/email/security-alert.ts`, `src/features/soc-workspace/audit-action-label.ts`, `.env.example`, `src/features/auth-mfa/mfa-service.ts` (union `MfaAuditAction`)
- Test: `tests/telegram-security-notify.test.ts`, `tests/audit-action-label.test.ts`

**Produces**:
- `SecurityAlertKind` + `"recovery_scheduled" | "recovery_cancelled" | "totp_failures" | "backup_code_used" | "backup_codes_generated" | "registration_attempt"`. `recovery_scheduled` menerima `action: { label: "Batalkan Pemulihan", url }`.
- `MfaAuditAction` + `"mfa_recovery_scheduled" | "mfa_recovery_cancelled" | "mfa_backup_code_used" | "mfa_backup_codes_generated" | "mfa_failure_alert" | "mfa_locked"`, masing-masing berlabel Indonesia di `audit-action-label.ts`.
- `notifySecurityChannel(input: { title: string; fullName: string; email: string; detail: string }, send?: typeof telegramApi): Promise<void>`: tidak pernah melempar; tanpa `TELEGRAM_SECURITY_CHAT_ID` tidak melakukan apa-apa; email dimasking `abc***@domain`.

**Steps**:
- [ ] RED: env kosong → `send` tidak dipanggil; env bukan angka → tidak dipanggil + log warn; `send` melempar → fungsi tetap resolve; teks tidak memuat email lengkap.
- [ ] GREEN. Tambah `TELEGRAM_SECURITY_CHAT_ID=` (kosong) di `.env.example`.
- [ ] Tes + typecheck hijau. Commit `feat(auth): add security alert kinds and SOC Telegram notice`.

---

### Task 5: Peringatan dan kunci kegagalan TOTP (saran 3)

**Files**:
- Modify: `src/features/auth-mfa/mfa-service.ts`, `src/features/auth-mfa/mfa-responses.ts`, `src/app/api/auth/mfa/verify/route.ts`, `src/app/api/auth/mfa/replace/confirm/route.ts`, `src/app/login/otp/mfa-challenge-form.tsx`
- Test: `tests/auth-mfa-service.test.ts`, `tests/auth-mfa-responses.test.ts`

**Interfaces**:
- **Consumes**: `SharedRateLimiter.peek`, `mfaFailureHourly`, `mfaFailureDaily` (Task 2); `notifySecurityChannel` (Task 4).
- **Produces**:
  - `interface TotpFailureGuard { lockedFor(userId: string): Promise<number>; record(userId: string): Promise<{ hourlyFailures: number }> }` (`lockedFor` = detik sisa, 0 jika terbuka)
  - `FAILURE_ALERT_AT = 5`
  - Input `verifyTotpCode` dan `confirmTotpReplacement` + `failures: TotpFailureGuard`, `onFailureAlert: (user: { id: string; email: string }) => Promise<void>`
  - `VerifyTotpResult` + `{ outcome: "locked"; retryAfterSeconds: number }` → `423 MFA_LOCKED`, pesan: "Terlalu banyak kode salah. Verifikasi dikunci sementara. Pakai kode cadangan atau tunggu {menit} menit."
  - `createTotpFailureGuard(): TotpFailureGuard` di `verify/route.ts` (hourly ≥ 15 atau daily ≥ 30 → `retryAfterSeconds` terbesar)

**Steps**:
- [ ] RED: terkunci → `challengeAndVerify` tidak dipanggil; gagal ke-5 → `onFailureAlert` sekali; gagal ke-6 → tidak lagi; kode benar → `record` tidak dipanggil.
- [ ] GREEN. `onFailureAlert` di route: email `totp_failures` + audit `mfa_failure_alert` + `notifySecurityChannel`. Saat mengunci: audit `mfa_locked`.
- [ ] UI: `mfa-challenge-form.tsx` menampilkan pesan 423 dan tautan "Pakai kode cadangan" (target Task 9; sementara ke `/login/otp/pemulihan`).
- [ ] Tes + typecheck hijau. Commit `feat(auth): alert and lock after repeated TOTP failures`.

---

### Task 6: Step-up segar, sisi server (saran 4)

**Files**:
- Modify: `src/lib/auth/assurance.ts`, `src/lib/auth/session.ts`, `src/app/api/admin/guard.ts`, `src/app/api/admin/users/[id]/route.ts`, `src/app/api/admin/users/[id]/mfa/route.ts`, `src/app/api/admin/users/[id]/reset-password/route.ts`, `src/features/auth-mfa/mfa-service.ts` (`startTotpReplacement`), `src/features/auth-mfa/supabase-mfa-port.ts`
- Test: `tests/auth-assurance.test.ts`, `tests/auth-session-mfa.test.ts`, `tests/admin-mfa-reset-route.test.ts`, `tests/auth-mfa-service.test.ts`

**Produces**:
- `STEP_UP_MAX_AGE_SECONDS = 300`
- Jalur A: `readTotpVerifiedAt(token: string): Date | null` (entri `amr` `method === "totp"` dengan `timestamp` terbesar; klaim rusak → null). Jalur B: `readSessionId(token): string | null` + store `auth_step_ups`, diisi `verify/route.ts` setelah sukses.
- `AssuranceLevels.totpVerifiedAt: Date | null`; `AnalystSession.mfaVerifiedAt: Date | null` (simulasi: null).
- `isStepUpFresh(verifiedAt: Date | null, now: Date): boolean`
- `guardAdminRequest(request, { write: boolean; stepUp?: boolean })` → `403 MFA_STEP_UP_REQUIRED` jika `stepUp` dan tidak segar (simulasi dilewati).
- `MfaPort.getAssurance()` mengembalikan `totpVerifiedAt`; `startTotpReplacement` memakai `isStepUpFresh`.

**Steps**:
- [ ] RED: token tanpa `amr`, `amr` berisi password saja, totp 299 detik (segar) dan 301 detik (basi), timestamp bukan angka; guard dengan `stepUp: true` dan sesi basi → 403.
- [ ] GREEN, tambahkan `stepUp: true` ke ketiga route admin.
- [ ] Tes + typecheck hijau. Commit `feat(auth): require fresh TOTP step-up for sensitive admin actions`.

---

### Task 7: Step-up, sisi klien

**Files**:
- Create: `src/components/auth/step-up-dialog.tsx`, `src/components/auth/use-step-up.ts`
- Modify: `src/app/dashboard/users/users-client.tsx`, `src/app/dashboard/keamanan/security-client.tsx`
- Test: `tests/step-up-dialog.test.tsx`

**Produces**:
- `useStepUp(): { run<T>(action: () => Promise<Response>): Promise<Response>; dialog: React.ReactNode }`. Jika response `403` dengan `error.code === "MFA_STEP_UP_REQUIRED"`: buka dialog, tunggu kode benar (`POST /api/auth/mfa/verify`), ulangi `action` sekali. Dibatalkan → mengembalikan response 403 asli.
- `StepUpDialog`: `role="dialog"`, `aria-modal`, judul "Konfirmasi dengan kode authenticator", memakai `OneTimeCodeField`; tombol "Konfirmasi" dan "Batal" ≥ 44px; Escape menutup; fokus kembali ke pemicu; status memuat/gagal/terkunci (423).

**Steps**:
- [ ] RED: 403 step-up → dialog terbuka; kode benar → action dipanggil ulang tepat sekali; Escape → mengembalikan 403 asli; 200 langsung → dialog tidak muncul.
- [ ] GREEN, bungkus semua `fetch` mutasi di `users-client.tsx` dan tombol "Ganti HP" di `security-client.tsx` dengan `run`.
- [ ] Tes + typecheck hijau. Cek visual dengan route preview + CDP (lihat memori "Visual check of authed pages"). Commit `feat(ui): add TOTP step-up dialog for sensitive actions`.

---

### Task 8: Kode cadangan, pembuatan (saran 1a)

**Files**:
- Create: `src/features/auth-mfa/backup-codes.ts`, `src/features/auth-mfa/supabase-backup-store.ts`, `src/app/api/auth/mfa/backup-codes/route.ts`, `src/app/login/otp/backup-codes-panel.tsx`
- Modify: `src/features/auth-mfa/mfa-service.ts` (`verifyTotpCode` saat `enrolled`), `src/features/auth-mfa/mfa-responses.ts`, `src/app/login/otp/daftar/mfa-enroll-form.tsx`, `src/app/dashboard/keamanan/page.tsx`, `src/app/dashboard/keamanan/security-client.tsx`
- Test: `tests/auth-backup-codes.test.ts`, `tests/auth-mfa-service.test.ts`

**Produces**:
- `BACKUP_CODE_COUNT = 10`, `generateBackupCodes(draw?: (n: number) => Buffer): string[]` (format `XXXXX-XXXXX`), `normalizeBackupCode(raw: string): string | null`, `hashBackupCode(userId: string, code: string, pepper: string): string`
- `interface BackupCodeStore { replaceAll(userId: string, hashes: string[]): Promise<void>; redeem(userId: string, hash: string): Promise<boolean>; remaining(userId: string): Promise<number> }`
- `issueBackupCodes(deps: { store: BackupCodeStore; pepper: string }, userId: string): Promise<string[]>`
- `VerifyTotpResult.verified` + `backupCodes?: string[]` (hanya saat `enrolled`); response `{ ok, enrolled, backupCodes? }`.
- `POST /api/auth/mfa/backup-codes` (step-up segar) → `{ ok: true, backupCodes: string[] }`, audit `mfa_backup_codes_generated`, email `backup_codes_generated`.
- `BackupCodesPanel({ codes, onDone })`: daftar monospace, tombol "Salin Semua Kode" dan "Unduh .txt", centang "Saya sudah menyimpan kode ini" sebelum "Lanjut ke Dashboard" aktif.

**Steps**:
- [ ] RED: 10 kode unik; normalisasi `abcde fghjk`, `O`→`0`; hash beda untuk user beda; `issueBackupCodes` memanggil `replaceAll` dengan 10 hash dan tidak pernah menyimpan plain text.
- [ ] GREEN. Halaman Keamanan menampilkan "Sisa kode cadangan: N" dan tombol "Buat Kode Cadangan Baru" (lewat `useStepUp`). N = 0 → peringatan kuning.
- [ ] Tes + typecheck hijau. Commit `feat(auth): generate one-time backup codes`.

---

### Task 9: Kode cadangan, pemakaian (saran 1b)

**Files**:
- Create: `src/app/api/auth/mfa/backup/redeem/route.ts`
- Modify: `src/features/auth-mfa/mfa-service.ts`, `src/features/auth-mfa/mfa-responses.ts`, `src/app/login/otp/mfa-challenge-form.tsx`
- Test: `tests/auth-mfa-service.test.ts`, `tests/auth-mfa-responses.test.ts`

**Produces**:
- `redeemBackupCode(deps: { port: MfaPort; store: BackupCodeStore; pepper: string }, input: { rawCode: string }): Promise<{ outcome: "recovered" | "invalid" | "malformed" | "no_session" | "not_enrolled" }>`. Saat berhasil: hapus semua faktor TOTP, audit `mfa_backup_code_used`, email `backup_code_used`. (Pembatalan pemulihan pending ditambahkan di Task 12.)
- Response: `200 { ok: true, next: "enroll" }`, `400 BACKUP_CODE_INVALID` ("Kode cadangan tidak cocok atau sudah dipakai."), `429` dari limiter.
- `mfa-challenge-form.tsx`: tautan "Pakai kode cadangan" mengganti input 6 digit dengan input teks 11 karakter (`autoComplete="off"`, `autoCapitalize="characters"`).

**Steps**:
- [ ] RED: kode benar → faktor terhapus; `redeem` mengembalikan false → `invalid` dan tidak ada faktor yang dihapus; dua redeem paralel dengan store palsu atomik → satu sukses.
- [ ] GREEN (route pakai `mfaBackupRedeemRateLimiter` per user).
- [ ] Tes + typecheck hijau. Commit `feat(auth): sign in recovery with backup codes`.

---

### Task 10: Pemulihan email dijadwalkan, inti dan route (saran 2)

**Files**:
- Create: `src/features/auth-mfa/recovery-schedule.ts`, `src/features/auth-mfa/supabase-recovery-store.ts`, `src/app/api/auth/mfa/recover/status/route.ts`, `src/app/api/auth/mfa/recover/complete/route.ts`, `src/app/api/auth/mfa/recover/cancel/route.ts`
- Modify: `src/features/auth-mfa/mfa-service.ts` (`requestMfaRecoveryCode`, `confirmMfaRecovery`), `src/features/auth-mfa/mfa-responses.ts`, `src/features/auth-mfa/supabase-mfa-port.ts` (`getUser` ikut mengembalikan `role`), `src/app/api/auth/mfa/recovery-deps.ts`, `src/app/api/auth/mfa/recover/confirm/route.ts`
- Test: `tests/auth-mfa-recovery-schedule.test.ts`, `tests/auth-mfa-service.test.ts`

**Produces**:
- `RECOVERY_DELAY_SECONDS = 86_400`
- `interface RecoveryStore { schedule(input: { userId: string; cancelTokenHash: string; ipAddress: string | null; userAgent: string | null }): Promise<{ id: string; executeAfter: Date }>; status(userId: string): Promise<{ state: "none" } | { state: "pending"; executeAfter: Date }>; complete(userId: string): Promise<"completed" | "not_ready" | "none">; cancelPending(userId: string, reason: "token" | "totp_verified" | "backup_code" | "admin_reset" | "user"): Promise<boolean>; cancelByToken(tokenHash: string): Promise<{ userId: string } | null> }`
- `MfaPort.getUser()` → `{ id; email; role: AnalystRole } | null`
- `requestMfaRecoveryCode` + status `"admin_blocked"` → `409 ADMIN_RECOVERY_BLOCKED`.
- `confirmMfaRecovery` → `{ outcome: "scheduled"; executeAfter: Date }` (tidak lagi menghapus faktor); email `recovery_scheduled` dengan tautan `${appUrl}/login/otp/batal-pemulihan?token=<token>`.
- `completeMfaRecovery(deps, userId)` → `"recovered" | "not_ready" | "none"`; `"recovered"` menghapus faktor (logika lama dipindah ke sini).
- `cancelRecoveryByToken(deps, rawToken)` → `"cancelled" | "not_found"`; email `recovery_cancelled`.

**Steps**:
- [ ] RED: admin → `admin_blocked` tanpa `issueOtp`; kode benar → `schedule` dipanggil, `adminDeleteFactor` **tidak**; `complete` `not_ready` → faktor tetap; token salah dan token terpakai → jawaban sama.
- [ ] GREEN. Token: `randomBytes(32).toString("base64url")`, disimpan `sha256` hex.
- [ ] Tes + typecheck hijau. Commit `feat(auth): delay email MFA recovery by 24 hours with cancel link`.

---

### Task 11: Pemulihan email, UI

**Files**:
- Create: `src/app/login/otp/batal-pemulihan/page.tsx`, `src/app/login/otp/batal-pemulihan/cancel-recovery-form.tsx`
- Modify: `src/app/login/otp/pemulihan/mfa-recovery-form.tsx`, `src/app/login/otp/pemulihan/page.tsx`
- Test: `tests/mfa-recovery-form.test.tsx`

**Produces**: status halaman pemulihan dan halaman pembatalan sesuai spec bagian 4. Waktu siap ditampilkan `id-ID`, zona `Asia/Jakarta`. Halaman batal: tombol "Batalkan Pemulihan" (POST), hasil sukses "Pemulihan dibatalkan. Authenticator Anda tetap aktif. Segera ganti kata sandi.", gagal 404 "Tautan pembatalan tidak berlaku atau sudah dipakai."

**Steps**:
- [ ] RED: render per status (memuat, gagal, none, pending, siap, admin diblokir); tombol Selesaikan hanya ada saat siap.
- [ ] GREEN. Pastikan `/login/otp/batal-pemulihan` bisa dibuka tanpa sesi (cek `src/lib/auth/middleware-guard.ts`; ubah hanya jika perlu, file itu sedang punya perubahan reCAPTCHA).
- [ ] Tes + typecheck hijau. Cek visual mobile 360px. Commit `feat(ui): scheduled recovery status and cancel page`.

---

### Task 12: Pembatalan otomatis

**Files**:
- Modify: `src/features/auth-mfa/mfa-service.ts` (`verifyTotpCode`, `redeemBackupCode`), `src/app/api/auth/mfa/verify/route.ts`, `src/app/api/auth/mfa/backup/redeem/route.ts`, `src/app/api/admin/users/[id]/mfa/route.ts`
- Test: `tests/auth-mfa-service.test.ts`, `tests/admin-mfa-reset-route.test.ts`

**Interfaces**: `verifyTotpCode` input dan deps `redeemBackupCode` + `recovery: Pick<RecoveryStore, "cancelPending">` (dari Task 10). TOTP sukses (bukan enrol) → `cancelPending(userId, "totp_verified")`; kode cadangan sukses → `cancelPending(userId, "backup_code")`; jika true → email `recovery_cancelled` + audit `mfa_recovery_cancelled`. Reset admin → `cancelPending(targetId, "admin_reset")`.

**Steps**:
- [ ] RED: TOTP sukses + pending → dibatalkan + email; TOTP sukses tanpa pending → tidak ada email; TOTP gagal → `cancelPending` tidak dipanggil; kode cadangan sukses → `cancelPending(…, "backup_code")`.
- [ ] GREEN. Tes + typecheck hijau. Commit `feat(auth): cancel pending recovery when the owner proves possession`.

---

### Task 13: Tutup celah pendataan email (saran 5)

**Files**:
- Modify: `src/lib/auth/register-analyst.ts`, `src/app/api/auth/register/route.ts`, `src/features/auth-otp/verification-response.ts`, `src/app/login/email-code-step.tsx`
- Test: `tests/register-analyst.test.ts` (atau file tes register yang ada), `tests/auth-email-verification-response.test.ts`, `tests/email-code-step.test.ts`

**Produces**:
- `RegisterAnalystPorts.notifyExistingOwner(email: string): Promise<void>` (tidak pernah melempar; memakai `emailCodeSendAddressRateLimiter`, email `registration_attempt`).
- Mode `required` + `duplicate_email` → hasil identik dengan sukses `nextStep: "verify_email"`. Body sukses dibuang dari field yang tidak bisa dipalsukan (mis. `user.id`) jika ada.
- `verificationResponse`: `already_verified` dan `not_found` → `400 OTP_NOT_FOUND`, "Kode tidak berlaku. Jika akun Anda sudah aktif, langsung masuk saja."

**Steps**:
- [ ] RED: snapshot status + kunci body untuk email baru vs terdaftar harus sama; `skipped_dev` tetap 409; confirm untuk akun terverifikasi → 400.
- [ ] GREEN, sesuaikan `email-code-step.tsx` jika masih bergantung pada `already_verified`.
- [ ] Tes + typecheck hijau. Commit `fix(auth): stop register and confirm from revealing registered emails`.

---

### Task 14: Dokumen operasional dan verifikasi akhir

**Files**:
- Modify: `docs/runbooks/auth-otp-production-checklist.md` (migrasi 0010, `TELEGRAM_SECURITY_CHAT_ID`, uji asap kode cadangan, pemulihan terjadwal, step-up), `docs/runbooks/mfa-break-glass.md` (admin tidak bisa pulih via email), `docs/specs/2026-12-07-auth-otp-mfa-spec.md` (hapus "kode cadangan" dari daftar di luar cakupan, rujuk spec ini)

**Steps**:
- [ ] `npm run typecheck` → exit 0
- [ ] `npm test` → semua lulus
- [ ] `npm run lint` → 0 error
- [ ] `npm run build` (hanya jika port 3000 kosong) → exit 0
- [ ] Uji manual di dev: AC1, AC2, AC4, AC5, AC7, AC9.
- [ ] Commit `docs(auth): update runbooks for MFA hardening`.

---

## Hasil Spike (diisi setelah Task 0)

- Dijalankan 2026-12-08 terhadap Supabase dev (user uji sementara, sudah dihapus).
- Verifikasi TOTP ulang pada sesi `aal2` yang sama (`session_id` tidak berubah) memperbarui `amr[method=totp].timestamp` (1796664850 → 1796664873). Entri `password` tetap.
- Jalur yang dipilih: **A** (baca `amr` dari JWT). Tabel `auth_step_ups` tidak dibuat.
