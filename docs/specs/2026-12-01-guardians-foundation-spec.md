# GUARDIANS Super App — Capability Spec (Phase 1: Hybrid Core Foundation)

**Tanggal**: 2026-12-01  
**Status**: Menunggu Persetujuan Gate 1A/1B  
**Versi**: 1.0.0  

---

## 1. Outcome & Actors

### Target Pengguna & Aktor Sistem
| Aktor | Peran & Hak Akses | Tugas Utama |
|---|---|---|
| **SOC Analyst (`soc_analyst`)** | Pengguna terautentikasi Supabase Auth dengan role `soc_analyst` di `public.user_profiles`. | Membuat & meninjau `incidents`, menganalisis `iocs`, memicu triage AI Agent, memantau progres `scan_jobs`, serta menyetujui/menolak permintaan `approvals` berisiko tinggi (HITL). |
| **SOC Admin (`admin`)** | Pengguna terautentikasi dengan role `admin` di `public.user_profiles`. | Seluruh hak `soc_analyst`, ditambah manajemen profil peran analis, penghapusan/pengarsipan insiden sensitif, dan audit penuh `audit_logs`. |
| **Server & Isolated Worker (`service_role`)** | Proses backend Next.js API/Agent & BullMQ Worker menggunakan `SUPABASE_SERVICE_ROLE_KEY`. | Satu-satunya entitas yang diizinkan menulis `audit_logs`, memperbarui status/hasil `scan_jobs`, serta mengeksekusi operasi latar belakang terisolasi. |

### Core Job-to-be-Done (Langkah Pertama — Fondasi Hybrid)
Membangun tulang punggung teknis **GUARDIANS Super App** yang modular, aman secara kedaulatan data (*data sovereignty*), dan siap diperluas untuk 4 modul keamanan instansi (**Threat OSINT & Phishing**, **Malware & File Scan**, **Web Security Scan**, dan **Network Anomaly**), sehingga tim dapat langsung membangun fitur UI dan worker di atas kontrak tipe, skema RLS, Hybrid Model Router, dan workflow LangGraph.js yang teruji.

### Explicit Non-Goals (Di Luar Ruang Lingkup Langkah Pertama)
- Belum menjalankan container aktual ClamAV, YARA, scanner web aktif (Nuclei/ZAP), atau konektor produksi Wazuh/OpenSearch (hanya kerangka interface, kontrak Zod, dan definisi queue BullMQ).
- Belum membangun halaman manajemen user CRUD penuh, SSO SAML/OIDC instansi, atau ekspor laporan PDF.
- Belum membangun dashboard visual lengkap dengan chart real-time produksi (Langkah Pertama menyiapkan layout fondasi App Router, route health, dan endpoint triage streaming dasar sesuai `DESIGN.md` yang akan disusun di fase UI).

---

## 2. Business Rules & Security Invariants

- [ ] **Invariant 1 — Kedaulatan Data (Zero Cloud Leakage)**:
  - Setiap payload bertanda `dataClassification: "internal_sensitive"` **WAJIB** diproses oleh model lokal **Ollama** dan **TIDAK PERNAH** dikirim ke provider cloud (Gemini/Groq).
  - Sebelum rute `public_ioc` dikirim ke cloud, *Data Classification Guard* wajib memindai seluruh teks/IOC terhadap pola sensitif: IPv4 privat RFC1918 (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), CGNAT RFC6598 (`100.64.0.0/10`), loopback (`127.0.0.0/8`, `::1`), link-local (`169.254.0.0/16`, `fe80::/10`), IPv6 ULA (`fc00::/7`), serta domain internal instansi (`.internal`, `.local`, `.corp`, `.lan`, dan daftar `INTERNAL_DOMAINS` dari env). Jika terdeteksi, klasifikasi **otomatis dinaikkan (auto-escalate)** menjadi `internal_sensitive` dan dikunci ke Ollama lokal.
