# GUARDIANS Super App — Architecture Blueprint & Workflow

Dokumen ini menjadi cetak biru (*blueprint*) arsitektur hybrid dan alur kerja (*workflow*) utama **GUARDIANS Super App** untuk instansi, mulai dari batas modul, perutean LLM privat/publik, antrean worker BullMQ, hingga skema database & RLS Supabase.

---

## 1. High-Level Hybrid System Blueprint

```mermaid
flowchart TD
    subgraph UI["Zone 1: Presentation & API Gateway (Next.js App Router)"]
        Analyst["SOC Analyst / Admin Browser"]
        Dashboard["Dashboard & Triage UI\n(@ai-sdk/react + Tailwind)"]
        API["Route Handlers & Server Actions\n(Zod Validation + supabase-server)"]
    end

    subgraph ORCH["Zone 2: AI Orchestration & Data Sovereignty"]
        LangGraph["LangGraph.js Orchestrator\n(src/lib/ai/agent-workflow.ts)"]
        Guard["Data Classification & RFC1918 Guard\n(src/lib/ai/hybrid-router.ts)"]
        Pino["Pino Structured Logger\n(Redacted JSON Logs)"]
    end

    subgraph LLM["Zone 3: Hybrid Model Router"]
        Ollama["LOCAL: Ollama Endpoint\n(On-Prem / Private Network)\nWajib untuk internal_sensitive\n& Fallback public_ioc"]
        Cloud["CLOUD: Gemini (default) / Groq\nHanya untuk public_ioc terverifikasi"]
    end

    subgraph MODULES["Zone 4: 4 Security Modules (Typed Ports & Tools)"]
        M1["1. Threat OSINT & Phishing\n(DNS, RDAP, tldts, IP/URL Rep)"]
        M2["2. Malware & File Scan\n(SHA-256, ClamAV/YARA Contract)"]
        M3["3. Web Security Scan\n(Headers, TLS, Authorized Scanner)"]
        M4["4. Network Anomaly\n(SIEM Connector: Wazuh/OpenSearch)"]
    end

    subgraph ASYNC["Zone 5: Isolated Async Workers (BullMQ + Redis)"]
        Redis[("Redis Queue Broker")]
        Workers["Isolated BullMQ Workers\n(osint | malware | web | network)"]
    end

    subgraph DATA["Zone 6: Supabase (PostgreSQL + Auth + RLS)"]
        Auth["Supabase Auth + user_profiles RBAC"]
        DB[("incidents | iocs | scan_jobs\napprovals | audit_logs")]
    end

    Analyst --> Dashboard --> API
    API -->|"User JWT (RLS)"| Auth
    API --> LangGraph
    LangGraph --> Guard
    LangGraph --> Pino

    Guard -->|"internal_sensitive\nOR RFC1918 / Internal Domain"| Ollama
    Guard -->|"public_ioc ONLY"| Cloud
    Cloud -.->|"Timeout / 429 / 5xx Fallback"| Ollama

    LangGraph -->|"Pure TS + Zod Tool"| M1
    LangGraph -->|"Enqueue Typed Job"| Redis
    M2 -.-> Redis
    M3 -.-> Redis
    M4 -.-> Redis
    Redis --> Workers

    LangGraph -->|"Service Role\n(audit_logs & scan_jobs)"| DB
    Workers -->|"Service Role\n(result & audit_logs)"| DB
    API -->|"User RLS\n(incidents, iocs, approvals)"| DB
```

---

## 2. Modular Folder Structure Blueprint

Pemisahan tegas antara **Next.js UI & Gateway**, **Domain Contracts 4 Modul Keamanan**, **AI Orchestrator & Hybrid Router**, **Supabase Data Layer**, **Zod-Validated Tools**, dan **BullMQ Workers**:

```text
Guardians/
├── .env.example                            # Template variabel lingkungan (aman, tanpa secret nyata)
├── .gitignore                              # Proteksi .env*, node_modules, .next, dll.
├── package.json                            # Dependencies & skrip (dev, build, lint, typecheck, test)
├── next.config.ts                          # Konfigurasi Next.js App Router
├── tsconfig.json                           # Strict TypeScript + path alias @/*
├── vitest.config.ts                        # Konfigurasi unit & integration test
├── docs/
│   ├── specs/                              # Capability specs & business invariants
│   ├── adr/                                # Architecture Decision Records
│   ├── architecture/                       # Blueprint sistem & diagram workflow
│   └── plans/                              # Rencana implementasi vertical-slice
├── supabase/
│   └── migrations/
│       └── 0001_init_cybersec.sql          # Skema tabel, enum, index, helper RBAC & kebijakan RLS
├── src/
│   ├── app/                                # [UI & API Gateway — Next.js App Router]
│   │   ├── layout.tsx                      # Root layout & metadata GUARDIANS
│   │   ├── globals.css                     # Tailwind CSS base layer
│   │   ├── page.tsx                        # Landing / SOC workspace starter shell
│   │   └── api/
│   │       ├── health/route.ts             # Healthcheck status gateway & konfigurasi router
│   │       └── triage/route.ts             # Streaming triage endpoint (Zod + LangGraph + AI SDK)
│   ├── features/                           # [Kerangka & Interface 4 Modul Keamanan]
│   │   ├── osint-phishing/
│   │   │   └── types.ts                    # Port & kontrak DNS/RDAP, typosquatting, reputasi
│   │   ├── malware-scan/
│   │   │   └── types.ts                    # Port & kontrak SHA-256, ClamAV/YARA isolated worker
│   │   ├── web-security/
│   │   │   └── types.ts                    # Port & kontrak HTTP security headers, TLS, scanner berizin
│   │   └── network-anomaly/
│   │       └── types.ts                    # Port & kontrak konektor alert/log SIEM (Wazuh/OpenSearch)
│   ├── lib/
│   │   ├── env.ts                          # Validasi fail-fast env vars (Zod, pisah public vs server)
│   │   ├── logger.ts                       # Structured logger Pino + auto-redaction secrets
│   │   ├── schemas/
│   │   │   └── security.ts                 # Canonical Zod schemas (IOC, Incident, Triage, Approval, Job)
│   │   ├── db/
│   │   │   ├── database.types.ts           # Definisi tipe TypeScript tabel & enum Supabase
│   │   │   ├── supabase-server.ts          # Helper Supabase untuk Server Components & Route Handlers (RLS)
│   │   │   └── supabase-admin.ts           # Helper Supabase Service Role (Server/Worker ONLY)
│   │   ├── ai/
│   │   │   ├── hybrid-router.ts            # Hybrid Model Router + RFC1918 & Internal Domain Guard
│   │   │   └── agent-workflow.ts           # LangGraph.js Triage StateGraph + HITL + Supabase Audit
│   │   └── tools/
│   │       └── osint-phishing.ts           # Tool OSINT/Phishing tervalidasi Zod (tldts, DNS, RDAP, SSRF Guard)
│   └── workers/                            # [Background Job Queues & Isolated Worker Layer]
│       ├── redis.ts                        # Koneksi IORedis terkonfigurasi untuk BullMQ
│       ├── queues.ts                       # Definisi 4 antrean BullMQ + typed enqueue helpers
│       └── index.ts                        # Registry & bootstrap skeleton worker terisolasi
└── tests/                                  # [Automated Verification — Vitest]
    ├── env-logger.test.ts                  # Tes validasi env & redaksi logger
    ├── security-schemas.test.ts            # Tes validasi Zod IOC, triage, dan 4 modul
    ├── hybrid-router.test.ts               # Tes isolasi RFC1918, internal_sensitive, fallback & fail-closed
    ├── osint-phishing.test.ts              # Tes tldts typosquatting, DNS/RDAP mock, & SSRF guard
    ├── queues.test.ts                      # Tes definisi antrean & payload job BullMQ
    └── agent-workflow.test.ts              # Tes state graph LangGraph, HITL approval & audit persistence
```

---

## 3. Hybrid Model Router & Data Classification Workflow

Alur pengambilan keputusan *zero-leakage* di `src/lib/ai/hybrid-router.ts`:

