# Desain UI Lengkap 4 Modul & Detail Insiden — Implementation Plan

**Goal**: Membangun halaman Detail Insiden (`/dashboard/incidents/[id]`) serta memisahkan dan melengkapi desain UI interaktif 4 Modul Keamanan ke dalam folder `src/features/<modul>/components/` sehingga tim memiliki antarmuka siap pakai yang bebas konflik branch di GitHub.  
**Tech Stack**: Next.js 15 (App Router), React 19, TypeScript strict, Tailwind CSS v4, Zod, Web Crypto API, Vitest.  
**Spec**: `docs/specs/2026-12-01-ui-modules-and-incident-detail-spec.md`  
**Design**: `DESIGN.md`

---

### Task 1: Repository & API Support for Incident Detail, Status Update & IOC List (TDD)

**Files**:
- Modify: `src/features/soc-workspace/types.ts`
- Modify: `src/features/soc-workspace/sim-store.ts`
- Modify: `src/features/soc-workspace/repository.ts`
- Create: `src/app/api/incidents/[id]/route.ts`
- Create: `src/app/api/incidents/[id]/iocs/route.ts`
- Modify: `tests/soc-workspace-repo.test.ts`

**Interfaces**:
- **Consumes**: `IncidentStatusSchema`, `IocInputSchema`, `normalizeIocValue`, `getCurrentAnalystSession`
- **Produces**:
  - `getIncidentDetail(incidentId: string): Promise<IncidentDetailBundle | null>` (memuat `incident`, `iocs`, `approvals`, `auditLogs`)
  - `updateIncidentStatus(incidentId: string, status: IncidentStatus, actor: VerifiedActor): Promise<IncidentRecord>`
  - `addIncidentIoc(incidentId: string, input: IocInput, actor: VerifiedActor): Promise<IncidentIocRecord>`
  - Endpoint `GET / PATCH /api/incidents/[id]` dan `POST /api/incidents/[id]/iocs`

**Steps**:
- [ ] Step 1 (RED): Tambahkan unit test di `tests/soc-workspace-repo.test.ts` untuk `getIncidentDetail`, `updateIncidentStatus` (+ pencatatan `audit_logs`), dan `addIncidentIoc` (normalisasi & validasi SHA-256/domain).
- [ ] Step 2: Jalankan `pnpm exec vitest run tests/soc-workspace-repo.test.ts` dan pastikan gagal (RED).
- [ ] Step 3 (GREEN): Implementasikan metode repositori pada `sim-store.ts` & `repository.ts` serta route API `/api/incidents/[id]` dan `/api/incidents/[id]/iocs`.
- [ ] Step 4: Jalankan `pnpm exec vitest run tests/soc-workspace-repo.test.ts` dan `pnpm run typecheck`.

---

### Task 2: Incident Detail Investigation Page (`/dashboard/incidents/[id]`) & Table Links

**Files**:
- Create: `src/app/dashboard/incidents/[id]/page.tsx`
- Create: `src/app/dashboard/incidents/[id]/incident-detail-client.tsx`
- Modify: `src/app/dashboard/incidents/incidents-client.tsx`
- Modify: `src/app/dashboard/page.tsx`

**Interfaces**:
- **Consumes**: `GET/PATCH /api/incidents/[id]`, `POST /api/incidents/[id]/iocs`, komponen badge & state dari `src/components/ui/`
- **Produces**:
  - Halaman ruang investigasi insiden dengan stepper siklus status, form & tabel IOC, visualisasi 7-tahap LangGraph AI workflow, daftar approval terkait, dan log audit terkait
  - Tautan klik langsung dari tabel `/dashboard/incidents` dan ringkasan `/dashboard` menuju `/dashboard/incidents/[id]`.

**Steps**:
- [ ] Step 1: Buat `incident-detail-client.tsx` dan `incidents/[id]/page.tsx` lengkap dengan state Loading, Not Found/Empty, dan Error.
- [ ] Step 2: Sambungkan tautan kode & judul insiden pada `incidents-client.tsx` dan `dashboard/page.tsx`.
- [ ] Step 3: Jalankan `pnpm run typecheck`.

---

### Task 3: Dedicated UI Screens for All 4 Security Modules (Branch-Isolated Layout)

**Files**:
- Create: `src/features/osint-phishing/components/osint-workspace.tsx`
- Create: `src/features/malware-scan/components/malware-workspace.tsx`
- Create: `src/features/web-security/components/web-security-workspace.tsx`
- Create: `src/features/network-anomaly/components/network-anomaly-workspace.tsx`
- Modify: `src/app/dashboard/modules/[module]/page.tsx`
- Delete/Replace: `src/app/dashboard/modules/[module]/module-workspace-client.tsx` (digantikan oleh 4 komponen terisolasi di `src/features/*`)

**Interfaces**:
- **Consumes**: `POST /api/modules/osint`, `POST /api/modules/dispatch`, `GET /api/approvals?status=approved`, kontrak `src/features/*/types.ts`
- **Produces**:
  - **OSINT & Phishing UI**: Sub-tab Domain/URL vs Email Header, kartu eTLD+1 & RDAP, tabel DNS (`A`, `AAAA`, `MX`, `TXT`), matriks `SPF/DKIM/DMARC`, dan status guard.
  - **Malware & File Scan UI**: Dropzone kalkulator `SHA-256` Web Crypto lokal di browser, opsi engine ClamAV/YARA, dispatch antrean `guardians-malware`, dan panel pratinjau kontrak `MalwareScanResult`.
  - **Web Security Scan UI**: Mode pasif vs Active Scanner dengan pemilih `approvalId` otomatis dari daftar approval `approved`, kartu 6 HTTP Security Headers, panel sertifikat TLS, dan tabel kontrak temuan `WebSecurityScanResult`.
  - **Network Anomaly SIEM UI**: Filter konektor `Wazuh`/`OpenSearch`, rentang waktu, IP RFC1918, tabel korelasi alert dengan badge MITRE ATT&CK, dan inspeksi detail JSON `NetworkAnomalyCorrelationResult`.

**Steps**:
- [ ] Step 1: Implementasikan keempat komponen modul di masing-masing folder `src/features/<modul>/components/`.
- [ ] Step 2: Perbarui `src/app/dashboard/modules/[module]/page.tsx` untuk me-render komponen modul yang sesuai beserta daftar insiden & approval `approved`.
- [ ] Step 3: Jalankan `pnpm run typecheck`.

---

### Task 4: Gate 2 Verification (`lint`, `typecheck`, `test`, `build`)

**Steps**:
- [ ] Step 1: Jalankan `pnpm run lint`, `pnpm run typecheck`, `pnpm run test`, dan `pnpm run build`.
- [ ] Step 2: Pastikan seluruh exit code `0` dan laporkan panduan navigasi tiap layar ke user.
