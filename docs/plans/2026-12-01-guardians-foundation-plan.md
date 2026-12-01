# GUARDIANS Super App — Foundation Implementation Plan (Langkah Pertama)

**Goal**: Membangun struktur folder modular, migrasi SQL + RLS Supabase, konfigurasi env/logger, kontrak Zod 4 modul keamanan, Hybrid Model Router (Ollama + Gemini/Groq), antrean BullMQ, tool OSINT/Phishing, workflow dasar LangGraph.js, dan kerangka Next.js App Router yang terverifikasi dengan unit test dan typecheck.  
**Tech Stack**: Next.js 15 (App Router), React 19, TypeScript 5 (strict), Tailwind CSS, Vercel AI SDK (`ai`, `@ai-sdk/react`, `@ai-sdk/google`, `@ai-sdk/groq`, `@ai-sdk/openai-compatible`), LangGraph.js (`@langchain/langgraph`), Zod, Pino, Supabase (`@supabase/supabase-js`, `@supabase/ssr`), BullMQ + `ioredis`, `tldts`, Vitest.  
**Spec**: `docs/specs/2026-12-01-guardians-foundation-spec.md`  
**ADR**: `docs/adr/001-hybrid-architecture-stack.md`  
**Blueprint**: `docs/architecture/001-guardians-blueprint-and-workflow.md`

---

### Task 1: Project Configuration, Env Validator & Pino Logger

**Files**:
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `next.config.ts`
- Create: `postcss.config.mjs`
- Create: `vitest.config.ts`
- Create: `.gitignore`
- Create: `.env.example`
- Create: `src/lib/env.ts`
- Create: `src/lib/logger.ts`
- Test: `tests/env-logger.test.ts`

**Interfaces**:
- **Consumes**: `process.env`
- **Produces**:
  - `parseServerEnv(rawEnv?: NodeJS.ProcessEnv): ServerEnv`
  - `getServerEnv(): ServerEnv`
  - `getPublicEnv(): PublicEnv`
  - `logger` (Pino instance dengan redaksi `authorization`, `apiKey`, `serviceRoleKey`, `password`, `token`, `cookie`) dan `createChildLogger(bindings: Record<string, unknown>)`

**Steps**:
- [x] Step 1 (RED): Tulis test di `tests/env-logger.test.ts` untuk memverifikasi kegagalan fail-fast saat `NEXT_PUBLIC_SUPABASE_URL` / `OLLAMA_BASE_URL` tidak valid, parsing `INTERNAL_DOMAINS` (CSV ke array bersih), serta redaksi key sensitif di logger Pino.
- [x] Step 2: Jalankan `pnpm exec vitest run tests/env-logger.test.ts` dan konfirmasi gagal sesuai ekspektasi.
- [x] Step 3 (GREEN): Implementasikan `src/lib/env.ts`, `src/lib/logger.ts`, `.env.example`, dan konfigurasi proyek dasar.
- [x] Step 4: Jalankan `pnpm exec vitest run tests/env-logger.test.ts` dan `pnpm exec tsc --noEmit`, konfirmasi 0 error.

---

### Task 2: Supabase Cybersec Migration, RLS Policies & Typed DB Clients

**Files**:
- Create: `supabase/migrations/0001_init_cybersec.sql`
- Create: `src/lib/db/database.types.ts`
- Create: `src/lib/db/supabase-server.ts`
- Create: `src/lib/db/supabase-admin.ts`
- Test: `tests/supabase-migration-contract.test.ts`

**Interfaces**:
- **Consumes**: `getServerEnv`, `getPublicEnv` dari `src/lib/env.ts`
- **Produces**:
  - Migrasi SQL `0001_init_cybersec.sql` (tabel `user_profiles`, `incidents`, `iocs`, `scan_jobs`, `approvals`, `audit_logs`, enum, index, trigger `updated_at`, helper `public.current_user_role()`, RLS penuh)
  - `Database` type di `src/lib/db/database.types.ts`
  - `createSupabaseServerClient(): Promise<SupabaseClient<Database>>` di `src/lib/db/supabase-server.ts`
  - `createSupabaseAdminClient(): SupabaseClient<Database>` (dengan guard anti-browser `typeof window !== "undefined"`) di `src/lib/db/supabase-admin.ts`

