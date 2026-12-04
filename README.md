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
6. **Voice assistant Nara (button at the bottom right, signed-in analysts)**
   - One Aivene model per role:

     | Role | Model |
     |---|---|
     | Listens | `gemini-3.5-transcribe` |
     | Operates the web (tool calls) | `qwen3.7-flash` |
     | Speaks | `gemini-3.8-flash-lite-tts`, voice `kore` |
     | Decides unclear confirmations and goodbyes | `d1.3-ultra` |

   - Change the models with the `ASSISTANT_*_MODEL` variables in `.env.local`. Set `ASSISTANT_VOICE_ENGINE=browser` to use the browser's own speech engines instead.
   - If an Aivene call fails, Nara falls back to the browser's speech recognition and voice.
   - Nara works in Indonesian end to end:
     - transcription is sent with `language=id`;
     - speech is requested with `language: "id"`;
     - the agent is told to always answer in Indonesian;
     - "nggak", "gak" and "enggak" count as a refusal.
   - How Nara saves time:
     - A plain "buka <halaman>" or "buka tab <nama>" is answered without the agent model, in under 0.3 s.
     - Pages open at once. The reply stays on screen, and the new page announces itself.
     - Speech plays sentence by sentence. The first sentence is requested alone, and repeated sentences are cached.
     - A turn ends after 0.8 s of quiet.
   - Measured on 2026-12-05:

     | Step | Time |
     |---|---|
     | Instant "buka …" command, end of transcription to page change | ~1 s |
     | Transcription | 1–4 s (sometimes up to 14 s) |
     | Agent, for anything else | 2–14 s |
     | First spoken sentence | 2.5–8 s |
     | Decision | ~1–2 s |
   - Nara listens with `gemini-3.5-transcribe`. On five Indonesian test commands it heard all five correctly; `nemotron-3.5-transcribe`, the first choice, heard none.
   - Recorded audio, speech and page content go to Aivene.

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

## Run on the local network

Open the dev server from another device on the same Wi-Fi/LAN (phone, a teammate's laptop):

```bash
pnpm run dev:lan   # PORT=3001 pnpm run dev:lan for another port
```

It listens on every network interface and prints the address to open, e.g. `http://192.168.1.20:3000`. A plain `next dev --hostname 127.0.0.1` is reachable from the same PC only.

- **Windows Firewall** blocks incoming connections by default and Wi-Fi is usually classed as *Public*, so allow the port once from an Administrator PowerShell (change `3000` if you set `PORT`). The rule only admits devices on your own subnet:

  ```powershell
  New-NetFirewallRule -DisplayName "GUARDIAN dev (LAN)" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 3000 -RemoteAddress LocalSubnet -Profile Any
  # remove it later: Remove-NetFirewallRule -DisplayName "GUARDIAN dev (LAN)"
  ```
- Opening it by hostname (e.g. `my-pc.local`) instead of the IP: add the hostname to `DEV_ALLOWED_ORIGINS` in `.env.local` (comma-separated), otherwise Next.js blocks its dev requests (hot reload) from that host.
- The voice assistant needs HTTPS or `localhost` (a browser rule), so the microphone does not work over `http://<ip>`; the rest of the app does.
- Campus, guest and hotel Wi-Fi often isolate devices from each other. If nothing connects, try another network or a phone hotspot.
- Use it only on networks you trust: this is the development server, not a hardened deployment.
- `docker compose up` already publishes port `3000` on all interfaces.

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
