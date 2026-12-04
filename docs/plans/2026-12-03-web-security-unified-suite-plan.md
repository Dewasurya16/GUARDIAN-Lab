# Web Security Unified Suite Implementation Plan

**Goal**: Membangun ulang halaman `/dashboard/modules/web-security` menjadi pusat keamanan web terpadu yang menggabungkan *Passive Website Vulnerability Scanner*, *Threat Intelligence Checker* (URL/IP/Hash + Redirect Tracer + VirusTotal/Safe Browsing + Fallback Lokal), dan *AI Security Assistant* (Auto-Summary Bahasa Awam, Cuplikan Kode Perbaikan, Panel Chat Kontekstual, dan Analisis Pesan Penipuan).
**Tech Stack**: Next.js 15 App Router, React 19, TypeScript 5.8, Tailwind CSS v4, Zod 3, Vercel AI SDK (`ai` + `@ai-sdk/google` / `@ai-sdk/groq` / `@ai-sdk/openai-compatible` via `src/lib/ai/hybrid-router.ts`), `tldts`, Node.js `tls`/`dns/promises`, Vitest 3.
**Spec**: `docs/specs/2026-12-03-web-security-unified-suite-spec.md`

---

### Task 1: Shared SSRF Guard, Env Schema & Web Security Domain Contracts

**Files**:
- Modify: `src/lib/env.ts` (tambah `GOOGLE_SAFE_BROWSING_API_KEY: OptionalSecretSchema`)
- Modify: `.env.example` (dokumentasikan `GOOGLE_SAFE_BROWSING_API_KEY=`)
- Create: `src/lib/tools/ssrf-guard.ts`
- Modify: `src/features/web-security/types.ts`
- Test: `tests/web-security-suite.test.ts`

**Interfaces**:
- **Consumes**: `isPrivateOrReservedIpv4`, `isPrivateOrReservedIpv6` dari `src/lib/ai/hybrid-router.ts`.
- **Produces**:
  - `MAX_WEB_SCAN_TIMEOUT_MS = 8_000`
  - `isBlockedIpAddress(ip: string): boolean` (termasuk IPv4-mapped IPv6 `::ffff:...`)
  - `assertSafePublicHost(hostname: string, dnsLookupImpl?): Promise<string[]>`
  - `assertSafePublicUrl(rawUrl: string, dnsLookupImpl?): Promise<URL>`
  - Tipe domain terpadu: `FindingSeverity`, `WebSecurityFinding`, `PublicFileCheck`, `DetectedTechnology`, `FixSnippetBundle`, `RedirectHop`, `ThreatReputationStatus`, `ThreatIntelReport`, `WebAiSummary`, `ScamAnalysisReport`, `UnifiedScanHistoryItem`.

**Steps**:
- [ ] Step 1 (RED): Tulis tes unit di `tests/web-security-suite.test.ts` yang memverifikasi pemblokiran `localhost`, `127.0.0.1`, `10.x`, `172.16.x`, `192.168.x`, `169.254.169.254`, `::1`, `::ffff:127.0.0.1`, DNS rebinding ke IP privat, dan batas timeout <= 8000ms.
- [ ] Step 2: Jalankan `pnpm test tests/web-security-suite.test.ts` dan pastikan gagal karena modul belum ada.
- [ ] Step 3 (GREEN): Implementasikan `src/lib/tools/ssrf-guard.ts`, perbarui `src/lib/env.ts`, `.env.example`, dan `src/features/web-security/types.ts`.
- [ ] Step 4: Jalankan `pnpm test tests/web-security-suite.test.ts tests/env-logger.test.ts` dan pastikan 0 error.

---

### Task 2: Enhanced Passive Website Vulnerability Scanner & Remediation Snippets

**Files**:
- Modify: `src/lib/tools/web-security.ts`
- Create: `src/lib/tools/web-remediation-snippets.ts`
- Test: `tests/web-security-suite.test.ts`

**Interfaces**:
- **Consumes**: `assertSafePublicHost`, `MAX_WEB_SCAN_TIMEOUT_MS` dari `src/lib/tools/ssrf-guard.ts`; tipe dari `src/features/web-security/types.ts`.
- **Produces**:
  - `runWebSecurityScan(rawInput, deps)` diperkaya dengan: `isHttps`, detail validitas sertifikat TLS (`authorized`, `authorizationError`, `isSelfSigned`, `validFrom`), kualitas 6 HTTP Security Headers (`qualityNote`, deteksi `unsafe-inline`/`unsafe-eval`/HSTS pendek), `detectedTechnologies`, `publicFiles` (`robotsTxt`, `securityTxt`), `findings` terkelompok (`Critical` | `High` | `Medium` | `Low` | `Info`), `findingCounts`, dan `fixSnippets` (Nginx/Apache/Next.js).
  - Tetap 100% kompatibel dengan `tests/stage-4c-scanners.test.ts` (`securityScore`, `grade`, `headers`, `informationLeakHeaders`, `tls`, `urlscan`, `sourcesUsed`, `sourcesSkipped`).