```mermaid
flowchart TD
    Start["Input Prompt + IOC + Declared Classification"] --> Scan["Inspect Text & IOCs\n- RFC1918 (10/8, 172.16/12, 192.168/16)\n- CGNAT (100.64/10), Loopback, Link-Local\n- IPv6 ULA (fc00::/7), ::1, fe80::/10\n- Internal Domains (.internal, .local, .corp, env)"]
    Scan --> Check{"declared == internal_sensitive\nOR\nPrivate/Internal Indicator Found?"}

    Check -->|"YA (SENSITIVE)"| LockLocal["LOCK: effectiveClassification = internal_sensitive\nRoute = LOCAL OLLAMA ONLY"]
    LockLocal --> CallOllama1["Invoke Ollama Local Model"]
    CallOllama1 --> OllamaOK1{"Berhasil?"}
    OllamaOK1 -->|"Ya"| ReturnLocal["Return Result + Audit Metadata\n(provider: ollama, escalated: bool)"]
    OllamaOK1 -->|"Gagal"| FailClosed["HARD FAIL (Fail-Closed)\nThrow HybridRouterError\nDILARANG fallback ke Cloud!"]

    Check -->|"TIDAK (PUBLIC IOC)"| RouteCloud["effectiveClassification = public_ioc\nRoute = CLOUD (Gemini / Groq)"]
    RouteCloud --> CallCloud["Invoke Configured Cloud Provider"]
    CallCloud --> CloudOK{"Berhasil?"}
    CloudOK -->|"Ya"| ReturnCloud["Return Result + Audit Metadata\n(provider: gemini/groq, fallbackUsed: false)"]
    CloudOK -->|"Gagal / Timeout / Key Kosong"| FallbackOllama["Automatic Fallback -> LOCAL OLLAMA\nLog Pino Warning"]
    FallbackOllama --> OllamaOK2{"Berhasil?"}
    OllamaOK2 -->|"Ya"| ReturnFallback["Return Result + Audit Metadata\n(provider: ollama, fallbackUsed: true)"]
    OllamaOK2 -->|"Gagal"| FailAll["Throw HybridRouterError\n(Cloud & Local Unavailable)"]
```

---

## 4. LangGraph.js AI Agent Triage & HITL Approval Workflow

Alur node deterministik di `src/lib/ai/agent-workflow.ts`:

```mermaid
flowchart LR
    N1["1. validateInput\n(Zod Security Schema)"]
    N2["2. classifyAndGuard\n(RFC1918 & Sensitivity Check)"]
    N3["3. enrichContext\n(OSINT Tool / Queue Heavy Scan)"]
    N4["4. synthesizeTriage\n(Hybrid Model Router:\nOllama vs Gemini/Groq)"]
    N5{"5. evaluateHitlGate\nHigh-Risk Action / Active Scan?"}
    N6["6a. createApprovalRequest\n(Insert approvals: status='pending'\nUpdate incident -> awaiting_approval)"]
    N7["6b. finalizeTriage\n(Update incident & IOC verdict)"]
    N8["7. persistAuditTrail\n(Service Role -> audit_logs\n+ Pino structured log)"]

    N1 --> N2 --> N3 --> N4 --> N5
    N5 -->|"Ya (Butuh Izin Analis)"| N6 --> N8
    N5 -->|"Tidak (Read-Only / Low Risk)"| N7 --> N8
```

### Interaksi End-to-End (Sequence Diagram)

```mermaid
sequenceDiagram
    actor Analyst as SOC Analyst
    participant UI as Next.js UI (@ai-sdk/react)
    participant API as /api/triage (Next.js)
    participant Graph as LangGraph.js Workflow
    participant Router as Hybrid Router
    participant Queue as BullMQ + Redis
    participant DB as Supabase (PostgreSQL + RLS)

    Analyst->>UI: Kirim IOC / Laporan Insiden
    UI->>API: POST /api/triage (Cookie JWT)
    API->>DB: Verifikasi Sesi & Role (supabase-server)
    API->>Graph: Jalankan runSecurityTriageWorkflow(input)
    Graph->>Router: Klasifikasi & Inspeksi RFC1918/Internal Domain
    alt Modul OSINT / Phishing
        Graph->>Graph: Jalankan osintPhishingTool (DNS/RDAP/tldts + SSRF Guard)
    else Scan Berat (Malware / Web / SIEM)
        Graph->>Queue: Enqueue typed job (scan_jobs: queued)
        Graph->>DB: Catat scan_jobs (supabase-admin)
    end
    Graph->>Router: Sintesis Triage & Rekomendasi Aksi
    Router-->>Graph: Hasil Analisis + Metadata Provider/Model
    opt Aksi Berisiko Tinggi (HITL)
        Graph->>DB: Buat record approvals (status = pending)
    end
    Graph->>DB: Tulis audit_logs (supabase-admin)
    Graph-->>API: Stream Progres & Hasil Triage Tervalidasi
    API-->>UI: Tampilkan Verdict, IOC, Job Status & Tombol Approval
```

---

## 5. Kontrak 4 Modul Keamanan

