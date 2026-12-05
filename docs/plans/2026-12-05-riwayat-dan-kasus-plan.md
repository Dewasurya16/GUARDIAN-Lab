# Riwayat Scan & Kasus Lintas Modul: Implementation Plan

**Goal**: Hapus Insiden Keamanan dan Persetujuan HITL, lalu ganti dengan Riwayat Scan dan Kasus otomatis lintas modul.
**Tech Stack**: Next.js 15 (App Router), React 19, TypeScript 5.8, Zod 3, Supabase (Postgres) atau sim-store lokal, Vitest 3, pnpm 10.27.
**Spec**: `docs/specs/2026-12-05-riwayat-dan-kasus-spec.md`
**Branch**: `feat/riwayat-dan-kasus` dari `main`

Perintah verifikasi yang dipakai di setiap task:
- `pnpm vitest run <file test>`
- `pnpm run typecheck`
- `pnpm run lint`
- Setiap akhir milestone: `pnpm run test` dan `pnpm run build`

---

## Milestone 1: Hapus Insiden & Persetujuan HITL

### Task 1.0: Test scanner Windows tidak timeout

**Files**:
- Modify: `tests/stage-4c-scanners.test.ts` (test di baris 477)

**Steps**:
- [ ] Beri argumen timeout `30_000` khusus pada `it("collects authentic read-only telemetry ...")`.
- [ ] `pnpm vitest run tests/stage-4c-scanners.test.ts` hasilnya 8/8 lolos.
- [ ] Commit `test(os-hardening): allow 30s for native Windows scanner telemetry`

### Task 1.1: AI menolak tindakan berisiko tinggi (R1)

**Files**:
- Modify: `src/lib/mcp/policy.ts` (baris 45-46): `risk === 3` mengembalikan `{ status: "denied", tool: name, spoken: "Tindakan berdampak tidak dijalankan oleh asisten. Jalankan langsung dari halaman modulnya." }` tanpa `href`.
- Modify: tipe `ToolOutcome` (hapus anggota `"approval"` dari union status).
- Modify: `src/lib/mcp/tools/modules.ts` (`webSecurityActiveScan`): deskripsi dan teks `run` tidak lagi menyebut HITL.
- Modify: `src/components/assistant/ai-assistant.tsx` (baris 26 dan 401): hapus status `"approval"` dan label "Buka halaman Persetujuan".
- Modify: `src/lib/assistant/engine.ts` (baris 322-323): hapus kalimat tentang HITL, `incidents_`, dan `approvals_` dari prompt.
- Test: `tests/mcp.test.ts`, `tests/assistant.test.ts`

**Interfaces**:
- **Produces**: `executeTool(...)` untuk tool `risk === 3` mengembalikan `status: "denied"`.

**Steps**:
- [ ] RED: ubah assertion test risiko 3 di `tests/mcp.test.ts` menjadi `status: "denied"` dan `href` undefined. Jalankan, pastikan gagal.
- [ ] GREEN: ubah `policy.ts`, union status, `modules.ts`, `ai-assistant.tsx`, `engine.ts`.
- [ ] `pnpm vitest run tests/mcp.test.ts tests/assistant.test.ts` dan `pnpm run typecheck` exit 0.
- [ ] Commit `feat(mcp): deny high-risk actions instead of routing to HITL`

### Task 1.2: Hapus tool MCP, menu Telegram, dan entri Nara untuk insiden/persetujuan

**Files**:
- Modify: `src/lib/mcp/tools/soc.ts`: hapus `incidents_list`, `incidents_get`, `approvals_list`. `soc_overview` tidak lagi membacakan jumlah insiden dan persetujuan.
- Modify: `src/lib/mcp/registry.ts`, `src/lib/mcp/server.ts`: hapus pendaftaran ketiga tool.
- Modify: `src/lib/telegram/catalog.ts` (`incidentCode`, fitur `incidents`, `approvals`), `src/lib/telegram/executor.ts` (case `incidents` dan `approvals`, baris 46-52), `src/lib/telegram/bot.ts`, `src/lib/telegram/ai.ts`.
- Modify: `src/features/assistant/catalog.ts`: hapus entri `incidents` dan `approvals`. Ubah contoh `ask_choice` di `engine.ts` baris 317 agar tidak menyebut `incidents`.
- Modify: `src/app/dashboard/mcp/page.tsx`: hapus deskripsi tool yang dihapus.
- Test: `tests/mcp.test.ts`, `tests/telegram.test.ts`, `tests/telegram-ai.test.ts`, `tests/telegram-executor.test.ts`, `tests/assistant.test.ts`