- [ ] **Invariant 2 — Fail-Closed untuk Data Sensitif**:
  - Jika rute `public_ioc` gagal mengakses cloud (timeout, 429, 5xx, atau API key kosong), router otomatis **fallback ke Ollama lokal** sambil mencatat peringatan di Pino dan metadata audit.
  - Jika rute `internal_sensitive` gagal mengakses Ollama lokal, sistem **WAJIB GAGAL AMAN (fail-closed)** dan melempar error terstruktur — **DILARANG** fallback ke cloud.
- [ ] **Invariant 3 — Nol Eksekusi Shell Mentah dari LLM**:
  - Tidak ada tool AI Agent maupun worker yang boleh meneruskan input/output LLM ke `child_process.exec`, `spawn` shell, atau eval string.
  - Seluruh tool menerima parameter tervalidasi **Zod** secara ketat, menggunakan library native/typed (`node:dns/promises`, `tldts`, `fetch` dengan timeout + proteksi SSRF), atau mengirim payload terstruktur ke antrean **BullMQ** untuk diproses worker terisolasi.
- [ ] **Invariant 4 — Human-in-the-Loop (HITL) untuk Aksi Berisiko**:
  - Setiap rekomendasi aksi aktif/berisiko tinggi (misalnya: *active web scan*, *file quarantine*, *firewall/SIEM containment*, atau *external threat takedown*) wajib membuat record `approvals` berstatus `pending` dan menahan eksekusi hingga analis (`soc_analyst` / `admin`) memberikan keputusan `approved` atau `rejected`.
- [ ] **Invariant 5 — Integritas Audit & Worker (Server-Only Write)**:
  - Pengguna klien (`authenticated`) tidak boleh meng-`INSERT`, `UPDATE`, atau `DELETE` tabel `audit_logs`, serta tidak boleh memodifikasi kolom status/hasil pada `scan_jobs` secara langsung via Supabase client browser. Penulisan `audit_logs` dan pembaruan eksekusi `scan_jobs` hanya melalui `supabase-admin` (Service Role) di sisi server/worker.
