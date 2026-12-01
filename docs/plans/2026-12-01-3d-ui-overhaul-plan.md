# Rencana Rombak UI Taktis 3D (Three.js) — Per Halaman & Per Fitur

**Goal**: Merombak antarmuka GUARDIANS Super App menjadi pengalaman **Tactical 3D Command Center** berbasis `Three.js` secara bertahap **per halaman dan per fitur** agar setiap layar dapat ditinjau visualnya dengan rapi dan bebas konflik untuk tim GitHub.  
**Tech Stack**: Next.js 15, React 19, Three.js (`three`, `@types/three`), Tailwind CSS v4, TypeScript strict, Vitest.  
**Design**: `DESIGN.md` (v2.0 Tactical 3D Edition)

---

### Tahap UI-1: Engine Three.js + Halaman Beranda (`/`) & Portal Login (`/login`)
- **Files**:
  - Create: `src/components/three/cyber-shield-canvas.tsx`
  - Modify: `src/app/globals.css`
  - Modify: `src/app/page.tsx`
  - Modify: `src/app/login/page.tsx`
  - Modify: `src/app/login/login-form.tsx`
  - Test: `tests/three-scene-config.test.ts`
- **Cakupan**:
  - Kanvas WebGL interaktif **3D Sovereign Cyber Core & Orbital Perimeter** (paralaks kursor, auto-pause tab tersembunyi, tombol `Jeda 3D / Aktifkan 3D`, fallback non-WebGL).
  - Rombak penuh Landing Page `/` menjadi showcase eksekutif SOC 3D dengan telemetri arsitektur jujur dan kartu 4 modul taktis.
  - Rombak penuh `/login` menjadi portal komando layar belah (*split-screen 3D vault + high-contrast auth card*).

---

### Tahap UI-2: Shell Navigasi Komando & Halaman Ringkasan SOC (`/dashboard`)
- **Files**:
  - Modify: `src/components/layout/soc-shell.tsx`
  - Create: `src/components/three/hybrid-router-orb.tsx`
  - Modify: `src/app/dashboard/page.tsx`
- **Cakupan**:
  - Shell komando gelap-taktis terpadu (topbar status sistem live, indikator rute Ollama/Cloud, laci mobile responsif).
  - Widget **3D Hybrid Router Core** di `/dashboard` yang memvisualisasikan proporsi insiden `internal_sensitive` vs `public_ioc` dan antrean HITL secara real-time.

---

### Tahap UI-3: Halaman Operasional Inti (Insiden, Detail Insiden `/dashboard/incidents/[id]`, HITL Approvals, Audit Logs)
- **Files**:
  - Modify: `src/app/dashboard/incidents/incidents-client.tsx`
  - Create: `src/app/dashboard/incidents/[id]/page.tsx` & `incident-detail-client.tsx`
  - Create: `src/app/api/incidents/[id]/route.ts` & `src/app/api/incidents/[id]/iocs/route.ts`
  - Modify: `src/app/dashboard/approvals/approvals-client.tsx`
  - Modify: `src/app/dashboard/audit-logs/audit-logs-client.tsx`
- **Cakupan**:
  - Desain taktis seragam + halaman investigasi **Detail Insiden** lengkap dengan stepper siklus status, tabel IOC, dan visualisasi 7-Node LangGraph.

---

### Tahap UI-4: Layar Lengkap 4 Modul Keamanan (Terisolasi per Folder Fitur untuk Tim)
- **Files**:
  - Create: `src/features/osint-phishing/components/osint-workspace.tsx` (Radar Domain/DNS/Email Auth)
  - Create: `src/features/malware-scan/components/malware-workspace.tsx` (3D Quarantine Chamber + Web Crypto SHA-256 Dropzone)
  - Create: `src/features/web-security/components/web-security-workspace.tsx` (6 Security Headers Matrix + TLS Inspector + Active Gate)
  - Create: `src/features/network-anomaly/components/network-anomaly-workspace.tsx` (**Three.js 3D Network Topology SIEM Node Graph** + MITRE ATT&CK Table)