**Steps**:
- [ ] RED: hapus atau ubah test yang mengharapkan tool dan menu tersebut. Tambah assertion bahwa registry tidak memuat `incidents_list`, `incidents_get`, `approvals_list`.
- [ ] GREEN: hapus kode di atas.
- [ ] Jalankan kelima file test dan `pnpm run typecheck`, exit 0.
- [ ] Commit `refactor(assistant): remove incident and approval tools from MCP, Telegram and Nara`

### Task 1.3: Hapus halaman, API, dan triage AI

**Files**:
- Delete: `src/app/dashboard/incidents/` (seluruh folder), `src/app/dashboard/approvals/` (seluruh folder)
- Delete: `src/app/api/incidents/route.ts`, `src/app/api/approvals/route.ts`, `src/app/api/approvals/[id]/decide/route.ts`, `src/app/api/triage/route.ts`
- Delete: `src/lib/ai/agent-workflow.ts`, `tests/agent-workflow.test.ts`
- Modify: `src/components/layout/soc-shell.tsx` (baris 13-14) dan nomor urut menu berikutnya.
- Modify: `src/components/landing/lusion-guardians-landing.tsx` (baris 103-104, 539-542, 738, 773-778).
- Modify: `src/app/login/login-3d-shell.tsx` (teks yang menyebut insiden atau HITL).
- Modify: `src/app/dashboard/page.tsx`: hapus `listIncidents`, `listApprovals`, tile metrik insiden dan persetujuan, serta dua panel daftar. Tile pengganti datang di Task 3.5.
- Modify: `src/app/dashboard/audit-logs/audit-logs-client.tsx`: hapus tautan ke detail insiden.
- Modify: `src/components/ui/badges.tsx`: hapus `ApprovalStatusBadge`. `IncidentStatusBadge` dipertahankan untuk Kasus.
- Test: `tests/env-logger.test.ts`, `tests/auth-session.test.ts`, `tests/security-schemas.test.ts` (sesuaikan referensi yang tersisa)

**Steps**:
- [ ] Hapus dan ubah file di atas.
- [ ] `git grep -nE "dashboard/(incidents|approvals)|api/(incidents|approvals|triage)|agent-workflow"` pada `src tests` tidak menghasilkan apa pun (AC1, AC3).
- [ ] `pnpm run typecheck`, `pnpm run lint` exit 0.
- [ ] Commit `refactor(soc): remove incidents, HITL approvals and incident triage pages`

### Task 1.4: Lepas `incidentId` dari alur scan, dan migrasi 0005

**Files**:
- Create: `supabase/migrations/0005_scan_jobs_optional_incident.sql`
  ```sql
  ALTER TABLE public.scan_jobs ALTER COLUMN incident_id DROP NOT NULL;
  ALTER TABLE public.scan_jobs DROP CONSTRAINT scan_jobs_incident_id_fkey;
  ALTER TABLE public.scan_jobs ADD CONSTRAINT scan_jobs_incident_id_fkey
    FOREIGN KEY (incident_id) REFERENCES public.incidents(id) ON DELETE SET NULL;
  ```
- Modify: `src/lib/schemas/security.ts` (skema payload scan: hapus `incidentId`), `src/workers/queues.ts`, `src/workers/run.ts`, `src/workers/index.ts`
- Modify: `src/app/api/modules/dispatch/route.ts`, `src/app/api/modules/malware/route.ts`, `src/app/api/modules/os-hardening/route.ts`, `src/app/api/modules/os-hardening/local-scan/route.ts`, `src/app/api/modules/os-hardening/generate-script/route.ts`, `src/app/api/modules/web-security/route.ts`, `src/app/api/modules/web-security/threat-batch/route.ts`, `src/app/api/modules/web-security/threat-check/route.ts`
- Modify: input "Incident ID" di `src/app/dashboard/modules/[module]/module-workspace-client.tsx`, `malware-workspace.tsx`, `os-hardening-workspace.tsx`, `os-hardening-playbook-tab.tsx`, `os-hardening-report-panel.tsx`, `ss7-workspace.tsx`, `page.tsx`
- Modify: `src/lib/reports/official-pdf.ts`, `src/lib/ai/scan-summarizer.ts`, `src/lib/tools/os-hardening.ts`, `src/lib/tools/osint-phishing.ts`, tipe di `src/features/*/types.ts` yang membawa `incidentId`
- Modify: `src/lib/db/database.types.ts` (`scan_jobs.incident_id` menjadi `string | null`)
- Modify: `src/features/soc-workspace/repository.ts`, `sim-store.ts`, `types.ts`: hapus semua method approval dan incident (`createIncident`, `listIncidents`, `getIncident`, `listApprovals`, `decideApproval`, dll.) beserta tipenya.
- Test: `tests/supabase-migration-contract.test.ts` (tambah kontrak 0005), `tests/queues.test.ts`, `tests/soc-workspace-repo.test.ts`, `tests/stage-4c-scanners.test.ts`, `tests/security-schemas.test.ts`

