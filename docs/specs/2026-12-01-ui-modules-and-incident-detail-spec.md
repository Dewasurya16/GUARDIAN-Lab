# GUARDIANS Super App - Capability Spec: Desain UI Lengkap 4 Modul & Detail Insiden

**Tanggal**: 2026-12-01  
**Status**: Menunggu Persetujuan Gate 1  
**Referensi Desain**: `DESIGN.md`  

---

## 1. Outcome & Actors

- **Target User**:
  1. **Analis & Admin SOC**: Menggunakan antarmuka lengkap untuk menginvestigasi detail insiden dan mengoperasikan keempat modul keamanan.
  2. **Anggota Tim Pengembang (GitHub Branches)**: Mendapatkan komponen UI setiap modul yang sudah matang, terisolasi di folder `src/features/<modul>/components/`, lengkap dengan state **Loading / Empty / Error** dan kontrak data TypeScript sehingga mereka tinggal menyambungkan adapter worker/backend tanpa merombak desain atau mengalami konflik merge antar branch.

---

## 2. Ruang Lingkup Layar yang Dibangun

### A. Halaman Detail Insiden (`/dashboard/incidents/[id]`)
Dapat diakses langsung dengan mengklik kode/judul insiden dari `/dashboard` maupun `/dashboard/incidents`:
1. **Header & Stepper Siklus Status**: Menampilkan kode insiden (`INC-...`), judul, keparahan, klasifikasi data, serta kontrol pembaruan status insiden (`open -> triaging -> investigating -> awaiting_approval -> contained -> resolved | false_positive`) yang tercatat ke `audit_logs`.
2. **Panel IOC Terkait (Indicators of Compromise)**: Tabel IOC milik insiden (`ip`, `domain`, `url`, `sha256`, `email`, skor risiko `tabular-nums`, verdict) + form **Tambah IOC ke Insiden** tervalidasi Zod.
3. **Visualisasi Alur AI Triage (LangGraph 7-Node Stepper)**: Menampilkan urutan tahapan orkestrasi hybrid (`validate_input` hingga `persist_audit_trail`) beserta indikator rute model (`Ollama Lokal` vs `Cloud + Fallback`).
4. **Panel Persetujuan HITL & Riwayat Audit Insiden**: Menampilkan daftar `approvals` dan `audit_logs` yang berelasi khusus dengan `incidentId` tersebut.

### B. Layar UI Lengkap 4 Modul (Terpisah per Folder Fitur untuk Tim)
1. **Modul 1 - Threat OSINT & Email Phishing** (`src/features/osint-phishing/components/osint-workspace.tsx`):
   - Sub-tab **Pemindai Domain / URL / IP** dan **Penganalisis Header Email Phishing**.
   - Kartu Skor Risiko (`0-100`), kartu identitas `eTLD+1` & RDAP, tabel DNS (`A`, `AAAA`, `MX`, `TXT`), matriks autentikasi email (`SPF`, `DKIM`, `DMARC`, `Reply-To`), serta status `SSRF & RFC1918 Guard` live.
2. **Modul 2 - Malware & File Scan** (`src/features/malware-scan/components/malware-workspace.tsx`):
   - **Kalkulator Hash SHA-256 Lokal di Browser (Web Crypto API)**: Analis dapat memilih berkas di komputer untuk menghitung hash `SHA-256` 64-hex, ukuran berkas, dan tipe MIME secara instan tanpa mengunggah/mengeksekusi berkas mentah ke web server.
   - Panel konfigurasi worker terisolasi (`ClamAV`, `YARA`, `Quarantine Key`) untuk mengirim job ke `guardians-malware`, dilengkapi tampilan kartu struktur hasil signature (`MalwareScanResult`) berlabel eksplisit `[PRATINJAU KONTRAK UI WORKER]` sebagai acuan integrasi tim backend.
3. **Modul 3 - Web Security Scan** (`src/features/web-security/components/web-security-workspace.tsx`):
   - Pemilih mode **Audit Pasif (HTTP Headers & TLS)** vs **Active Scanner Berizin** (dengan dropdown pemilihan `approvalId` langsung dari daftar `approvals` yang sudah berstatus `approved`!).
   - Kartu postur 6 HTTP Security Headers (`CSP`, `HSTS`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`), kartu sertifikat TLS, dan tabel temuan kerentanan (`WebSecurityScanResult`) berlabel jujur saat dalam mode pratinjau kontrak.
4. **Modul 4 - Network Anomaly SIEM** (`src/features/network-anomaly/components/network-anomaly-workspace.tsx`):
   - Banner kedaulatan data (`PERMANEN INTERNAL SENSITIF: OLLAMA LOCAL ONLY`).
   - Filter konektor `Wazuh` / `OpenSearch`, rentang waktu, IP internal RFC1918, nama agen, serta tabel korelasi alert SIEM lengkap dengan badge teknik **MITRE ATT&CK** dan panel inspeksi ringkasan JSON (`NetworkAnomalyCorrelationResult`).

---

## 3. Business Rules & Anti-Slop Guardrails

- [ ] **Isolasi File per Branch Tim**: Setiap modul wajib berada di `src/features/<nama-modul>/components/` agar 4 developer yang bekerja paralel di GitHub tidak menyentuh file yang sama.
- [ ] **Kejujuran Data (Zero Fake Live Telemetry)**: Fitur yang sudah jalan nyata (kalkulasi Web Crypto SHA-256, OSINT DNS/RDAP/typosquatting, update status insiden, tambah IOC, dispatch antrean tervalidasi Zod, log audit) beroperasi nyata; sedangkan visualisasi output worker masa depan (ClamAV/YARA, Active Web Findings, Wazuh Alerts) wajib diberi badge jelas **`[CONTOH KONTRAK OUTPUT WORKER]`**.
- [ ] **Zero Dead Controls & Mobile Lock**: Semua tombol, sub-tab, filter, dropdown status, dan link tabel berfungsi penuh, target sentuh minimum `44x44px`, nol scroll horizontal di `375px`, dan bebas karakter em dash.

---

## 4. Acceptance Criteria (Verifiable)

1. **Given** analis mengklik baris insiden di `/dashboard/incidents`, **When** halaman `/dashboard/incidents/[id]` terbuka, **Then** detail insiden, IOC, approval terkait, dan log audit terkait tampil lengkap, serta analis dapat mengubah status insiden dan menambahkan IOC baru.
2. **Given** analis memilih berkas apa pun pada dropzone `/dashboard/modules/malware-scan`, **When** kalkulasi Web Crypto selesai, **Then** kolom `SHA-256`, nama berkas, dan ukuran berkas terisi otomatis secara akurat dan siap dikirim ke antrean `guardians-malware`.
3. **Given** analis memilih mode `Active Scanner Berizin` di `/dashboard/modules/web-security`, **When** terdapat item approval berstatus `approved`, **Then** analis dapat memilihnya dari dropdown tanpa menyalin UUID manual.
4. **Given** seluruh komponen selesai dibuat, **When** dijalankan `pnpm run lint`, `pnpm run typecheck`, `pnpm run test`, dan `pnpm run build`, **Then** seluruhnya lulus dengan exit code `0`.