**Steps**:
- [ ] Step 1 (RED): Tambah tes unit untuk pemeriksaan kualitas header lemah (CSP `unsafe-eval`, HSTS `max-age=60`), deteksi teknologi (`Server`, `X-Powered-By`), pemeriksaan `robots.txt` & `security.txt`, pengelompokan risiko `Critical..Info`, serta generator snippet Nginx/Apache/Next.js.
- [ ] Step 2: Jalankan `pnpm test tests/web-security-suite.test.ts` dan konfirmasi gagal sesuai ekspektasi.
- [ ] Step 3 (GREEN): Implementasikan `src/lib/tools/web-remediation-snippets.ts` dan perbarui `src/lib/tools/web-security.ts` (menggunakan `redirect: "manual"` + SSRF check di tiap hop dan timeout <= 8 detik).
- [ ] Step 4: Jalankan `pnpm test tests/web-security-suite.test.ts tests/stage-4c-scanners.test.ts` dan pastikan keduanya lulus 100%.

---

### Task 3: Threat Intelligence Checker (Redirect Tracer, Heuristics, DNS/WHOIS, VT + Safe Browsing + Fallback)

**Files**:
- Create: `src/lib/tools/web-threat-intel.ts`
- Test: `tests/web-security-suite.test.ts`

**Interfaces**:
- **Consumes**: `assertSafePublicHost`, `isBlockedIpAddress`, `MAX_WEB_SCAN_TIMEOUT_MS` dari `src/lib/tools/ssrf-guard.ts`; `extractDomainIntelligence`, `detectTyposquatting` dari `src/lib/tools/osint-phishing.ts`.
- **Produces**:
  - `ThreatCheckInputSchema` (`indicator: string`, mendukung URL, domain, IP, MD5 32-hex, SHA-256 64-hex)
  - `detectIndicatorKind(raw: string): "url" | "domain" | "ip" | "md5" | "sha256"`
  - `traceRedirectChain(startUrl, deps): Promise<RedirectTraceSummary>` (maks 8 hop, SSRF check tiap hop, total budget <= 8 detik)
  - `runThreatIntelligenceCheck(rawInput, deps): Promise<ThreatIntelReport>` dengan status `Aman` | `Mencurigakan` | `Berbahaya`, VirusTotal API v3, Google Safe Browsing API v4, dan fallback transparan `Mode Demo / Heuristik Lokal`.

**Steps**:
- [ ] Step 1 (RED): Tambah tes untuk deteksi URL/IP/MD5/SHA-256, pemblokiran SSRF pada hop redirect kedua (`https://pub.example -> http://169.254.169.254`), heuristik phishing (typosquatting, subdomain berlebihan, HTTP tidak aman), respons live mock VirusTotal & Google Safe Browsing, serta graceful fallback saat API key kosong (`demoFallbackActive: true`).
- [ ] Step 2: Jalankan `pnpm test tests/web-security-suite.test.ts` dan konfirmasi gagal.
- [ ] Step 3 (GREEN): Implementasikan `src/lib/tools/web-threat-intel.ts`.
- [ ] Step 4: Jalankan `pnpm test tests/web-security-suite.test.ts` dan pastikan lulus.

---

### Task 4: AI Security Assistant Engine (Auto-Summary, Scam Message Analyzer & Contextual Chat)

**Files**:
- Create: `src/lib/ai/web-security-assistant.ts`
- Test: `tests/web-security-suite.test.ts`

**Interfaces**:
- **Consumes**: `executeWithHybridRouter`, `createLanguageModelForTarget`, `HybridRouterConfig` dari `src/lib/ai/hybrid-router.ts`; `runThreatIntelligenceCheck` dari `src/lib/tools/web-threat-intel.ts`.
- **Produces**:
  - `buildSafeWebAiRouterConfig(): HybridRouterConfig` (aman dipakai di mode simulasi tanpa kredensial Supabase)
  - `generateWebSecurityAiSummary(context, config?): Promise<WebAiSummary>` (*Apa Masalahnya*, *Apa Risikonya*, *Langkah Perbaikan Prioritas*, dengan fallback deterministik Bahasa Indonesia)
  - `analyzeScamMessage(rawInput, deps?): Promise<ScamAnalysisReport>` (ekstraksi URL otomatis, deteksi red flags penipuan Indonesia/Inggris, cek link via `runThreatIntelligenceCheck`, dan ringkasan AI)
  - `answerWebSecurityChat(rawInput, config?): Promise<WebAssistantChatResponse>` (chat kontekstual berdasarkan hasil scan aktif + riwayat chat).