- [ ] **Invariant 6 — Validasi Fail-Fast & Pemisahan Secret**:
  - Seluruh environment variable divalidasi dengan Zod (`src/lib/env.ts`). Secret server (`SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `REDIS_URL`) dilarang memiliki prefix `NEXT_PUBLIC_` dan tidak pernah diekspos ke client bundle.

---

## 3. State Lifecycles & Edge Cases

### Lifecycle `incidents.status`
`open` → `triaging` → `investigating` → `awaiting_approval` → `contained` → `resolved` | `false_positive`

### Lifecycle `scan_jobs.status`
`queued` → `active` → `completed` | `failed` | `cancelled`

### Lifecycle `approvals.status`
`pending` → `approved` | `rejected` | `expired`

### Penanganan Edge Cases
| Skenario | Perilaku yang Diharuskan |
|---|---|
| Input `public_ioc` ternyata berisi IP `192.168.10.25` atau domain `siem.internal` | Guard menaikkan klasifikasi ke `internal_sensitive`, memblokir jalur cloud, mengarahkan ke Ollama lokal, dan mencatat `escalatedFromPublic: true` di `audit_logs`. |
| Provider Cloud (Gemini/Groq) timeout atau HTTP 429/5xx | Hybrid Router otomatis fallback ke Ollama lokal, mengembalikan metadata `{ routedTo: "ollama", fallbackUsed: true, fallbackReason }`, dan mencatat log warning di Pino. |
| Ollama lokal mati saat memproses `internal_sensitive` | Router melempar `HybridRouterError("LOCAL_MODEL_UNAVAILABLE")` — tidak pernah mencoba cloud. |
| Tool OSINT menerima URL target menunjuk IP privat/metadata cloud (`169.254.169.254`, `127.0.0.1`) | SSRF Guard menolak request RDAP/HTTP sebelum koneksi keluar dibuat dan menandai temuan sebagai `internal_target_blocked`. |
| Analis tanpa role valid di `user_profiles` (atau `is_active = false`) mengakses Supabase | Semua query RLS mengembalikan 0 baris / `403 Forbidden` secara default (*deny-by-default*). |
| User biasa mencoba `INSERT` ke `audit_logs` atau `UPDATE` `scan_jobs.status` | Ditolak langsung oleh kebijakan RLS PostgreSQL. |

---

## 4. Data Model & Trust Boundaries

### Entitas Utama (`supabase/migrations/0001_init_cybersec.sql`)
1. `public.user_profiles`: Pemetaan `auth.users(id)` ke role RBAC (`soc_analyst`, `admin`) + status `is_active`.
2. `public.incidents`: Data insiden SOC, klasifikasi data, tingkat keparahan, modul sumber, dan kepemilikan analis.
3. `public.iocs`: Indikator kompromi (IP, domain, URL, SHA-256 hash, email) terkait insiden, nilai ternormalisasi, skor risiko, dan hasil enrichment JSONB.
4. `public.scan_jobs`: Jejak pekerjaan asinkron BullMQ (`queue_name`, `bullmq_job_id`, `module`, `status`, `payload`, `result`, `error_message`).
5. `public.approvals`: Gerbang *human-in-the-loop* (`pending | approved | rejected | expired`) terkait insiden/job dengan jejak `requested_by`, `decided_by`, dan `decision_reason`.
6. `public.audit_logs`: Jejak audit *append-only* mencatat aksi user, AI agent, hybrid router (provider/model/klasifikasi), dan worker.

### Batas Kepercayaan (Trust Boundaries)
- **Boundary A (Browser → Next.js App Router)**: Autentikasi cookie sesi Supabase via `src/lib/db/supabase-server.ts` (`@supabase/ssr`), seluruh payload request divalidasi Zod.
- **Boundary B (Agent Workflow → LLM Providers)**: Dijaga ketat oleh `src/lib/ai/hybrid-router.ts` (classification & RFC1918 guard).
- **Boundary C (Agent Workflow → Tools & Workers)**: Dijaga oleh kontrak Zod (`src/lib/schemas/security.ts`), SSRF guard, dan antrean terketik BullMQ (`src/workers/queues.ts`).
- **Boundary D (Server/Worker → PostgreSQL)**: `supabase-server.ts` mematuhi RLS pengguna; `supabase-admin.ts` hanya boleh diimpor di server/worker untuk audit & status update job.

---

## 5. Acceptance Criteria (Verifiable)

1. **Given** payload triage bertanda `public_ioc` namun teksnya mengandung `10.20.30.40` atau `mail.instansi.internal`, **When** diproses oleh `resolveHybridModel()` / `classifyPayload()`, **Then** hasil klasifikasi efektif menjadi `internal_sensitive`, jalur dipaksa ke `ollama`, dan flag eskalasi bernilai `true`.
2. **Given** payload `public_ioc` bersih (contoh domain publik `login-bank-verify.xyz`) dan provider cloud mengalami error, **When** `executeWithHybridRouter()` dipanggil, **Then** sistem otomatis fallback ke `ollama` dan mengembalikan `fallbackUsed: true`.
3. **Given** payload `internal_sensitive` dan Ollama gagal dihubungi, **When** `executeWithHybridRouter()` dipanggil, **Then** eksekusi melempar error fail-closed dan provider cloud tidak pernah dipanggil (0 pemanggilan).
4. **Given** domain kandidat phishing `g00gle-login.com` terhadap daftar domain resmi `["google.com"]`, **When** tool `analyzeOsintPhishing()` dijalankan dengan adapter DNS/RDAP terinjeksi, **Then** tool mengekstrak eTLD+1 via `tldts`, mendeteksi indikasi typosquatting, dan mengembalikan output yang lulus validasi `OsintPhishingResultSchema`.
5. **Given** workflow LangGraph `runSecurityTriageWorkflow()` dijalankan dengan input insiden berisiko tinggi, **When** semua node selesai, **Then** workflow menghasilkan penilaian risiko tervalidasi Zod, membuat permintaan approval `pending` bila diperlukan, dan mencatat audit trail melalui persistence port Supabase.
6. **Given** seluruh kode fondasi selesai dibangun, **When** perintah `tsc --noEmit`, `vitest run`, dan `next build` (atau lint/typecheck) dijalankan, **Then** seluruh test lulus tanpa error dan migrasi SQL valid secara sintaksis PostgreSQL.
