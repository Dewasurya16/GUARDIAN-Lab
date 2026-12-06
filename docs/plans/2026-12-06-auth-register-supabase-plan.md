# Implementation Plan: Registrasi Akun Analis Supabase (Tanpa Verifikasi Email)

- **Tanggal:** 2026-12-06
- **Spec Acuan:** `docs/specs/2026-12-06-auth-register-supabase-spec.md`
- **Metode:** Red-Green-Refactor TDD + Ports & Adapters

## Daftar Berkas yang Akan Dibuat / Diubah

| Aksi | File | Tanggung Jawab |
| --- | --- | --- |
| Edit | `src/lib/db/connection-mode.ts` | Tambah `isSupabaseAdminConfigured(rawEnv)` untuk mendeteksi `SUPABASE_SERVICE_ROLE_KEY` non-placeholder |
| Edit | `src/lib/auth/middleware-guard.ts` | Tambah `RegisterRequestSchema` dan tipe `RegisterRequestPayload` |
| Edit | `src/lib/auth/session.ts` | Re-export `RegisterRequestSchema` & `RegisterRequestPayload` |
| Edit | `src/lib/tools/web-rate-limiter.ts` | Ekspor `authRegisterRateLimiter = new SlidingWindowRateLimiter(5, 10 * 60_000)` |
| Baru | `src/lib/auth/register-analyst.ts` | Use-case murni `registerAnalystAccount(input, ports)` dengan rollback kompensasi & audit log |
| Baru | `src/app/api/auth/register/route.ts` | Route handler `POST /api/auth/register` (`runtime = "nodejs"`, CSRF, rate limit, Supabase Admin + SSR sign-in) |
| Edit | `src/app/login/page.tsx` | Baca `mode?: string` (`initialMode`), kirim `supabaseAdminReady` ke `LoginForm` |
| Edit | `src/app/login/login-3d-shell.tsx` | Perbarui deskripsi kartu auth agar mencakup masuk & pendaftaran akun analis |
| Edit | `src/app/login/login-form.tsx` | Tambah tab `Masuk` / `Daftar Akun` dan form registrasi standar lengkap dengan state UI |
| Baru | `src/app/register/page.tsx` | Alias server route yang redirect bersih ke `/login?mode=register` |
| Edit | `src/components/landing/lusion-guardians-landing.tsx` | Tambah item `Daftar Akun` (`/login?mode=register`) pada `FLOATING_MENU_LINKS` |
| Edit | `tests/auth-session.test.ts` | Tambah unit test untuk `RegisterRequestSchema`, `isSupabaseAdminConfigured`, dan `registerAnalystAccount` |
| Baru | `tests/register-route.test.ts` | Tambah integration test untuk `POST /api/auth/register` (happy path, duplikat 409, rollback 500, auto-signin fallback 201, CSRF 403, malformed JSON 422, rate limit 429, missing admin key 503, `Cache-Control: no-store`) |

## Langkah Eksekusi (TDD)

### Task 1: Schema Validasi Registrasi & Deteksi Admin Key
1. **RED:** Tambah test di `tests/auth-session.test.ts` untuk `RegisterRequestSchema` (payload valid, normalisasi email lowercase, syarat huruf+angka 8-72 karakter, ketidakcocokan `confirmPassword`, penghapusan field `role`/`is_active`) serta `isSupabaseAdminConfigured` (placeholder vs valid).
2. **GREEN:** Implementasikan `isSupabaseAdminConfigured` di `src/lib/db/connection-mode.ts` dan `RegisterRequestSchema` di `src/lib/auth/middleware-guard.ts` + re-export di `src/lib/auth/session.ts`.
3. **VERIFY:** Jalankan `pnpm exec vitest run tests/auth-session.test.ts`.

### Task 2: Use-Case Atomik `registerAnalystAccount` & API `POST /api/auth/register`
1. **RED:** Tambah unit test use-case di `tests/auth-session.test.ts` dan integration test route di `tests/register-route.test.ts`.
2. **GREEN:**
   - Tambahkan `authRegisterRateLimiter` di `src/lib/tools/web-rate-limiter.ts`.
   - Buat `src/lib/auth/register-analyst.ts` dengan dependency injection port (`createAuthUser`, `deleteAuthUser`, `insertUserProfile`, `appendAuditLog`, `signInWithPassword`) agar teruji 100% deterministik.
   - Buat `src/app/api/auth/register/route.ts` yang menghubungkan `createSupabaseAdminClient()` dan `createSupabaseServerClient()` ke use-case tersebut.
3. **VERIFY:** Jalankan `pnpm exec vitest run tests/auth-session.test.ts tests/register-route.test.ts tests/login-route.test.ts tests/supabase-migration-contract.test.ts`.

### Task 3: UI Registrasi pada Portal Autentikasi & Navigasi
1. **GREEN:**
   - Perbarui `src/app/login/page.tsx` dan `src/app/login/login-3d-shell.tsx`.
   - Perbarui `src/app/login/login-form.tsx` dengan tab `Masuk` | `Daftar Akun`, validasi klien ramah pengguna, penanganan state `supabaseReady` & `supabaseAdminReady`, spinner/loading state, error alert, serta auto-redirect atau fallback ke tab Masuk.
   - Buat `src/app/register/page.tsx` untuk redirect `/register` -> `/login?mode=register`.
   - Tambahkan entri `Daftar Akun` di `FLOATING_MENU_LINKS` pada `src/components/landing/lusion-guardians-landing.tsx`.
2. **VERIFY (Gate 2):**
   - `pnpm exec vitest run tests/auth-session.test.ts tests/register-route.test.ts tests/login-route.test.ts tests/supabase-migration-contract.test.ts`
   - `pnpm typecheck`
   - `pnpm lint`
   - `pnpm build`

## Catatan Konfigurasi Lingkungan
Untuk mengaktifkan registrasi langsung tanpa verifikasi email pada instance Supabase nyata, pastikan `.env.local` sudah mengisi ketiga variabel berikut dengan kredensial proyek Supabase asli:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (khusus server, tidak pernah terekspos ke browser)
