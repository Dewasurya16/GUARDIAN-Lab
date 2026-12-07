# GUARDIANS Super App

**Institutional Hybrid SOC & Sovereign AI Operations Platform** built with Next.js 15 (App Router), TypeScript, Tailwind CSS 4, Three.js, LangGraph.js, Supabase (PostgreSQL + Auth + RLS), and BullMQ.

## Core Capabilities

1. **Threat OSINT & Phishing (`/dashboard/modules/osint-phishing`)**
   - DNS A/AAAA/MX/TXT, RDAP, SPF/DKIM/DMARC, typosquatting, SSRF guard, plus **URLhaus (abuse.ch)** & **VirusTotal v3** enrichment and AI SOC summary.
2. **Malware & File Scan (`/dashboard/modules/malware-scan`)**
   - Drag & Drop upload (max 25 MB) or a pasted **SHA-256**: files are uploaded to the server, analysed statically in memory (magic bytes, entropy, PE headers, ZIP/document metadata, strings) and never executed; the file itself is not stored (the scan report is kept in history). Hash reputation from **MalwareBazaar (abuse.ch)**, **ThreatFox** and **VirusTotal v3 (70+ AV engines)**; only the SHA-256 leaves the server, and the analyst can switch that off. There is no sandbox: dynamic analysis is not performed.
3. **Web Security Scan (`/dashboard/modules/web-security`)**
   - SSRF-guarded real HTTP Security Headers grading (`A–F`), `node:tls` SSL/TLS certificate inspection, and **urlscan.io** intelligence.
4. **OS Hardening Audit (`/dashboard/modules/os-hardening`)**
   - Deterministic **CIS Benchmark** rule engine (Linux & Windows Server, zero shell execution) + real-time **OSV.dev CVE** lookup and HITL-gated remediation guidance.
5. **QR Phishing Scanner (`/dashboard/qr-phising`)**
   - Reads QR codes from a camera, image or pasted screenshot inside the browser; links are checked server side (redirect chain, domain age, **VirusTotal**, **URLhaus**, and **Google Safe Browsing** when `GOOGLE_SAFE_BROWSING_API_KEY` is set), QRIS codes are decoded with checksum verification.
   - Link anatomy view that highlights the registered domain, expected-merchant matching for QRIS, redirect timeline, filterable history and a downloadable PDF report.
   - Detects imitations of domains you register as official, reads SMS, email, phone, contact, location and app-link codes, and finds QR codes inside PDF files (first 10 pages, in the browser).
6. **Incident Management, HITL Approvals & Immutable Audit Logs**
   - Incident detail view (`/dashboard/incidents/[id]`) with live **LangGraph.js AI Triage**, JSON/PDF report export, atomic `409 Conflict`-protected HITL approvals, and redacted Pino + Supabase audit logging.
