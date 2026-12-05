# Riwayat Scan & Kasus Lintas Modul: Capability Spec

Status: menunggu persetujuan
Tanggal: 2026-12-05
Menggantikan: halaman Insiden Keamanan (`/dashboard/incidents`) dan Persetujuan HITL (`/dashboard/approvals`)

## 1. Outcome & Actors

- **Pengguna utama**: SOC Analyst dan Admin SOC yang sudah login.
- **Pekerjaan yang bisa diselesaikan setelah fitur ini rilis**:
  1. Melihat **semua hasil scan dari semua modul** di satu halaman, memfilternya, dan mengekspornya ke CSV (Riwayat Scan).
  2. Melihat **temuan berbahaya yang sudah dikelompokkan per indikator** (domain, IP, hash, host) sebagai satu Kasus, lengkap dengan urutan kejadian, lalu mengubah statusnya sampai selesai (Kasus).
- **Yang dihapus**: halaman, API, tool MCP, menu Telegram, dan entri Nara untuk Insiden Keamanan, Persetujuan HITL, dan triage AI insiden. Halaman-halaman itu tidak dipakai tim.

### Non-Goals (di luar v1)
- Data Breach, Identity OSINT, APT Hunting, dan SS7 belum menulis ke riwayat scan. Modul-modul itu masuk Riwayat dan Kasus di milestone berikutnya.
- Tool MCP, Telegram, dan Nara untuk **membaca** kasus. v1 hanya menambah navigasi "buka riwayat" dan "buka kasus" di Nara.
- Membuka ulang kasus yang sudah `resolved` atau `false_positive`, menugaskan kasus ke analyst tertentu, dan ringkasan AI per kasus.
- Notifikasi Telegram ketika kasus baru dibuat.
- Menghapus tabel `incidents` dan `approvals` di database. Tabel dan datanya tetap ada.

## 2. Business Rules & Invariants

- [ ] **R1. Tidak ada eksekusi tindakan berisiko tinggi oleh AI.** Tool dengan `risk === 3` (saat ini hanya `web_security_active_scan`) dijawab dengan `status: "denied"` dan pesan agar analyst menjalankannya manual di halaman modul. Status `"approval"` dan tautan `/dashboard/approvals` dihapus dari seluruh kode.
- [ ] **R2. Setiap scan yang selesai tercatat di riwayat** lewat satu fungsi, `recordCompletedScanJob`. Kegagalan menulis riwayat tidak boleh membuat respons scan gagal (perilaku sekarang dipertahankan).
- [ ] **R3. Normalisasi tingkat bahaya.** Setiap baris riwayat diringkas oleh `summarizeScanJob` menjadi `{ module, target, indicator, verdict, severity, title }`:
  - `severity = "critical"` jika `severity`/`riskLevel` hasil bernilai `critical`, atau `riskScore >= 90`.
  - `severity = "high"` jika `verdict === "malicious"`, `severity`/`riskLevel` bernilai `high`, atau `riskScore >= 70`.
  - Selain itu `medium` atau `low` mengikuti nilai asli modul. Jika modul tidak memberi nilai, `low`.
- [ ] **R4. Kasus otomatis.** Scan dengan `severity` `high` atau `critical` **dan** `indicator` tidak kosong otomatis masuk Kasus:
  - Jika ada kasus berstatus `open` atau `investigating` dengan `indicator` yang sama, scan dilampirkan ke kasus itu. Severity kasus naik jika severity scan lebih tinggi, dan tidak pernah turun.
  - Jika tidak ada, kasus baru dibuat dengan status `open`.
- [ ] **R5. Satu kasus aktif per indikator.** Dijamin oleh unique partial index di database, bukan hanya oleh kode aplikasi. Insert yang bentrok membaca ulang kasus yang sudah ada lalu melampirkan scan ke sana.
- [ ] **R6. Kasus manual.** Analyst dapat menekan **"Jadikan Kasus"** pada baris riwayat apa pun yang belum punya kasus, termasuk severity `low`/`medium`. Aturan R4 dan R5 tetap berlaku.
- [ ] **R7. Normalisasi indikator.** URL dan domain disimpan sebagai domain terdaftar huruf kecil (memakai `tldts`, `bank-x-login.com`, bukan `https://login.bank-x-login.com/a`). Hash disimpan sebagai sha256 huruf kecil. OS Hardening memakai `host:<hostname huruf kecil>`.
- [ ] **R8. Audit.** Pembuatan kasus, pelampiran scan, dan perubahan status menulis `audit_logs` dengan `resource_type: "case"`.

## 3. State Lifecycle & Edge Cases

### Status kasus
Memakai subset enum `incident_status` yang sudah ada:

```
open ──► investigating ──► resolved
  │             │
  └─────────────┴────────► false_positive
open ──► resolved
```

- `resolved` dan `false_positive` adalah status akhir. Perubahan dari status akhir ditolak dengan `409`.
- Status `triaging`, `awaiting_approval`, dan `contained` tidak dipakai oleh kasus baru. Baris lama yang memakainya tetap terbaca dan ditampilkan apa adanya.
- Perubahan ke `resolved` atau `false_positive` wajib menyertakan catatan 3 sampai 500 karakter. Catatan itu masuk audit log dan tampil di timeline.

