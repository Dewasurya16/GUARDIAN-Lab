# GUARDIANS Super App - Capability Spec: Auth Login & SOC Dashboard Shell

**Tanggal**: 2026-12-01  
**Status**: Menunggu Persetujuan Gate 1  
**Referensi Desain**: `DESIGN.md`  

---

## 1. Outcome & Actors

- **Target User**: Analis SOC (`soc_analyst`) dan Administrator SOC (`admin`) pada tim keamanan siber instansi.
- **Core Job-to-be-Done**:
  1. Masuk ke aplikasi secara aman melalui Supabase Auth (atau masuk ke **Mode Simulasi Lokal** yang diberi label eksplisit saat `.env.local` belum dikonfigurasi di mesin developer).
  2. Menavigasi ruang kerja SOC yang terpadu (Ringkasan Operasi, Daftar & Pembuatan Insiden, Antrean Keputusan HITL `approvals`, Log Audit `audit_logs` read-only, serta halaman ruang kerja awal 4 Modul Keamanan tanpa satu pun tautan mati).
- **Explicit Non-Goals (Fase Ini)**:
  - Belum membangun manajemen pendaftaran mandiri (akun analis instansi dibuat oleh admin di Supabase).
  - Belum mengimplementasikan worker Docker ClamAV/Wazuh aktual (fokus pada shell bersama, alur Auth, CRUD Insiden, persetujuan HITL, tampilan Audit Log, dan integrasi langsung ke tool OSINT yang sudah ada).

---

## 2. Business Rules & Invariants

- [ ] **Rule 1 - Proteksi Sesi & Role**: Semua rute di bawah `/dashboard/*` memerlukan sesi aktif (`supabase-server` saat Supabase terkonfigurasi, atau cookie sesi simulasi lokal khusus `NODE_ENV !== "production"` ketika Supabase belum dikonfigurasi).
- [ ] **Rule 2 - Transparansi Mode Koneksi**: Jika `NEXT_PUBLIC_SUPABASE_URL` belum diatur atau masih bernilai placeholder `.env.example`, aplikasi **dilarang crash 500**; sistem menampilkan indikator jelas `[MODE SIMULASI LOKAL]` sehingga anggota tim di GitHub dapat menguji alur UI secara mandiri sebelum menyambungkan kredensial Supabase. Di lingkungan `production`, mode simulasi dinonaktifkan penuh.
- [ ] **Rule 3 - Keputusan HITL Wajib Beralasan**: Saat analis menyetujui (`approved`) atau menolak (`rejected`) item `approvals` yang berstatus `pending`, analis wajib mengisi alasan keputusan (`decision_reason`, minimal 5 karakter), status insiden diperbarui, dan log audit dicatat otomatis di sisi server.
- [ ] **Rule 4 - Audit Log Read-Only**: Antarmuka `/dashboard/audit-logs` hanya memiliki fungsi baca dan filter (klasifikasi data, tipe aktor, pencarian aksi); tidak ada tombol ubah atau hapus.
- [ ] **Rule 5 - Zero Dead Controls & Complete UI States**: Seluruh menu di sidebar (`/dashboard`, `/dashboard/incidents`, `/dashboard/approvals`, `/dashboard/audit-logs`, serta `/dashboard/modules/osint-phishing`, `malware-scan`, `web-security`, `network-anomaly`) menuju halaman nyata yang memiliki state **Loading**, **Empty**, dan **Error**.

---

## 3. State Lifecycle & Edge Cases

- **Sesi Autentikasi**: `unauthenticated` -> `authenticating` -> `authenticated (soc_analyst | admin)` -> `signed_out`.
- **Keputusan Approval HITL**: `pending` -> `approved` | `rejected` (item yang sudah diputuskan mengunci tombol aksi agar tidak bisa diklik ganda / *idempotent guard*).
- **Edge Cases**:
  - Kredensial salah saat login -> tampilkan pesan jelas di bawah form tanpa me-reset email yang sudah diketik.
  - Akun Supabase valid tetapi `user_profiles.is_active = false` -> tolak akses ke dashboard dengan penjelasan hubungi Admin SOC.
  - Layar mobile (`375px`) -> sidebar berubah menjadi laci (*drawer*) dengan tombol buka/tutup `44x44px`, penutupan `Escape`, dan tabel dapat digulir secara internal tanpa merusak lebar halaman utama.

---

## 4. Data Model & Routes

### Halaman App Router
1. `/login` - Form masuk email & kata sandi Supabase + banner status konfigurasi & tombol pratinjau simulasi lokal (khusus dev ketika `.env.local` belum diisi).
2. `/dashboard` - Ringkasan metrik aktual dari repositori aktif (jumlah insiden terbuka, approval `pending`, total log audit, status kebijakan Hybrid Router) + daftar antrean prioritas.
3. `/dashboard/incidents` - Filter status/klasifikasi, tabel insiden, dan modal **Buat Insiden Baru** (tervalidasi Zod).
4. `/dashboard/approvals` - Daftar permintaan HITL (`pending` vs riwayat selesai) dengan dialog keputusan **Setujui Eksekusi** / **Tolak Permintaan** beserta input alasan wajib.
5. `/dashboard/audit-logs` - Tabel jejak audit read-only menampilkan waktu, aktor (`user`/`agent`/`worker`), klasifikasi (`internal_sensitive`/`public_ioc`), provider model (`ollama`/`gemini`/`groq`), dan detail aksi.
6. `/dashboard/modules/[module]` - Ruang kerja terfokus untuk keempat modul (`osint-phishing` terhubung langsung ke form eksekusi `analyzeOsintPhishing` live; 3 modul lain menampilkan kontrak antrean & form dispatch job terketik).

### API Route Handlers
- `POST /api/auth/login` & `POST /api/auth/logout`
- `GET / POST /api/incidents`
- `GET /api/approvals` & `POST /api/approvals/[id]/decide`
- `GET /api/audit-logs`
- `POST /api/modules/osint` (menjalankan `analyzeOsintPhishing` tervalidasi Zod untuk pengujian interaktif dari dashboard)

---

## 5. Acceptance Criteria (Verifiable)

1. **Given** pengguna belum login dan membuka `/dashboard`, **When** middleware/server guard berjalan, **Then** pengguna diarahkan ke `/login`.
2. **Given** `.env.local` belum dikonfigurasi pada mode development, **When** pengembang membuka `/login` dan memilih `Masuk Mode Simulasi Lokal`, **Then** pengembang masuk ke `/dashboard` dengan badge `[MODE SIMULASI LOKAL]` terlihat jelas tanpa error 500.
3. **Given** analis berada di `/dashboard/incidents`, **When** mengisi form `Buat Insiden Baru` dan menyimpan, **Then** insiden baru muncul di tabel dan mencatat entri baru di `audit_logs`.
4. **Given** terdapat item `pending` di `/dashboard/approvals`, **When** analis menekan `Setujui Eksekusi` tanpa mengisi alasan, **Then** validasi menolak pengiriman; saat alasan diisi (>= 5 karakter), status berubah menjadi `approved` dan tercatat di `audit_logs`.
5. **Given** seluruh kode UI dan API selesai, **When** dijalankan `pnpm run lint`, `pnpm run typecheck`, `pnpm run test`, dan `pnpm run build`, **Then** semuanya keluar dengan kode `0`.