**Steps**:
- [x] Step 1 (RED): Tulis test kontrak di `tests/supabase-migration-contract.test.ts` untuk memastikan file migrasi memuat 6 tabel wajib, `ENABLE ROW LEVEL SECURITY` untuk semua tabel, pembatasan write `audit_logs` & update `scan_jobs`, serta guard anti-browser pada `supabase-admin.ts`.
- [x] Step 2: Jalankan `pnpm exec vitest run tests/supabase-migration-contract.test.ts` dan konfirmasi gagal.
- [x] Step 3 (GREEN): Tulis `supabase/migrations/0001_init_cybersec.sql`, `src/lib/db/database.types.ts`, `src/lib/db/supabase-server.ts`, dan `src/lib/db/supabase-admin.ts`.
- [x] Step 4: Jalankan `pnpm exec vitest run tests/supabase-migration-contract.test.ts` dan `pnpm exec tsc --noEmit`.

---

### Task 3: Canonical Security Zod Schemas & 4-Module Port Contracts

**Files**:
- Create: `src/lib/schemas/security.ts`
- Create: `src/features/osint-phishing/types.ts`
- Create: `src/features/malware-scan/types.ts`
- Create: `src/features/web-security/types.ts`
- Create: `src/features/network-anomaly/types.ts`
- Test: `tests/security-schemas.test.ts`

**Interfaces**:
- **Consumes**: `zod`
- **Produces**:
  - `DataClassificationSchema` (`"internal_sensitive" | "public_ioc"`)
  - `SecurityModuleSchema` (`"osint_phishing" | "malware_scan" | "web_security" | "network_anomaly"`)
  - `IocTypeSchema`, `IocInputSchema`, `IncidentSeveritySchema`, `IncidentStatusSchema`, `ApprovalStatusSchema`, `ScanJobStatusSchema`, `TriageRequestSchema`, `TriageResultSchema`, `AuditLogEntrySchema`
  - Port & interface tipe untuk keempat modul keamanan (`OsintPhishingProvider`, `MalwareScanDispatcher`, `WebSecurityScannerPort`, `NetworkAnomalyConnectorPort`)

**Steps**:
- [x] Step 1 (RED): Tulis unit test di `tests/security-schemas.test.ts` untuk validasi SHA-256 valid/invalid, normalisasi IOC, penolakan nilai `dataClassification` liar, serta validasi `TriageResultSchema`.
- [x] Step 2: Jalankan `pnpm exec vitest run tests/security-schemas.test.ts` dan konfirmasi gagal.
- [x] Step 3 (GREEN): Implementasikan `src/lib/schemas/security.ts` dan 4 file interface di `src/features/*/types.ts`.
- [x] Step 4: Jalankan `pnpm exec vitest run tests/security-schemas.test.ts` dan `pnpm exec tsc --noEmit`.

---

### Task 4: Hybrid Model Router & RFC1918 / Internal Data Guard

**Files**:
- Create: `src/lib/ai/hybrid-router.ts`
- Test: `tests/hybrid-router.test.ts`

**Interfaces**:
- **Consumes**: `getServerEnv`, `logger`, `DataClassification` dari `src/lib/schemas/security.ts`
- **Produces**:
  - `detectSensitiveIndicators(text: string, internalDomains?: string[]): SensitiveIndicatorReport`
  - `classifyAndResolveRoute(input: HybridRouteInput): HybridRouteDecision`
  - `executeWithHybridRouter<T>(input: HybridExecutionInput<T>): Promise<HybridExecutionResult<T>>`
  - `createLanguageModelForTarget(target: ModelTarget): LanguageModel`
  - `HybridRouterError` (typed error dengan kode `"LOCAL_MODEL_UNAVAILABLE" | "ALL_PROVIDERS_UNAVAILABLE" | "CLOUD_BLOCKED_FOR_SENSITIVE"`)