### Timeline kasus
Gabungan yang diurutkan berdasarkan waktu dari (a) scan yang `scan_jobs.incident_id`-nya menunjuk ke kasus ini dan (b) audit log `resource_type = "case"` untuk kasus ini. Tidak ada tabel event baru.

### Edge cases
- **Loading**: skeleton untuk tabel dan timeline.
- **Kosong**: Riwayat menampilkan "Belum ada hasil scan. Jalankan scan dari salah satu modul." dengan tautan ke daftar modul. Kasus menampilkan "Belum ada kasus. Temuan berbahaya dari scan akan muncul di sini secara otomatis."
- **Error**: pesan dalam Bahasa Indonesia dan tombol "Coba lagi". Detail error server tidak ditampilkan.
- **Tidak login**: `401`. Akun nonaktif: `403`. Halaman di bawah `/dashboard` sudah diarahkan ke login oleh middleware.
- **Kasus tidak ditemukan**: halaman detail menampilkan "Kasus tidak ditemukan" dan tautan kembali ke daftar.
- **Mode simulasi (tanpa Supabase)**: sim-store menyimpan maksimal 500 riwayat (sekarang 50) dan 200 kasus.

## 4. Data Model & Trust Boundaries

### Tabel yang dipakai
| Tabel | Perubahan |
|---|---|
| `scan_jobs` | Migrasi `0005`: `incident_id` menjadi nullable, FK menjadi `ON DELETE SET NULL`. Sekarang kolom ini `NOT NULL`, sehingga riwayat QR (yang menulis `null`) gagal tersimpan di Supabase. |
| `incidents` | Dipakai ulang sebagai penyimpanan **Kasus**. Migrasi `0006`: tambah kolom `indicator TEXT` (nullable, tanpa backfill) dan unique partial index `(indicator) WHERE status IN ('open','investigating') AND indicator IS NOT NULL`. |
| `approvals` | Tidak disentuh dan tidak dibaca lagi oleh aplikasi. |

Alasan memakai ulang `incidents`: kolom `code`, `title`, `severity`, `status`, `source_module`, dan relasi `scan_jobs.incident_id` sudah persis sesuai kebutuhan kasus. Membuat tabel baru berarti menduplikasi struktur dan relasi yang sama.

### Kode kasus
`KS-YYYYMMDD-XXXX` (4 karakter acak base32). Disimpan di kolom `code` yang sudah `UNIQUE`.

### Endpoint
| Method & path | Auth | Validasi |
|---|---|---|
| `GET /api/modules/jobs?module&severity&limit` | analyst login | Zod: `module` enum, `severity` enum, `limit` 1 sampai 200 (default 20, dipakai panel riwayat di halaman modul) |
| `GET /api/cases?status&limit` | analyst login | Zod: `status` enum kasus, `limit` 1 sampai 100 |
| `POST /api/cases` body `{ scanJobId }` | analyst login, same-origin | Zod: UUID. `404` jika scan tidak ada, `409` jika scan sudah punya kasus |
| `GET /api/cases/[id]` | analyst login | Zod: UUID |
| `PATCH /api/cases/[id]` body `{ status, note? }` | analyst login, same-origin | Zod. `422` jika catatan wajib kosong, `409` jika transisi tidak sah |

Semua respons error memakai bentuk `{ requestId, error: { code, message } }` seperti route yang sudah ada.

## 5. Acceptance Criteria

- **AC1.** Given analyst login, when membuka `/dashboard/incidents` atau `/dashboard/approvals`, then halaman `404`. Navigasi SOC, landing, login, dashboard, dan halaman MCP tidak lagi menampilkan tautan ke keduanya.
- **AC2.** Given Nara atau klien MCP meminta `web_security_active_scan`, then hasilnya `status: "denied"` dan tool tidak menjalankan scan.
- **AC3.** Given `git grep -nE "dashboard/(incidents|approvals)|incidents_list|approvals_list|api/triage"` dijalankan pada `src` dan `tests`, then tidak ada hasil.
- **AC4.** Given scan QR, phishing, malware, web security, atau OS hardening selesai, then barisnya muncul di `/dashboard/riwayat` dengan modul, target, verdict, dan severity yang benar.
- **AC5.** Given dua scan `malicious` untuk `https://a.bank-x-login.com/1` dan `http://bank-x-login.com/2`, then hanya ada satu kasus terbuka dengan indikator `bank-x-login.com` dan timeline berisi kedua scan.
- **AC6.** Given kasus `resolved`, when scan berbahaya baru untuk indikator yang sama selesai, then kasus **baru** dibuat.
- **AC7.** Given kasus `open`, when analyst mengubahnya ke `resolved` tanpa catatan, then `422`. Dengan catatan, status berubah dan timeline menampilkan catatannya.
- **AC8.** Given baris riwayat severity `low` tanpa kasus, when analyst menekan "Jadikan Kasus", then kasus dibuat dan baris menampilkan kode kasusnya.
- **AC9.** Riwayat dan Kasus punya state loading, kosong, dan error. Tidak ada scroll horizontal di lebar 360px. Target sentuh minimal 44x44px. Semua kontrol bisa dipakai dengan keyboard dan punya focus ring terlihat.
- **AC10.** `pnpm run typecheck`, `pnpm run lint`, `pnpm run test`, dan `pnpm run build` semuanya exit 0.