| # | Modul | Interface / Lokasi | Mode Eksekusi | Kebutuhan HITL (`approvals`) | Output Tervalidasi |
|---|---|---|---|---|---|
| **1** | **Threat OSINT & Phishing** | `src/features/osint-phishing/types.ts` & `src/lib/tools/osint-phishing.ts` | Sinkron cepat (DNS, RDAP, `tldts` typosquatting) + opsi queue `guardians-osint` untuk bulk enrichment | Tidak (read-only OSINT); Ya jika memicu takedown/blocklist | Skor phishing, kemiripan typosquatting, record DNS, ringkasan RDAP |
| **2** | **Malware & File Scan** | `src/features/malware-scan/types.ts` + queue `guardians-malware` | Asinkron wajib ke worker terisolasi (SHA-256 lookup, ClamAV/YARA container) | Ya untuk karantina / penghapusan artefak atau detonasi sandbox eksternal | Hash SHA-256, nama signature ClamAV/YARA, status karantina, verdict |
| **3** | **Web Security Scan** | `src/features/web-security/types.ts` + queue `guardians-web-scan` | Pasif (HTTP security headers, TLS check) atau Asinkron untuk scanner aktif berizin | **Wajib `approved`** sebelum menjalankan active vulnerability scan | Skor header keamanan (CSP, HSTS, dll.), detail sertifikat TLS, temuan berizin |
| **4** | **Network Anomaly (SIEM)** | `src/features/network-anomaly/types.ts` + queue `guardians-network` | Konektor pull/webhook SIEM internal (Wazuh / OpenSearch) — selalu berklasifikasi `internal_sensitive` | Ya untuk isolasi host atau pemblokiran IP otomatis | Daftar alert terkorelasi, source/dest IP privat, teknik MITRE ATT&CK |

---

## 6. Database ERD & Matriks Keamanan RLS (`0001_init_cybersec.sql`)

```mermaid
erDiagram
    user_profiles ||--o{ incidents : "creates / assigned"
    incidents ||--o{ iocs : "contains"
    incidents ||--o{ scan_jobs : "triggers"
    iocs ||--o{ scan_jobs : "scanned_by"
    incidents ||--o{ approvals : "requires"
    scan_jobs ||--o{ approvals : "gates"
    incidents ||--o{ audit_logs : "audited_in"

    user_profiles {
        uuid id PK
        text email
        text role "soc_analyst | admin"
        boolean is_active
    }
    incidents {
        uuid id PK
        text code UK
        text title
        text severity "low|medium|high|critical"
        text status
        text data_classification "internal_sensitive|public_ioc"
        text source_module
    }
    iocs {
        uuid id PK
        uuid incident_id FK
        text ioc_type
        text normalized_value
        text classification
        int risk_score
        text verdict
    }
    scan_jobs {
        uuid id PK
        uuid incident_id FK
        uuid ioc_id FK
        text queue_name
        text bullmq_job_id
        text module
        text status "queued|active|completed|failed|cancelled"
    }
    approvals {
        uuid id PK
        uuid incident_id FK
        uuid scan_job_id FK
        text action_type
        text status "pending|approved|rejected|expired"
        uuid requested_by FK
        uuid decided_by FK
    }
    audit_logs {
        uuid id PK
        uuid incident_id FK
        uuid actor_id
        text actor_type "user|agent|worker|system"
        text action
        text data_classification
        text model_provider
    }
```

### Matriks Kebijakan Row-Level Security (RLS)

| Tabel | `soc_analyst` | `admin` | `service_role` (Server / Worker) |
|---|---|---|---|
| `user_profiles` | `SELECT` profil sendiri | `SELECT`, `UPDATE` semua profil | Penuh (bypass RLS) |
| `incidents` | `SELECT`, `INSERT`, `UPDATE` | `SELECT`, `INSERT`, `UPDATE`, `DELETE` | Penuh |
| `iocs` | `SELECT`, `INSERT`, `UPDATE` | `SELECT`, `INSERT`, `UPDATE`, `DELETE` | Penuh |
| `scan_jobs` | `SELECT` semua, `INSERT` (hanya status awal `queued` & `requested_by = auth.uid()`) — **NO UPDATE / DELETE** | `SELECT`, `INSERT` (`queued`) — **NO UPDATE / DELETE** | **Satu-satunya yang boleh `UPDATE` status/result/error** |
| `approvals` | `SELECT`, `INSERT` (`pending`), `UPDATE` (hanya keputusan `pending -> approved/rejected` dengan `decided_by = auth.uid()`) | Sama + dapat meng-expire / mengelola approval | Penuh |
| `audit_logs` | `SELECT` (read-only) — **NO INSERT/UPDATE/DELETE** | `SELECT` (read-only) — **NO INSERT/UPDATE/DELETE** | **Satu-satunya yang boleh `INSERT` (append-only)** |