**Steps**:
- [x] Step 1 (RED): Tulis test menyeluruh di `tests/hybrid-router.test.ts` mencakup:
  - Deteksi RFC1918 (`10.x`, `172.16-31.x`, `192.168.x`), CGNAT (`100.64.x`), loopback (`127.0.0.1`, `::1`), link-local (`169.254.169.254`, `fe80::1`), IPv6 ULA (`fc00::1`, `fd12::1`), dan domain internal (`.internal`, `.local`, custom env).
  - Auto-escalate `public_ioc` yang mengandung IP privat ke `internal_sensitive` -> Ollama.
  - Cloud routing (`gemini` / `groq`) untuk `public_ioc` bersih + fallback otomatis ke `ollama` bila cloud error.
  - **Fail-closed**: `internal_sensitive` melempar `HybridRouterError("LOCAL_MODEL_UNAVAILABLE")` saat Ollama error, dengan 0 pemanggilan ke cloud.
- [x] Step 2: Jalankan `pnpm exec vitest run tests/hybrid-router.test.ts` dan konfirmasi gagal.
- [x] Step 3 (GREEN): Implementasikan `src/lib/ai/hybrid-router.ts`.
- [x] Step 4: Jalankan `pnpm exec vitest run tests/hybrid-router.test.ts` dan `pnpm exec tsc --noEmit`.

---

### Task 5: BullMQ Job Queues & Worker Bootstrap Skeleton

**Files**:
- Create: `src/workers/redis.ts`
- Create: `src/workers/queues.ts`
- Create: `src/workers/index.ts`
- Test: `tests/queues.test.ts`

**Interfaces**:
- **Consumes**: `getServerEnv`, `logger`, `SecurityModule` & job payload Zod schemas dari `src/lib/schemas/security.ts`
- **Produces**:
  - `QUEUE_NAMES` (`osint`, `malware`, `webSecurity`, `networkAnomaly`)
  - `ScanJobPayloadSchema` (discriminated union per modul)
  - `getScanQueue(module: SecurityModule): Queue`
  - `enqueueSecurityScanJob(payload: ScanJobPayload, opts?: EnqueueOptions): Promise<EnqueuedScanJob>`
  - `DEFAULT_JOB_OPTIONS` (retry exponential backoff, cleanup bounded)

**Steps**:
- [x] Step 1 (RED): Tulis test di `tests/queues.test.ts` untuk memverifikasi pemetaan modul ke nama queue, validasi payload job per modul (menolak payload malformed sebelum menyentuh Redis), dan opsi retry default.
- [x] Step 2: Jalankan `pnpm exec vitest run tests/queues.test.ts` dan konfirmasi gagal.
- [x] Step 3 (GREEN): Implementasikan `src/workers/redis.ts`, `src/workers/queues.ts`, dan `src/workers/index.ts`.
- [x] Step 4: Jalankan `pnpm exec vitest run tests/queues.test.ts` dan `pnpm exec tsc --noEmit`.

---

### Task 6: OSINT & Phishing Tool Framework (Zod + `tldts` + DNS/RDAP + SSRF Guard)

**Files**:
- Create: `src/lib/tools/osint-phishing.ts`
- Test: `tests/osint-phishing.test.ts`

**Interfaces**:
- **Consumes**: `tldts`, `node:dns/promises`, `detectSensitiveIndicators` dari `src/lib/ai/hybrid-router.ts`, kontrak `src/features/osint-phishing/types.ts`
- **Produces**:
  - `OsintPhishingInputSchema`, `OsintPhishingResultSchema`
  - `extractDomainIntelligence(target: string)` (menggunakan `tldts`)
  - `detectTyposquatting(domain: string, protectedBrands: string[]): TyposquattingFinding` (Levenshtein + homoglyph/lookalike check)
  - `analyzeOsintPhishing(rawInput: unknown, deps?: OsintToolDeps): Promise<OsintPhishingResult>` (dengan proteksi SSRF untuk RDAP/IP privat dan nol eksekusi shell)

