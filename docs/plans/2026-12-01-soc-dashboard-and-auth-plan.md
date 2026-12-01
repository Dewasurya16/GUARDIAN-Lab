# SOC Dashboard, Auth & HITL Workspace Implementation Plan

**Goal**: Membangun identitas visual `DESIGN.md`, autentikasi Supabase (dengan fallback eksplisit Mode Simulasi Lokal untuk dev tanpa `.env.local`), navigasi shell Dashboard SOC yang responsif, serta halaman fungsional penuh untuk Insiden, Persetujuan HITL (`approvals`), Log Audit (`audit_logs`), dan ruang kerja 4 Modul Keamanan.  
**Tech Stack**: Next.js 15 (App Router), React 19, TypeScript strict, Tailwind CSS v4, Supabase (`@supabase/ssr`, `@supabase/supabase-js`), Zod, Pino, Vitest.  
**Spec**: `docs/specs/2026-12-01-soc-dashboard-and-auth-spec.md`  
**Design**: `DESIGN.md`

---

### Task 1: Design Tokens & Reusable Accessible UI State Primitives

**Files**:
- Modify: `src/app/globals.css`
- Create: `src/components/ui/badges.tsx`
- Create: `src/components/ui/state-views.tsx`

**Interfaces**:
- **Consumes**: Token warna & tipografi dari `DESIGN.md`, tipe enum dari `src/lib/schemas/security.ts`
- **Produces**:
  - Variabel CSS semantik (`--bg-canvas`, `--bg-surface`, `--bg-sidebar`, `--accent-primary`, dll.)
  - `SeverityBadge`, `ClassificationBadge`, `ApprovalStatusBadge`, `IncidentStatusBadge`
  - `LoadingSkeletonRows`, `EmptyStatePanel`, `ErrorStatePanel`

**Steps**:
- [x] Step 1: Perbarui `src/app/globals.css` dengan variabel CSS semantik, aturan `tabular-nums`, dan dukungan `prefers-reduced-motion`.
- [x] Step 2: Buat komponen badge semantik dan komponen 3 state wajib (`Loading`, `Empty`, `Error`).
- [x] Step 3: Jalankan `pnpm run typecheck` dan konfirmasi 0 error.

---

### Task 2: Connection Readiness Detector & Dual-Mode SOC Workspace Repository (TDD)

**Files**:
- Create: `src/lib/db/connection-mode.ts`
- Create: `src/lib/db/supabase-browser.ts`
- Create: `src/features/soc-workspace/types.ts`
- Create: `src/features/soc-workspace/sim-store.ts`
- Create: `src/features/soc-workspace/repository.ts`
- Test: `tests/soc-workspace-repo.test.ts`

**Interfaces**:
- **Consumes**: `src/lib/db/supabase-server.ts`, `src/lib/db/supabase-admin.ts`, `src/lib/schemas/security.ts`
- **Produces**:
  - `isSupabaseConfigured(rawEnv?: NodeJS.ProcessEnv): boolean`
  - `SocWorkspaceRepository` (`getOverviewMetrics`, `listIncidents`, `createIncident`, `listApprovals`, `decideApproval`, `listAuditLogs`)
  - Implementasi ganda: Supabase Live Repository (RLS + Service Role untuk audit) dan In-Memory Dev Simulation Store (diberi flag `isSimulationMode: true`, nonaktif otomatis saat `NODE_ENV === "production"`).

**Steps**:
- [x] Step 1 (RED): Tulis test di `tests/soc-workspace-repo.test.ts` menguji deteksi konfigurasi placeholder vs nyata, pembuatan insiden + audit otomatis, serta aturan keputusan HITL (`pending -> approved | rejected`, menolak alasan kosong dan menolak keputusan ulang pada item non-pending).
- [x] Step 2: Jalankan `pnpm exec vitest run tests/soc-workspace-repo.test.ts` dan pastikan gagal (RED).
- [x] Step 3 (GREEN): Implementasikan `connection-mode.ts`, `supabase-browser.ts`, `types.ts`, `sim-store.ts`, dan `repository.ts`.
- [x] Step 4: Jalankan `pnpm exec vitest run tests/soc-workspace-repo.test.ts` dan `pnpm run typecheck`.

---

### Task 3: Auth Session Helper, Middleware & Login / Logout Flow (TDD)

**Files**:
- Create: `src/lib/auth/session.ts`
- Create: `src/middleware.ts`
- Create: `src/app/api/auth/login/route.ts`
- Create: `src/app/api/auth/logout/route.ts`
- Create: `src/app/login/page.tsx`
- Create: `src/app/login/login-form.tsx`
- Test: `tests/auth-session.test.ts`

