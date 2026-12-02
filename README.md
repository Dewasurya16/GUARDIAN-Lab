# GUARDIANS Super App

**Institutional Hybrid SOC & Sovereign AI Operations Platform** built with Next.js 15 (App Router), TypeScript, Tailwind CSS 4, Three.js, LangGraph.js, Supabase (PostgreSQL + Auth + RLS), and BullMQ.

## Core Capabilities

1. **Threat OSINT & Phishing (`/dashboard/modules/osint-phishing`)**
   - DNS A/AAAA/MX/TXT, RDAP, SPF/DKIM/DMARC, typosquatting, SSRF guard, plus **URLhaus (abuse.ch)** & **VirusTotal v3** enrichment and AI SOC summary.
2. **Malware & File Scan (`/dashboard/modules/malware-scan`)**
   - In-browser Drag & Drop **SHA-256** hashing (zero executable bytes uploaded to web server), static filename heuristics, **MalwareBazaar (abuse.ch)**, and **VirusTotal v3 (70+ AV engines)**.
3. **Web Security Scan (`/dashboard/modules/web-security`)**
   - SSRF-guarded real HTTP Security Headers grading (`A–F`), `node:tls` SSL/TLS certificate inspection, and **urlscan.io** intelligence.
4. **OS Hardening Audit (`/dashboard/modules/os-hardening`)**
   - Deterministic **CIS Benchmark** rule engine (Linux & Windows Server, zero shell execution) + real-time **OSV.dev CVE** lookup and HITL-gated remediation guidance.
5. **Incident Management, HITL Approvals & Immutable Audit Logs**
   - Incident detail view (`/dashboard/incidents/[id]`) with live **LangGraph.js AI Triage**, JSON/PDF report export, atomic `409 Conflict`-protected HITL approvals, and redacted Pino + Supabase audit logging.

## Quick Start (Local Development)

```bash
# 1. Install dependencies
pnpm install

# 2. Copy environment template and fill credentials
cp .env.example .env.local

# 3. Apply SQL migrations in Supabase SQL Editor (in order):
#    - supabase/migrations/0001_init_cybersec.sql
#    - supabase/migrations/0002_add_os_hardening_module.sql

# 4. Run development server
pnpm run dev
```

## Verification Commands

```bash
pnpm run lint
pnpm run typecheck
pnpm run test
pnpm run build
```

## Docker Deployment (Hardened Multi-Stage)

```bash
docker compose up --build -d
```

- Runs as non-root user (`nextjs`), exposes port `3000`, and defines `/api/health` healthcheck.
- Never commit `.env.local` or real API keys. Rotate development credentials before production go-live.