**Steps**:
- [ ] RED: tambah test kontrak bahwa `0005` membuat `incident_id` nullable dan memakai `ON DELETE SET NULL`. Ubah test skema payload agar `incidentId` tidak diterima lagi.
- [ ] GREEN: buat migrasi dan ubah file di atas.
- [ ] `pnpm run test`, `pnpm run typecheck`, `pnpm run lint`, `pnpm run build` exit 0.
- [ ] Commit `refactor(scans): decouple scan jobs from incidents (migration 0005)`

---

## Milestone 2: Riwayat Scan

### Task 2.1: Satu jalur penulisan riwayat (R2)

**Files**:
- Modify: `src/features/soc-workspace/scan-history.ts`: `recordCompletedScanJob` mengembalikan `Promise<{ id: string } | null>` (id baris riwayat) agar bisa dipakai Task 3.2.
- Modify: insert langsung `scan_jobs` di `src/app/api/modules/dispatch/route.ts`, `malware/route.ts`, `os-hardening/route.ts`, `os-hardening/local-scan/route.ts`, `src/workers/run.ts`: semuanya diganti panggilan `recordCompletedScanJob`.
- Modify: `src/features/soc-workspace/sim-store.ts`: batas `scanJobs` dari 50 menjadi 500.
- Test: `tests/scan-history.test.ts` (baru)

**Interfaces**:
- **Produces**: `recordCompletedScanJob(input: CompletedScanJobInput): Promise<{ id: string } | null>`

**Steps**:
- [ ] RED: test bahwa riwayat mode simulasi menyimpan baris dan mengembalikan id, serta bahwa error Supabase menghasilkan `null` tanpa melempar.
- [ ] GREEN: ubah fungsi dan semua pemanggil.
- [ ] Jalankan test, `pnpm run typecheck` exit 0.
- [ ] Commit `refactor(scans): route every completed scan through recordCompletedScanJob`

### Task 2.2: Ringkasan per baris riwayat (R3, R7)

**Files**:
- Create: `src/features/scan-history/summarize.ts`
- Test: `tests/scan-summary.test.ts`

**Interfaces**:
- **Produces**:
  ```ts
  export type ScanSeverity = "low" | "medium" | "high" | "critical";
  export interface ScanSummary {
    module: SecurityModule | "qr_phishing";
    target: string;            // teks yang ditampilkan, mis. URL asli atau nama file
    indicator: string | null;  // hasil normalizeIndicator, null jika tidak ada
    verdict: IocVerdict;
    severity: ScanSeverity;
    title: string;             // mis. "QR mengarah ke bank-x-login.com"
  }
  export function summarizeScanJob(job: { module: string; payload: unknown; result: unknown }): ScanSummary;
  export function normalizeIndicator(kind: "url" | "domain" | "sha256" | "host", value: string): string | null;
  ```
- Baris QR dikenali dari `payload.scanType === "qr_link"` dan dibaca dari `result.qrReport`.
- Hasil yang bentuknya tidak dikenal menghasilkan `verdict: "unknown"`, `severity: "low"`, `indicator: null`. Fungsi ini tidak pernah melempar error.

**Steps**:
- [ ] RED: satu test per modul (osint_phishing, malware_scan, web_security, os_hardening, QR) memakai fixture dari test modul yang sudah ada. Tambah test ambang skor 70/90 serta normalisasi `https://a.bank-x-login.com/1` menjadi `bank-x-login.com`, dan hash huruf besar menjadi huruf kecil.
- [ ] GREEN: implementasi memakai `tldts.getDomain` dan skema Zod `.safeParse` per bentuk hasil.
- [ ] `pnpm vitest run tests/scan-summary.test.ts`, `pnpm run typecheck` exit 0.
- [ ] Commit `feat(scan-history): normalize scan results into verdict, severity and indicator`

### Task 2.3: API riwayat dengan filter severity

**Files**:
- Modify: `src/app/api/modules/jobs/route.ts`: tiap baris ditambah `summary: ScanSummary` dan `caseId: string | null` (dari `incident_id`). Query `severity` difilter setelah diringkas. `limit` maksimal 200.
- Test: `tests/scan-jobs-route.test.ts` (baru)

