# Capability Spec: Registrasi Akun Analis Terhubung ke Supabase (Tanpa Verifikasi Email)

- **Tanggal:** 2026-12-06
- **Klasifikasi:** Architectural (Auth + Supabase Provisioning + API Route + Portal UI)
- **Workspace:** `C:\Users\KJG\GUARDIAN-Lab`
- **Status:** Menunggu Persetujuan Pengguna (Gate 1)

## 1. Tujuan & Ringkasan Fitur

Menambahkan alur registrasi akun analis standar yang terhubung langsung ke **Supabase Auth** dan tabel **`public.user_profiles`** tanpa memerlukan verifikasi tautan email (SMTP). Setelah registrasi berhasil, pengguna langsung memperoleh sesi aktif di browser dan diarahkan ke `/dashboard` (atau `redirectTarget` yang aman).

## 2. Alasan Arsitektur (Kenapa Server-Side Provisioning?)

Pada skema `supabase/migrations/0001_init_cybersec.sql`:
1. `public.user_profiles` mengaktifkan **Row-Level Security (RLS)** dan tidak memiliki policy `INSERT` untuk `anon` maupun `authenticated`.
2. `getCurrentAnalystSession()` dan `POST /api/auth/login` mensyaratkan baris `public.user_profiles` dengan `is_active = true`.
3. Supabase `signUp()` standar dari browser akan tertahan jika project Supabase mengaktifkan *Confirm Email* dan tetap tidak dapat menyisipkan baris `user_profiles` dari sisi klien.

Solusi tanpa perubahan migrasi SQL:
- Endpoint server-only **`POST /api/auth/register`** menggunakan `createSupabaseAdminClient()` (`SUPABASE_SERVICE_ROLE_KEY`) untuk:
  1. Membuat akun di `auth.users` dengan `email_confirm: true` (langsung terkonfirmasi, tanpa email verifikasi).
  2. Menyisipkan baris profil ke `public.user_profiles` dengan `role = "soc_analyst"` dan `is_active = true` yang **dikunci ketat di server** (tidak dapat di-override klien).
  3. Melakukan **kompensasi rollback** (`auth.admin.deleteUser(userId)`) secara otomatis jika insert `user_profiles` gagal agar tidak pernah ada akun `auth.users` yatim.
  4. Mencatat event `analyst_registered` ke tabel append-only `public.audit_logs`.
- Selanjutnya endpoint memanggil `createSupabaseServerClient().auth.signInWithPassword({ email, password })` agar cookie sesi SSR Supabase langsung terpasang di respons HTTP dan pengguna masuk otomatis ke ruang operasi.

## 3. Batasan Keamanan (OWASP & Anti-Abuse)

1. **Same-Origin Check (CSRF):** Validasi `isSameOrigin(request)` menolak permintaan lintas origin (`403 FORBIDDEN_ORIGIN`).
2. **Rate Limiting:** `SlidingWindowRateLimiter` khusus registrasi (`5` percobaan per `10 menit` per IP) mengembalikan `429 RATE_LIMITED` beserta header `Retry-After`.
3. **Validasi Batas Kepercayaan (Zod):** `RegisterRequestSchema` memvalidasi:
   - `fullName`: `2..100` karakter (trimmed).
   - `department`: opsional, default `"SOC"`, maksimal `80` karakter.
   - `email`: format email valid, dinormalisasi `.trim().toLowerCase()`.
   - `password`: `8..72` karakter, wajib memuat minimal 1 huruf dan 1 angka (spasi dipertahankan utuh seperti pada `login/route.ts`).
   - `confirmPassword`: wajib sama persis dengan `password`.
   - Properti ilegal seperti `role` atau `is_active` dari payload klien diabaikan (stripped) dan tidak pernah dipakai.
4. **Error Hygiene & Cache Control:**
   - JSON tidak valid mengembalikan `422 VALIDATION_ERROR`.
   - Pesan error internal Supabase/Postgres tidak pernah dibocorkan ke respons klien atau log berisi kata sandi.
   - Semua respons membawa `Cache-Control: no-store`.
5. **Validasi IP `INET`:** Alamat IP dari `x-forwarded-for` / `x-real-ip` divalidasi dengan `isIP()` dari `node:net` sebelum ditulis ke `audit_logs.ip_address` (fallback `null`).
6. **Zero Admin Leak di Client:** `createSupabaseAdminClient()` hanya diimpor di file server (`src/app/api/auth/register/route.ts`), tetap lolos uji kontrak `tests/supabase-migration-contract.test.ts`.

## 4. Kontrak API: `POST /api/auth/register`

### Request Body (`application/json`)
```json
{
  "fullName": "Budi Santoso",
  "department": "SOC",
  "email": "budi@instansi.go.id",
  "password": "PasswordAman123",
  "confirmPassword": "PasswordAman123"
}
```

