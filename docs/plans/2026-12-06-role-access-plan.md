# Plan: Role Access, Manajemen User, Riwayat per User, Email Berlogo

Spec: `docs/specs/2026-12-06-role-access-spec.md`

| # | Langkah | File utama | Uji |
|---|---|---|---|
| 1 | Helper `requireAdmin` dan `scopeForSession(session)` yang menghasilkan `{ userId } \| "all"` | `src/lib/auth/roles.ts` | unit |
| 2 | `/api/modules/jobs`: filter `requested_by` untuk analis; admin boleh `?user=` | `src/app/api/modules/jobs/route.ts` | route test |
| 3 | `listAuditLogs({ actorId })` di repository dan sim-store; `/api/audit-logs` menerapkan scope | repository, sim-store, route | route test |
| 4 | Migrasi `0007_role_scoped_reads.sql`: policy SELECT `scan_jobs` dan `audit_logs` menjadi `own OR is_admin()` (dijalankan pengguna di SQL Editor) | `supabase/migrations/` | verifikasi read-only |
| 5 | Fitur `features/users`: list, ubah peran, ubah status, dengan aturan R6 (tanpa self-demote, minimal satu admin aktif) | `src/features/users/*` | unit |
| 6 | API `GET /api/admin/users`, `PATCH /api/admin/users/[id]` (same-origin, Zod, audit) | `src/app/api/admin/users/*` | route test |
| 7 | Halaman `/dashboard/users` (Loading, Empty, Error; dapat dipakai dengan keyboard; mobile) dan menu admin-only | `src/app/dashboard/users/*`, `soc-shell.tsx` | visual |
| 8 | Riwayat dan Log Audit: label "Milik Anda" untuk analis, filter user untuk admin | riwayat-client, audit-logs-client | visual |
| 9 | Sembunyikan MCP: hapus dari menu dan katalog asisten, halaman `notFound()` untuk non-admin | soc-shell, catalog, mcp/page | unit |
| 10 | Logo email: buat `public/brand/guardians-mark-email.png` (2x, latar transparan), header email memakai `<img>` dengan alt "GUARDIANS" | `layout.ts`, `public/brand/` | snapshot test |
| 11 | Verifikasi: tsc, eslint, vitest | | |