**Steps**:
- [ ] RED: test `401` tanpa login, `422` untuk `severity=abc`, dan bahwa filter `severity=high` hanya mengembalikan baris berseverity high.
- [ ] GREEN, jalankan test, `pnpm run typecheck` exit 0.
- [ ] Commit `feat(scan-history): expose summaries and severity filter on jobs API`

### Task 2.4: Halaman `/dashboard/riwayat`

**Files**:
- Create: `src/app/dashboard/riwayat/page.tsx`, `src/app/dashboard/riwayat/riwayat-client.tsx`, `src/features/scan-history/csv.ts`
- Modify: `src/components/layout/soc-shell.tsx` (menu "Riwayat Scan"), `src/features/assistant/catalog.ts` (entri `riwayat` dengan kata kunci "riwayat", "histori", "hasil scan")
- Test: `tests/scan-history-csv.test.ts`

**Interfaces**:
- **Produces**: `export function toScanHistoryCsv(rows: Array<{ completedAt: string | null; summary: ScanSummary; caseCode: string | null }>): string`. Nilai yang diawali `= + - @` diberi prefiks `'` untuk mencegah formula injection di spreadsheet.

**Steps**:
- [ ] RED: test CSV (escape koma, kutip, baris baru, formula injection).
- [ ] GREEN: halaman dengan filter modul dan severity, tabel di desktop, kartu di mobile, state loading/kosong/error sesuai spec, tombol "Unduh CSV", dan badge severity dari `badges.tsx`. Tampilan mengikuti `DESIGN.md`.
- [ ] Cek manual di `pnpm dev` dengan lebar 360px dan 1280px, navigasi keyboard, serta tema gelap dan terang.
- [ ] `pnpm run test`, `pnpm run typecheck`, `pnpm run lint`, `pnpm run build` exit 0.
- [ ] Commit `feat(scan-history): add cross-module scan history page with CSV export`

---

## Milestone 3: Kasus

### Task 3.1: Migrasi 0006 dan repository kasus

**Files**:
- Create: `supabase/migrations/0006_cases_indicator.sql`
  ```sql
  ALTER TABLE public.incidents ADD COLUMN IF NOT EXISTS indicator TEXT;
  CREATE UNIQUE INDEX IF NOT EXISTS uq_incidents_active_indicator
    ON public.incidents (indicator)
    WHERE indicator IS NOT NULL AND status IN ('open', 'investigating');
  ```
- Create: `src/features/cases/types.ts`, `src/features/cases/repository.ts` (Supabase), `src/features/cases/sim-repository.ts`
- Modify: `src/lib/db/database.types.ts` (kolom `indicator`)
- Test: `tests/cases-repository.test.ts`, `tests/supabase-migration-contract.test.ts`

**Interfaces**:
- **Produces**:
  ```ts
  export type CaseStatus = "open" | "investigating" | "resolved" | "false_positive";
  export interface CaseRecord { id: string; code: string; title: string; indicator: string | null; severity: ScanSeverity; status: IncidentStatus; sourceModule: string; createdAt: string; updatedAt: string; resolvedAt: string | null; }
  export interface CaseTimelineItem { at: string; kind: "scan" | "status" | "created"; scanJobId?: string; summary?: ScanSummary; status?: IncidentStatus; note?: string; actorId?: string | null; }
  export interface CasesRepository {
    findActiveByIndicator(indicator: string): Promise<CaseRecord | null>;
    create(input: { title: string; indicator: string | null; severity: ScanSeverity; sourceModule: string; actorId: string | null }): Promise<CaseRecord>; // melempar CaseConflictError saat bentrok unique index
    attachScan(caseId: string, scanJobId: string): Promise<void>;
    raiseSeverity(caseId: string, severity: ScanSeverity): Promise<void>; // tidak pernah menurunkan
    list(filters: { status?: CaseStatus; limit: number }): Promise<CaseRecord[]>;
    get(id: string): Promise<{ case: CaseRecord; timeline: CaseTimelineItem[] } | null>;
    updateStatus(id: string, next: CaseStatus, note: string | null, actorId: string): Promise<CaseRecord>; // melempar CaseTransitionError
  }
  export function getCasesRepository(): CasesRepository;
  ```