6. **Voice assistant Nara (the character at the bottom right, signed-in analysts)**
   - One Aivene model per role:

     | Role | Model |
     |---|---|
     | Listens | `gemini-3.5-transcribe` |
     | Operates the web (tool calls) | `qwen3.7-flash`, without its thinking step |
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
     - The agent answers without its thinking step: about 1 s instead of 3–18 s. If the user asked for an action and the agent only talked about it, it is asked once more and must call a tool (about 1 s more).
     - The greeting needs no model, and uses the user's name when long-term memory has one.
     - Fixed phrases (the greeting, "Halaman … terbuka.", "Katakan ya untuk menjalankan, atau batal.", …) are made once and shared by all analysts. They are kept in `.data/assistant/voice/`, so after the first time they play almost at once, even after a restart.
     - Pages open at once. The reply stays on screen, and the new page announces itself.
     - Speech plays sentence by sentence. The first sentence is requested alone, and a long first sentence is cut at a comma so the first sound comes sooner. Repeated sentences are cached.
     - A transcription that has not answered after 3 s is sent again, and the first answer wins.
     - A turn ends after 1.2 s of quiet (see "How Nara hears whole sentences" below).
   - Measured on 2026-12-05 (voice test in Edge, five commands), from the end of speech to Nara's voice. A turn then ended after 0.8 s of quiet; it now ends after 1.2 s, so each turn takes about 0.4 s longer than in the "After" column.

     | Turn | Before | After |
     |---|---|---|
     | Click to greeting | 4–8 s | ~2 s |
     | "buka halaman log audit" | 9 s | 3 s |
     | "pindah ke web security" | 15 s | 4 s |
     | "periksa example.com lalu jalankan" | 28 s | 7 s |
     | "nggak, batal dulu" | 5 s | 2 s |
     | "makasih ya, sekian dulu" | 8 s | 7 s |

     Per step: transcription 0.6–2 s, agent about 1 s, decision about 0.6 s, a new spoken sentence 1.5–3.5 s, a fixed phrase after its first time 60–380 ms.
   - Nara listens with `gemini-3.5-transcribe`. On five Indonesian test commands it heard all five correctly; `nemotron-3.5-transcribe`, the first choice, heard none.
   - How Nara hears whole sentences:
     - A turn ends after 1.2 s of quiet. At 0.8 s, a short pause in the middle of a sentence cut it in two. Once speech has started, a softer sound (60% of the level that starts speech) still counts as speech, so a quiet word ending does not end the turn.
     - A sentence that ends on a word that needs more is kept, for example "periksa domain", "pindah ke", "buka halaman", "dan", "titik". The panel shows "Silakan lanjutkan…" and Nara listens 5 s more, then joins the pieces (at most 3 pieces and 800 characters). If nothing more is said, she acts on what she has. While a confirmation or a choice is pending she never waits.
     - Known mishearings are corrected before a command is read:

       | Heard | Read as |
       |---|---|
       | fishing, pishing, fising | phishing |
       | malwer, malwar | malware |
       | data bris, data bridge | data breach |
       | jalan, kan | jalankan |
       | check | cek |
       | Canter | kantor |
       | reputation | reputasi |
       | contoh .co.id | contoh.co.id |

       A word next to "titik", "et", "garis" and similar words, or after "username" or "akun", is part of a value and is left alone. Dictation into a field always types the words as heard, so "fishing titik com" stays `fishing.com`.
     - A vocabulary hint sent with the audio was measured and not adopted: on 9 test clips the transcription was the same with and without it.
   - How Nara asks:
     - Say "menu" (or "layanan apa saja", "kamu bisa apa") to hear every service, numbered: "Ini layanan yang bisa saya bantu. Satu, pemeriksaan domain dan IP. Dua, pencarian akun dan email. … Sebutkan nomornya."
     - A vague request gets 2–4 numbered choices from the agent's `ask_choice` tool. Example: "saya mau cek keamanan" → "Mau yang mana? Satu, pemeriksaan domain dan IP. Dua, pemeriksaan phishing. …".
     - Answer with the number ("dua", "2", "yang kedua"), the name, or "batal", or click the option in the panel. The answer is read in the browser without a model call. The chosen page opens with its field ready for dictation: "Halaman pemeriksaan keamanan situs terbuka. Sebutkan URL situs."
     - Nara says the services by Indonesian names: pemeriksaan phishing, pencarian kebocoran data, audit keamanan server, and so on. If the agent answers in English, that answer is not spoken. Nara asks again instead and points to the menu.
   - Agent check on 2026-12-05 (10 typed requests):
     - 3 of 5 vague requests got choices. The other two acted sensibly: one listed the open incidents, the other asked for the missing link.
     - None of the 5 clear requests got choices.
     - All 10 replies were in Indonesian.
   - Nara appears as a chibi character, and the character is the button: tap her to start or stop a session. She is a teenage cybersecurity expert in a Kejaksaan-style PDH uniform (dark brown, gold shoulder boards, black cap) with a headset.
     - Her pose follows the voice session:

       | Pose | When |
       |---|---|
       | Hand at the ear | Listening |
       | Typing on a tablet | Dictating |
       | Thinking | Processing |
       | Talking | Speaking |
       | Question mark | Waiting for "ya" or "batal" |

     - After a command she makes a gesture for about 3.5 s:

       | Gesture | After |
       |---|---|
       | Pointing | A page opens or a button is pressed |
       | Typing | A field is filled |
       | Magnifier and shield | A scan is queued |
       | Smiling | A memory is saved or an action succeeds |
       | Apologising | An error or a refusal |

       She waves hello when a session starts and waves goodbye when it ends.
     - She moves with sound: while listening, with the analyst's microphone level; while talking, with the volume of her own voice.
     - The badge is a generic gold shield with scales of justice. It does not copy the official Kejaksaan emblem.
     - She is drawn as inline SVG and animated with CSS. The looping animations stop under `prefers-reduced-motion`.
     - The code is in `src/components/assistant/nara/`.
   - Recorded audio, speech and page content go to Aivene.