**Interfaces**:
- **Consumes**: `isSupabaseConfigured`, `createSupabaseServerClient`, `DESIGN.md`
- **Produces**:
  - `getCurrentAnalystSession()` mengembalikan `{ user, role, isSimulation }` atau `null`
  - Proteksi rute `/dashboard/:path*` di `src/middleware.ts`
  - Endpoint `POST /api/auth/login` (mendukung kredensial Supabase nyata & login simulasi lokal khusus non-produksi) dan `POST /api/auth/logout`
  - Halaman `/login` aksesibel (label eksplisit, validasi inline, target sentuh `>= 44px`).

**Steps**:
- [x] Step 1 (RED): Tulis unit test di `tests/auth-session.test.ts` untuk memverifikasi validasi skema login, penolakan mode simulasi pada `NODE_ENV=production`, dan resolusi sesi analis.
- [x] Step 2: Jalankan `pnpm exec vitest run tests/auth-session.test.ts` dan pastikan gagal.
- [x] Step 3 (GREEN): Implementasikan helper sesi, middleware, route auth, dan halaman `/login`.
- [x] Step 4: Jalankan `pnpm exec vitest run tests/auth-session.test.ts` dan `pnpm run typecheck`.

---

### Task 4: Responsive SOC Dashboard Layout Shell & Overview Page

**Files**:
- Create: `src/components/layout/soc-shell.tsx`
- Create: `src/app/dashboard/layout.tsx`
- Create: `src/app/dashboard/page.tsx`
- Modify: `src/app/page.tsx`

**Interfaces**:
- **Consumes**: `getCurrentAnalystSession`, `getSocWorkspaceRepository`, `DESIGN.md`
- **Produces**:
  - Sidebar desktop tetap (`#0F172A`) + laci navigasi mobile responsif (`Escape` close, `aria-expanded`, tombol keluar nyata, banner `[MODE SIMULASI LOKAL]` bila aktif)
  - Halaman `/dashboard` menampilkan kartu metrik nyata (`tabular-nums`), status kebijakan Hybrid Model Router, insiden terbaru, dan pintasan antrean persetujuan `pending`
  - Pembaruan tombol aksi utama di `/` menuju `/dashboard` dan `/login` (tanpa tautan mati).

**Steps**:
- [x] Step 1: Implementasikan `soc-shell.tsx`, `dashboard/layout.tsx`, `dashboard/page.tsx`, dan perbarui `src/app/page.tsx`.
- [x] Step 2: Jalankan `pnpm run typecheck` dan pastikan 0 error.

---

### Task 5: Incidents, HITL Approvals, Audit Logs & 4 Module Workspaces

**Files**:
- Create: `src/app/api/incidents/route.ts`
- Create: `src/app/api/approvals/route.ts`
- Create: `src/app/api/approvals/[id]/decide/route.ts`
- Create: `src/app/api/audit-logs/route.ts`
- Create: `src/app/api/modules/osint/route.ts`
- Create: `src/app/dashboard/incidents/page.tsx`
- Create: `src/app/dashboard/incidents/incidents-client.tsx`
- Create: `src/app/dashboard/approvals/page.tsx`
- Create: `src/app/dashboard/approvals/approvals-client.tsx`
- Create: `src/app/dashboard/audit-logs/page.tsx`
- Create: `src/app/dashboard/audit-logs/audit-logs-client.tsx`
- Create: `src/app/dashboard/modules/[module]/page.tsx`
- Create: `src/app/dashboard/modules/[module]/module-workspace-client.tsx`

**Interfaces**:
- **Consumes**: `getSocWorkspaceRepository`, `analyzeOsintPhishing`, `ScanJobPayloadSchema`, `TriageRequestSchema`
- **Produces**:
  - Alur CRUD daftar + tambah Insiden dengan filter status/klasifikasi dan modal `Escape`-closable
  - Alur keputusan HITL (`Setujui Eksekusi` / `Tolak Permintaan`) dengan input alasan wajib dan penguncian tombol setelah diputuskan
  - Penampil `audit_logs` read-only dengan filter klasifikasi & tipe aktor
  - Halaman interaktif 4 modul (termasuk pemindai langsung **OSINT & Email Phishing** di browser yang memanggil `analyzeOsintPhishing` dan mencatat log audit!).

**Steps**:
- [x] Step 1: Implementasikan seluruh API route dan halaman klien/server beserta state **Loading**, **Empty**, dan **Error**.
- [x] Step 2: Jalankan `pnpm run typecheck` dan `pnpm run test`.

---

### Task 6: Gate 2 Full Verification & Live Browser Smoke Check

**Files**:
- Test: Seluruh suite `tests/*.test.ts`

**Steps**:
- [x] Step 1: Jalankan `pnpm run lint`, `pnpm run typecheck`, `pnpm run test`, dan `pnpm run build`.
- [x] Step 2: Verifikasi seluruh exit code `0` dan laporkan bukti lengkap ke user.