**Steps**:
- [ ] RED: test sim-repository untuk transisi sah dan tidak sah, `raiseSeverity` tidak menurunkan, satu kasus aktif per indikator, dan timeline urut waktu. Test kontrak migrasi 0006.
- [ ] GREEN, jalankan test, `pnpm run typecheck` exit 0.
- [ ] Commit `feat(cases): add cases repository on incidents table (migration 0006)`

### Task 3.2: Pengarsipan otomatis temuan (R4, R5, R6, R8)

**Files**:
- Create: `src/features/cases/file-finding.ts`
- Modify: `src/features/soc-workspace/scan-history.ts`: setelah riwayat tersimpan, panggil `fileFinding` jika severity `high` atau `critical`. Kegagalan di langkah ini hanya dicatat ke log.
- Test: `tests/cases-file-finding.test.ts`

**Interfaces**:
- **Consumes**: `summarizeScanJob`, `CasesRepository`, `recordCompletedScanJob`
- **Produces**: `export async function fileFinding(input: { scanJobId: string; summary: ScanSummary; actorId: string | null; manual: boolean }, repo?: CasesRepository): Promise<{ caseId: string; created: boolean } | null>` (mengembalikan `null` jika otomatis dan severity di bawah `high`, atau indikator kosong)

**Steps**:
- [ ] RED: test AC5 (dua URL berbeda dengan domain sama masuk ke satu kasus), AC6 (kasus resolved menghasilkan kasus baru), bentrok `CaseConflictError` dibaca ulang lalu dilampirkan, manual dengan severity low tetap membuat kasus, dan audit log tertulis.
- [ ] GREEN, jalankan test, `pnpm run typecheck` exit 0.
- [ ] Commit `feat(cases): auto-file high and critical findings into cases by indicator`

### Task 3.3: API kasus

**Files**:
- Create: `src/app/api/cases/route.ts` (GET, POST), `src/app/api/cases/[id]/route.ts` (GET, PATCH), `src/features/cases/schemas.ts`
- Test: `tests/cases-routes.test.ts`

**Steps**:
- [ ] RED: test `401`/`403`, cek same-origin pada POST/PATCH, `404` untuk scan dan kasus yang tidak ada, `409` untuk scan yang sudah punya kasus dan transisi tidak sah, `422` untuk catatan kosong saat resolve (AC7).
- [ ] GREEN memakai `getCurrentAnalystSession` dan `isSameOrigin` seperti route yang sudah ada.
- [ ] Jalankan test, `pnpm run typecheck` exit 0.
- [ ] Commit `feat(cases): add cases API`

### Task 3.4: Halaman Kasus dan tombol "Jadikan Kasus"

**Files**:
- Create: `src/app/dashboard/kasus/page.tsx`, `src/app/dashboard/kasus/kasus-client.tsx`, `src/app/dashboard/kasus/[id]/page.tsx`, `src/app/dashboard/kasus/[id]/kasus-detail-client.tsx`
- Modify: `src/app/dashboard/riwayat/riwayat-client.tsx` (tombol "Jadikan Kasus" atau tautan kode kasus), `src/components/layout/soc-shell.tsx` (menu "Kasus"), `src/features/assistant/catalog.ts` (entri `kasus`)

**Steps**:
- [ ] Daftar kasus dengan filter status. Detail berisi timeline, tombol status sesuai transisi yang sah, dan dialog catatan untuk resolve/false positive (bisa ditutup dengan `Escape`, fokus terjebak di dalam dialog). State loading/kosong/error/tidak ditemukan.
- [ ] Cek manual 360px dan 1280px, keyboard, tema gelap dan terang.
- [ ] `pnpm run typecheck`, `pnpm run lint` exit 0.
- [ ] Commit `feat(cases): add cases list, detail timeline and file-as-case action`

### Task 3.5: Tile dashboard

**Files**:
- Modify: `src/app/dashboard/page.tsx`: tile "Kasus terbuka" dan "Kasus kritis" (tautan ke `/dashboard/kasus?status=open`), panel 5 kasus terbaru, panel 5 riwayat scan terbaru.

**Steps**:
- [ ] Implementasi, lalu jalankan verifikasi akhir: `pnpm run test`, `pnpm run typecheck`, `pnpm run lint`, `pnpm run build` exit 0 (AC10).
- [ ] Jalankan ulang grep AC3.
- [ ] Commit `feat(dashboard): show open cases and latest scans`

---

## Catatan deploy
- Migrasi `0005` dan `0006` harus dijalankan di Supabase sebelum kode baru dipakai di sana. Keduanya hanya DDL, tanpa backfill, dan aman untuk tabel yang sudah berisi data.
- Tabel `approvals` dan baris lama di `incidents` tidak berubah.