### Responses
| HTTP | Kondisi | Body |
| --- | --- | --- |
| `201 Created` | Akun + profil dibuat, sesi otomatis aktif | `{ ok: true, mode: "supabase", role: "soc_analyst", signedIn: true, user: { id, email, fullName, department }, requestId }` |
| `201 Created` | Akun + profil dibuat, namun auto-sign-in gagal sementara | `{ ok: true, mode: "supabase", role: "soc_analyst", signedIn: false, message: "...", user: { id, email, fullName, department }, requestId }` |
| `403 Forbidden` | Permintaan lintas origin (`!isSameOrigin`) | `{ error: { code: "FORBIDDEN_ORIGIN", message, requestId } }` |
| `409 Conflict` | Email sudah terdaftar di Supabase Auth / `user_profiles` | `{ error: { code: "EMAIL_ALREADY_REGISTERED", message, requestId } }` |
| `422 Unprocessable Entity` | JSON rusak atau gagal validasi `RegisterRequestSchema` | `{ error: { code: "VALIDATION_ERROR", message, details?, requestId } }` |
| `429 Too Many Requests` | Melewati batas rate limit IP (`Retry-After` header) | `{ error: { code: "RATE_LIMITED", message, requestId } }` |
| `503 Service Unavailable` | `NEXT_PUBLIC_SUPABASE_URL` / `ANON_KEY` atau `SUPABASE_SERVICE_ROLE_KEY` belum dikonfigurasi (atau masih placeholder) | `{ error: { code: "SUPABASE_NOT_CONFIGURED" | "SUPABASE_ADMIN_NOT_CONFIGURED", message, requestId } }` |
| `500 Internal Server Error` | Gagal membuat akun / gagal insert profil (sudah di-rollback) | `{ error: { code: "AUTH_PROVISION_FAILED" | "PROFILE_CREATION_FAILED" | "INTERNAL_ERROR", message, requestId } }` |

## 5. Spesifikasi UI & Aksesibilitas

1. **Switcher Mode di `/login`:**
   - Menambahkan tab aksesibel (`role="tablist"`, `role="tab"`, `aria-selected`) dengan dua pilihan: **`Masuk`** dan **`Daftar Akun`** di bagian atas `LoginForm`.
   - Mendukung query parameter `/login?mode=register` dan rute alias `/register` yang me-redirect bersih ke `/login?mode=register` (dengan membawa `next` jika valid).
   - Menambahkan tautan **`Daftar Akun`** (`/login?mode=register`) pada menu navigasi mengambang di halaman landing (`FLOATING_MENU_LINKS`).
2. **Desain Konsisten Editorial Light & Dark Mode:**
   - Menggunakan token tema resmi `GUARDIAN-Lab` (`bg-canvas`, `bg-surface`, `bg-tag`, `border-hairline`, `text-ink`, `text-stone`, `bg-terracotta`, `hover:bg-terracotta-hover`, `text-terracotta-fg`, `--status-danger-*`, `--status-warn-*`, `--accent-tint-*`).
   - Tinggi tombol/tab/input minimal `min-h-11` (`44px`), fokus keyboard jelas (`focus-visible:outline-2`), tanpa em dash (`—`) di teks UI.
3. **Status UI Lengkap (Loading, Warning/Disabled, Error, Success):**
   - **Belum dikonfigurasi (`!supabaseReady`)**: Tombol daftar dinonaktifkan dan banner status koneksi Supabase ditampilkan.
   - **Service Role Key belum siap (`supabaseReady && !supabaseAdminReady`)**: Banner peringatan khusus pada tab Daftar Akun menjelaskan bahwa `SUPABASE_SERVICE_ROLE_KEY` perlu diisi di `.env.local` agar registrasi server aktif.
   - **Loading**: Tombol menampilkan `"Mendaftarkan Akun..."` dan input dinonaktifkan sementara selama request.
   - **Error**: Banner `role="alert"` menampilkan pesan kesalahan yang jelas dalam bahasa Indonesia.
   - **Sukses**: Jika `signedIn === true`, langsung memicu `startGuardianPageLoader()`, `router.push(redirectTarget)`, dan `router.refresh()`. Jika `signedIn === false`, otomatis berpindah ke tab **Masuk** dengan email terisi dan banner sukses.

## 6. Kriteria Selesai (Acceptance Criteria)

- [ ] Pengguna dapat membuka `/login?mode=register`, `/register`, atau mengklik tab **Daftar Akun** di `/login`.
- [ ] Mendaftar dengan email & kata sandi valid membuat user terkonfirmasi (`email_confirm: true`) di Supabase Auth, menyisipkan baris `public.user_profiles` (`role = "soc_analyst"`, `is_active = true`), menulis log `analyst_registered` di `public.audit_logs`, dan langsung login ke `/dashboard` tanpa verifikasi email.
- [ ] Gagal insert `user_profiles` otomatis me-rollback user di `auth.users`.
- [ ] Email duplikat mengembalikan `409 EMAIL_ALREADY_REGISTERED`.
- [ ] Payload dengan `role: "admin"` tidak dapat melakukan eskalasi privilege.
- [ ] Unit test, `typecheck`, `lint` (0 error), dan `build` lulus 100%.