**Steps**:
- [x] Step 1 (RED): Tulis test di `tests/osint-phishing.test.ts` mencakup ekstraksi eTLD+1 via `tldts`, deteksi typosquatting (`g00gle-secure.com` vs `google.com`), proteksi SSRF terhadap `http://169.254.169.254/latest/meta-data` & `192.168.1.1`, dan enrichment DNS/RDAP via injected mock adapter.
- [x] Step 2: Jalankan `pnpm exec vitest run tests/osint-phishing.test.ts` dan konfirmasi gagal.
- [x] Step 3 (GREEN): Implementasikan `src/lib/tools/osint-phishing.ts`.
- [x] Step 4: Jalankan `pnpm exec vitest run tests/osint-phishing.test.ts` dan `pnpm exec tsc --noEmit`.

---

### Task 7: LangGraph.js Security Triage Workflow & Supabase Audit Persistence

**Files**:
- Create: `src/lib/ai/agent-workflow.ts`
- Test: `tests/agent-workflow.test.ts`

**Interfaces**:
- **Consumes**: `@langchain/langgraph`, `src/lib/ai/hybrid-router.ts`, `src/lib/tools/osint-phishing.ts`, `src/lib/db/supabase-admin.ts`, `src/lib/schemas/security.ts`, `src/lib/logger.ts`
- **Produces**:
  - `AgentPersistencePort` (interface port untuk menyimpan hasil triage, approval `pending`, dan `audit_logs`, plus implementasi default `createSupabaseAgentPersistence()`)
  - `buildSecurityTriageGraph(deps?: AgentWorkflowDeps)`
  - `runSecurityTriageWorkflow(rawInput: unknown, deps?: AgentWorkflowDeps): Promise<TriageWorkflowOutput>`

**Steps**:
- [x] Step 1 (RED): Tulis test di `tests/agent-workflow.test.ts` menggunakan in-memory fake persistence & mock router/tool untuk memverifikasi:
  - Alur normal `public_ioc` OSINT menghasilkan verdict + menulis `audit_logs` dengan metadata provider/model.
  - Input berisiko tinggi (atau memerlukan active scan) otomatis memicu node `createApprovalRequest` dengan status `pending` dan mengubah status incident ke `awaiting_approval`.
  - Input mengandung IP privat RFC1918 otomatis di-escalate ke `internal_sensitive` dan tercatat di audit trail.
- [x] Step 2: Jalankan `pnpm exec vitest run tests/agent-workflow.test.ts` dan konfirmasi gagal.
- [x] Step 3 (GREEN): Implementasikan `src/lib/ai/agent-workflow.ts`.
- [x] Step 4: Jalankan `pnpm exec vitest run tests/agent-workflow.test.ts` dan `pnpm exec tsc --noEmit`.

---

### Task 8: Next.js App Router Foundation Shell & Streaming Triage Route + Full Verification

**Files**:
- Create: `src/app/layout.tsx`
- Create: `src/app/globals.css`
- Create: `src/app/page.tsx`
- Create: `src/app/api/health/route.ts`
- Create: `src/app/api/triage/route.ts`

**Interfaces**:
- **Consumes**: `runSecurityTriageWorkflow`, `createSupabaseServerClient`, `TriageRequestSchema`, `logger`
- **Produces**:
  - `GET /api/health` (status layanan & kebijakan hybrid routing tanpa membocorkan secret)
  - `POST /api/triage` (validasi auth Supabase server + Zod + eksekusi/streaming hasil triage workflow)
  - Halaman fondasi SOC status shell (zero dead links, responsive, Loading/Empty/Error state siap pakai)

**Steps**:
- [x] Step 1: Implementasikan route handlers & fondasi layout App Router.
- [x] Step 2: Jalankan verifikasi penuh Gate 2:
  - `pnpm exec tsc --noEmit`
  - `pnpm exec vitest run`
  - `pnpm run build`
- [x] Step 3: Laporkan bukti output perintah asli dan langkah instalasi dependencies awal ke user.