7. **Data Breach (`/dashboard/modules/data-breach`)**
   - Lunar returns aggregate exposure counts for valid organisation domains without an API key or an entry in `BREACH_DOMAINS`.
   - For OsintCat, a SOC Analyst can search only domains in `BREACH_DOMAINS` and their subdomains. An Admin SOC can also search unlisted organisation domains. The audit records refused and unlisted searches. Neither mode accepts a bare public suffix such as `go.id`.
   - Two OsintCat sources per search (`OSINTCAT_API_KEY`, scope `osint:read`):
     - breach databases: e-mail, username, password or hash, name, phone and the breach name;
     - infostealer logs and combo lists: login URL, username, password and the date it was stolen.
   - Findings are grouped per account and graded:

     | Severity | When |
     |---|---|
     | Kritis | A password stolen by infostealer malware from a device |
     | Tinggi | A plaintext password in a breach database |
     | Sedang | A password hash only |
     | Rendah | Personal data only |

     Each account gets recommended actions (reset, end sessions, clean the device, MFA). The report adds the UU PDP notice (3×24 hours) when the leak came from the institution's own system.
   - Passwords are masked on the server (`a••••••3`, length, how many accounts share it). Address, date of birth, national ID and IP are shown by type only. Nothing is stored on the server; searches and report exports go to the audit log, without accounts or passwords.
   - The conclusion never says "no leak" when a source failed, was refused or ran out of quota.
   - **Buat laporan PDF** opens an A4 report (`/report/data-breach`): summary, action checklist with PIC and deadline columns, findings, sources and limits, sign-off. Save it with the browser's print dialog.
   - **Coba data contoh** runs the same pipeline on fictitious data (`instansi.example`) without using OsintCat lookups.
   - Limits: 3 real searches per analyst per 10 minutes, 5,000 records per source, 1,000 printed rows.
   - Nara can open the page and fill the domain, and runs the search after "ya". The results area is marked `data-assistant-private`, so leaked data never reaches her page snapshot or Aivene.

## Personal data safeguards (identity OSINT)

Identity OSINT handles personal data of the people searched (UU 27/2022 PDP). Details: [docs/specs/identity-osint.md](docs/specs/identity-osint.md).

- **Case reference and purpose are required** for every search (web form, Telegram `Kasus:`/`Tujuan:` lines, MCP `case_ref`/`purpose`). Both are written to the audit log and the history, and printed on the report.
- **Retention:** history not attached to a case is deleted after `IDENTITY_HISTORY_RETENTION_DAYS` days (default 90), at server start and every 6 hours. Case evidence is kept.
- **AI stays local by default:** the identity AI explanation uses local Ollama. Groq (abroad) is used only with `IDENTITY_AI_CLOUD_TRANSFER_APPROVED=true`, after the institution has a basis for cross-border transfer. `internal_sensitive` data never goes to a cloud model, also in `AI_ROUTING_MODE=cloud_only`.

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
docker compose --env-file .env.local up --build -d
```

- Runs as non-root user (`nextjs`), exposes port `3000`, and defines `/api/health` healthcheck.
- Supply `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` before building. Server credentials are injected at runtime, not included in the image.
- Never commit `.env.local` or real API keys. Rotate development credentials before production go-live.

### Telegram di `guardians.my.id`

Siapkan `.env.local` **di server** atau atur environment runtime di panel hosting:

```dotenv
TELEGRAM_APP_URL=https://guardians.my.id
TELEGRAM_LOGIN_URL=https://guardians.my.id/
TELEGRAM_BOT_TOKEN=
TELEGRAM_WEBHOOK_SECRET=
AI_AIVENE=
```

Isi token dan secret dari bot produksi; `AI_AIVENE` diperlukan jika ingin balasan AI.
Untuk login dan penautan akun, gunakan konfigurasi Supabase produksi, termasuk
`SUPABASE_SERVICE_ROLE_KEY`, dan akun GUARDIAN yang aktif.

Setelah HTTPS mengarah ke aplikasi, daftarkan webhook dari container yang menjalankan app:

```bash
docker compose --env-file .env.local exec -T web node scripts/telegram-bot.mjs webhook
```

Perintah memeriksa secret di endpoint publik sebelum memindahkan webhook, lalu
mengonfirmasi URL ke Telegram tanpa menghapus antrean. Jangan jalankan poller bersamaan.
Tanpa Docker, jalankan `node scripts/telegram-bot.mjs webhook` dengan environment server yang sama
dan simpan `.data/telegram` di disk persisten. Hosting statis saja tidak bisa menerima webhook.
Lihat [panduan Telegram](docs/specs/telegram.md) untuk simulasi dan pemeriksaan `401`.