**Steps**:
- [ ] Step 1 (RED): Tambah tes untuk auto-summary bahasa awam, ekstraksi link & deteksi pesan penipuan (urgensi palsu, permintaan OTP, link phishing), serta chat kontekstual (termasuk fallback deterministik ketika LLM offline).
- [ ] Step 2: Jalankan `pnpm test tests/web-security-suite.test.ts` dan konfirmasi gagal.
- [ ] Step 3 (GREEN): Implementasikan `src/lib/ai/web-security-assistant.ts`.
- [ ] Step 4: Jalankan `pnpm test tests/web-security-suite.test.ts` dan pastikan lulus.

---

### Task 5: Backend API Routes (Unified Scan, Threat Check, Scam Analyzer, AI Chat)

**Files**:
- Modify: `src/app/api/modules/web-security/route.ts`
- Create: `src/app/api/modules/web-security/threat-check/route.ts`
- Create: `src/app/api/modules/web-security/scam-analyze/route.ts`
- Create: `src/app/api/modules/web-security/assistant/route.ts`

**Interfaces**:
- **Consumes**: `getCurrentAnalystSession`, `getSocWorkspaceRepository`, `runWebSecurityScan`, `runThreatIntelligenceCheck`, `generateWebSecurityAiSummary`, `analyzeScamMessage`, `answerWebSecurityChat`.
- **Produces**: 4 endpoint REST Next.js Route Handlers berotentikasi sesi, tervalidasi Zod, proteksi SSRF (`400 SSRF_BLOCKED`), error envelope konsisten, dan pencatatan `audit_logs`.

**Steps**:
- [ ] Step 1: Implementasikan keempat route handler dengan sanitasi input, timeout 8 detik, dan error handling konsisten.
- [ ] Step 2: Jalankan `pnpm typecheck` untuk memastikan seluruh kontrak tipe route sinkron.

---

### Task 6: Unified Web Security Frontend Workspace, AI Chat Panel, Recent Scans & Print PDF Export

**Files**:
- Create: `src/app/dashboard/modules/[module]/web-security-workspace.tsx`
- Create: `src/app/dashboard/modules/[module]/web-security-panels.tsx` (kartu hasil Vulnerability Scanner, Threat Intelligence + Redirect Chain, Scam Message Analyzer, dan Code Fix Snippets Nginx/Apache/Next.js)
- Create: `src/app/dashboard/modules/[module]/web-security-chat-panel.tsx` (Interactive AI Security Assistant Chat Panel dengan quick prompts & konteks scan otomatis)
- Modify: `src/app/dashboard/modules/[module]/module-workspace-client.tsx` (hubungkan `moduleSlug === "web-security"` ke `<WebSecurityWorkspace />`)
- Modify: `src/app/globals.css` (tambahkan aturan `@media print` bersih untuk **Export Print-Friendly PDF**)

**Interfaces**:
- **Consumes**: Keempat endpoint `/api/modules/web-security*`, komponen bersama `ButtonSpinner`, `EmptyStatePanel`, `ErrorStatePanel`, dan sistem tema `DESIGN.md` (Obsidian Dark + Calm Light Mode).
- **Produces**: Halaman Web Security responsif 100% Bahasa Indonesia dengan:
  - *Unified Scanner Input Bar* + 3 tab cepat (*Scan Website*, *Cek Ancaman / Link*, *Analisis Pesan Penipuan*)
  - Animasi *loading* bertahap per fase pemindaian
  - Laporan terpadu (Skor 0-100 & Grade A-F, TLS, 6 Security Headers, Teknologi & `robots.txt`/`security.txt`, kartu temuan terkelompok `Critical..Info`, Status Reputasi `Aman`/`Mencurigakan`/`Berbahaya`, jalur redirect, DNS/WHOIS, Auto-Summary AI, Cuplikan Kode Perbaikan, Panel Chat AI Kontekstual)
  - *Recent Scans* di `localStorage` (muat ulang, buka kembali, hapus)
  - Tombol **Export JSON** dan **Export PDF (Cetak)**.

**Steps**:
- [ ] Step 1: Bangun komponen UI modular (`web-security-panels.tsx`, `web-security-chat-panel.tsx`, `web-security-workspace.tsx`) dan aturan `@media print` di `src/app/globals.css`.
- [ ] Step 2: Hubungkan `<WebSecurityWorkspace />` di `module-workspace-client.tsx`.
- [ ] Step 3: Jalankan audit klik-path (anti double-submit, `AbortController`, state Loading/Empty/Error, zero dead controls, mobile `375px` & Light/Dark mode).

---

### Task 7: Verification Gate (Tests, Typecheck, Lint, Build & Live Server Smoke Check)

**Steps**:
- [ ] Step 1: Jalankan `pnpm typecheck`, `pnpm lint`, `pnpm test`, dan `pnpm build`.
- [ ] Step 2: Jalankan server lokal dan verifikasi halaman `/dashboard/modules/web-security` serta respons API (termasuk verifikasi SSRF Guard menolak `127.0.0.1` & `169.254.169.254`, serta alur 3 tab utama) secara langsung.
- [ ] Step 3: Laporkan hasil bukti nyata seluruh perintah verifikasi kepada pengguna.
