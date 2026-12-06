# LAPORAN RESMI PENGEMBANGAN DAN DOKUMENTASI SISTEM APLIKASI

## GUARDIANS SUPER APP
### Platform Hybrid Security Operations Center (SOC), Digital Forensics (DFIR) & Sovereign AI Operations

---

| Atribut Dokumen | Keterangan |
| :--- | :--- |
| **Judul Dokumen** | Laporan Resmi Pengembangan dan Dokumentasi Sistem Aplikasi GUARDIANS Super App |
| **Kode Dokumen** | `DOC-GUARDIANS-SOC-2026-01` |
| **Versi Aplikasi** | `v0.1.0` (Branch `main` @ `1416397`) |
| **Tanggal Penyusunan** | 6 Desember 2026 |
| **Unit / Instansi** | `[ISI NAMA INSTANSI / UNIT DIKLAT]` |
| **Tim Pengembang** | `[ISI NAMA ANGGOTA TIM PENGEMBANG]` |
| **Klasifikasi Dokumen** | Terbatas / Internal Instansi |

---

## RINGKASAN EKSEKUTIF

**GUARDIANS Super App** adalah platform terpadu **Hybrid Security Operations Center (SOC)** dan **Digital Forensics & Incident Response (DFIR)** yang dirancang untuk membantu tim keamanan informasi instansi dalam mendeteksi, menganalisis, menginvestigasi, dan mendokumentasikan ancaman siber secara cepat, terukur, dan berdaulat data (*data sovereignty*).

Aplikasi ini mengintegrasikan **8 modul sensor keamanan** (OSINT Identitas & APT Hunting, Phishing & Email Forensics, QR Phishing & QRIS Scanner, Malware & File Forensics, Web Security & OWASP Audit, OS Hardening & Host DFIR dengan agen native Windows `.exe`, Data Breach & Lunar Exposure Monitoring, serta modul SS7 Security), dilengkapi dengan **Command Center**, **Manajemen Kasus Lintas Modul**, **Riwayat Scan & Ekspor CSV**, **Asisten Suara/Teks AI (Dian/Nara)**, **Integrasi Telegram Bot & Model Context Protocol (MCP)**, serta **Generator Laporan Resmi PDF Berkop**.

Seluruh fitur inti telah melalui verifikasi teknis otomatis pada kode sumber terkini dengan hasil **0 galat TypeScript**, **0 galat ESLint**, dan **1.118 pengujian unit lulus** pada **94 berkas pengujian**.

---

## BAB I. PENDAHULUAN

### 1.1 Latar Belakang
Operasional keamanan siber pada lingkungan instansi menghadapi tantangan yang semakin kompleks: serangan phishing melalui email dan kode QR (QRIS), penyebaran malware pada perangkat pegawai, kerentanan konfigurasi sistem operasi dan layanan web, hingga kebocoran data kredensial. Di sisi lain, penggunaan alat pemindaian yang terpisah-pisah menyulitkan korelasi temuan, memperlambat pelaporan kepada pimpinan, serta menimbulkan risiko kebocoran data sensitif apabila indikator internal dikirim ke layanan AI awan tanpa kendali.

GUARDIANS Super App dikembangkan sebagai satu pusat kendali (*single pane of glass*) yang menggabungkan pemindaian deterministik, intelijen ancaman global, forensik digital nyata, serta kecerdasan buatan hibrida (*Hybrid Sovereign AI*) dengan tata kelola audit yang jelas.

### 1.2 Tujuan Pengembangan
1. Menyediakan platform terpadu untuk pemindaian, investigasi forensik digital, dan pemantauan postur keamanan instansi.
2. Menerapkan arsitektur **Sovereign AI Fail-Closed** sehingga data sensitif internal (IP privat, domain internal, isi berkas, dan konfigurasi host) tetap diproses secara aman tanpa bocor ke layanan eksternal.
3. Menyederhanakan pelaporan teknis dan eksekutif melalui generator **PDF Resmi Berkop**, ringkasan AI berbasis bukti nyata, serta pencatatan kasus dan riwayat pemindaian lintas modul.
4. Menyediakan antarmuka modern yang ramah pengguna pada mode terang (*Light Mode*) maupun gelap (*Dark Mode*), responsif lintas perangkat, serta terintegrasi dengan kanal operasional (Asisten Suara, Telegram Bot, dan MCP).

### 1.3 Ruang Lingkup Sistem
Ruang lingkup implementasi GUARDIANS Super App mencakup:
- Aplikasi web full-stack berbasis Next.js App Router dengan **36 endpoint API** terproteksi autentikasi dan validasi skema ketat.
- **11 halaman dashboard operasional** (Command Center, Kasus, Riwayat Scan, Log Audit, Telegram Bot, Akses MCP, dan seluruh modul pemindai keamanan) serta **2 halaman laporan cetak khusus**.
- **Agen Scanner Native Windows read-only (`Guardians-OS-Scanner.exe` v1.2)** untuk audit keamanan dan forensik cepat host di luar browser.
- Basis data relasional PostgreSQL (Supabase) dengan **Row Level Security (RLS)**, **5 berkas migrasi SQL terversi**, serta mode penyimpanan simulasi lokal untuk pengembangan.

---

## BAB II. ARSITEKTUR & TEKNOLOGI SISTEM

### 2.1 Arsitektur Hybrid SOC & Sovereign AI

```mermaid
flowchart TD
    U["Analis SOC / Pimpinan<br/>(Web Dashboard, Asisten Dian/Nara, Telegram, MCP)"] --> APP["GUARDIANS Web & API Layer<br/>(Next.js 15 App Router - 36 API Routes)"]
    APP --> AUTH["Autentikasi, RBAC, Rate Limiter & SSRF Guard"]
    AUTH --> MOD["8 Modul Sensor & Forensik<br/>(OSINT, Phishing, QR, Malware, Web/OWASP, OS Hardening, Data Breach, SS7)"]
    AUTH --> AGENT["Agen Native Luar Browser<br/>(Guardians-OS-Scanner.exe v1.2 Read-Only)"]
    MOD --> ROUTER["Hybrid Sovereign AI Router"]
    ROUTER -->|Data Internal / Sensitif| LOCAL["Ollama Lokal (Fail-Closed)"]
    ROUTER -->|IOC Publik Terverifikasi| CLOUD["Cloud AI Multi-Provider<br/>(Groq / Gemini / DeepSeek Failover)"]
    MOD --> DB["Supabase PostgreSQL (RLS) + Audit Logs + Cases + Scan Jobs"]
    MOD --> PDF["Generator Laporan Resmi PDF (jsPDF)"]
```

### 2.2 Tumpukan Teknologi (*Technology Stack*)

| Lapisan | Teknologi & Versi | Fungsi Utama |
| :--- | :--- | :--- |
| **Framework & UI** | Next.js 15 (`App Router`), React 19, TypeScript 5.8, Tailwind CSS 4 | Antarmuka SSR/CSR, API Routes, desain responsif Dark/Light Mode |
| **Visualisasi 3D & Peta** | Three.js `0.187.0`, Leaflet `1.9.4` | Visualisasi 3D Sandbox, OS Fortress Shield, QR Dissection, Threat Orbit, dan pemetaan lokasi |
| **Basis Data & Auth** | Supabase (`@supabase/ssr`, `@supabase/supabase-js`), PostgreSQL RLS | Autentikasi sesi analis, penyimpanan kasus, riwayat scan, domain resmi QR, dan log audit |
| **Antrean Pekerjaan** | BullMQ `5.45.0`, ioredis `5.6.0` | Pemrosesan pekerjaan pemindaian asinkron |
| **AI & Protokol Agen** | Vercel AI SDK (`@ai-sdk/groq`, `@ai-sdk/google`, `@ai-sdk/openai-compatible`), Ollama, MCP SDK `1.32.2` | Ringkasan AI SOC, AI Generator Skrip Hardening, Command Briefing, Asisten Suara Dian/Nara, Server MCP |
| **Pemrosesan Dokumen & QR** | `jsPDF 4.2.1`, `jspdf-autotable 5.0.9`, `jsQR 1.4.0`, `pdfjs-dist 6.5.438`, `tldts`, `libphonenumber-js` | Laporan PDF Resmi Berkop, pembacaan QR kamera/gambar/PDF, parsing domain & nomor telepon |
| **Agen Host Native** | C# / .NET (`GuardiansScanner.cs` -> `Guardians-OS-Scanner.exe` v1.2) | Akuisisi konfigurasi keamanan & artefak DFIR Windows secara read-only di luar browser |
| **Logging & Validasi** | Zod `3.24.2`, Pino `9.6.0`, Vitest `3.1.1` | Validasi input batas API, structured logging ter-redaksi, dan pengujian unit otomatis |

### 2.3 Skema Basis Data & Migrasi Terversi
Seluruh perubahan struktur basis data dikelola melalui berkas migrasi terversi di direktori `supabase/migrations/`:
1. `0001_init_cybersec.sql` : Inisialisasi tabel inti SOC (`incidents`, `iocs`, `scan_jobs`, `audit_logs`, profil pengguna & kebijakan RLS).
2. `0002_add_os_hardening_module.sql` : Penambahan tipe modul `os_hardening` pada skema pemindaian.
3. `0004_qr_official_domains.sql` : Penyimpanan daftar domain resmi instansi bersama tim untuk deteksi peniruan (*lookalike*) pada modul QR Phishing.
4. `0005_scan_jobs_optional_incident.sql` : Dukungan pencatatan riwayat pemindaian mandiri (*standalone*) pada `scan_jobs`.
5. `0006_cases_indicator.sql` : Pengelompokan dan korelasi otomatis temuan berisiko tinggi/kritis ke dalam manajemen kasus (*Cases*) berdasarkan indikator.

---

## BAB III. RINCIAN MODUL & FITUR UTAMA

### 3.1 Command Center & AI Briefing (`/dashboard` & `/dashboard/command`)
- Menyajikan ringkasan statistik keamanan teragregasi (rentang 7, 14, dan 30 hari), grafik tren tingkat keparahan, distribusi per modul, visualisasi 3D **Threat Orbit**, daftar kasus terbuka, serta pintasan peluncuran cepat seluruh modul.
- Dilengkapi **AI Command Briefing** yang memisahkan status terhitung secara deterministik dengan analisis AI, dapat dikirim ke Telegram, serta diekspor menjadi **PDF Ringkasan Keamanan**.

### 3.2 Delapan Modul Sensor Keamanan & Forensik Digital

| No | Nama Modul | Rute | Kemampuan Utama & Forensik |
| :--- | :--- | :--- | :--- |
| 01 | **OSINT Identitas & APT Hunting** | `/dashboard/modules/osint` | Penelusuran akun media sosial, email, nomor telepon, grafik keterkaitan identitas, skor kepercayaan & deteksi bot, APT hunting bertahap, serta laporan cetak identitas (`/report/identity`). |
| 02 | **Phishing & Email Forensics** | `/dashboard/modules/phishing` | Analisis URL tiruan (*lookalike*), unggah berkas `.eml` mentah, audit header autentikasi email (SPF, DKIM, DMARC, Reply-To mismatch), intelijen URLhaus & VirusTotal, serta ekspor PDF Phishing. |
| 03 | **QR Phishing & QRIS Scanner** | `/dashboard/qr-phising` | Pemindaian QR langsung dari kamera, gambar/screenshot, dan berkas PDF (10 halaman pertama); dekode QRIS + verifikasi checksum; anatomi link & rantai redirect; deteksi tiruan domain resmi instansi; visualisasi 3D QR Dissection; serta ekspor PDF Resmi. |
| 04 | **Malware & File Forensics** | `/dashboard/modules/malware-scan` | Inspeksi biner statis aman tanpa eksekusi (Magic Bytes, Entropy 32-blok, Hex Dump, ZIP/RTLO/PDF/Macro), **PE Binary Forensics** (header, section entropy, deteksi *timestomping* & Win32 API berisiko), **Metadata/EXIF Forensics**, **Forensic Strings Explorer**, intelijen paralel **MalwareBazaar + ThreatFox + VirusTotal (70+ AV)**, pemetaan **MITRE ATT&CK**, generator aturan **YARA & KQL**, serta **Chain-of-Custody & PDF Resmi**. |
| 05 | **Web Security & OWASP Audit** | `/dashboard/modules/web-security` | Pemindaian pasif berpagar SSRF untuk penilaian **HTTP Security Headers (Grade A-F)**, inspeksi sertifikat **SSL/TLS**, pemetaan standar **OWASP Web Security**, pengecekan reputasi ancaman tunggal & batch (VirusTotal, URLhaus, Google Safe Browsing, urlscan.io), serta cuplikan perbaikan konfigurasi server. |
| 06 | **OS Hardening & Host DFIR** | `/dashboard/modules/os-hardening` | Audit 12 kontrol Windows & 15 kontrol Linux berbasis **CIS Benchmark** + pengecekan **CVE OSV.dev** + port TCP terbuka. Dilengkapi agen native **`Guardians-OS-Scanner.exe` v1.2** (100% read-only, SHA-256 verified, auto-copy clipboard), **Forensik Host DFIR** (Autostart/Persistence Hunter, Grup Administrators Lokal, Koneksi TCP Aktif, Triage Event Log 24 Jam), **3D OS Fortress Shield**, **AI Generator Skrip Hardening per PC**, dan **PDF Resmi**. |
| 07 | **Data Breach & Exposure** | `/dashboard/modules/data-breach` | Pengecekan kebocoran data email/domain (termasuk ringkasan paparan infostealer Lunar & OSINTCAT), terhubung langsung dari modul OSINT, lengkap dengan laporan cetak khusus (`/report/data-breach`). |
| 08 | **SS7 Security Scan** | `/dashboard/modules/ss7` | Modul kesiapan pemantauan keamanan pensinyalan telekomunikasi SS7 (MAP/CAP & Telecom Defense, status *Coming Soon*). |

### 3.3 Manajemen Kasus, Riwayat Scan & Log Audit
- **Manajemen Kasus (`/dashboard/kasus` & `/dashboard/kasus/[id]`)**: Pengelompokan otomatis temuan berisiko *High* dan *Critical* berdasarkan indikator, dilengkapi linimasa investigasi (*timeline*) dan pencatatan temuan manual.
- **Riwayat Scan Lintas Modul (`/dashboard/riwayat`)**: Pencarian, penyaringan berdasarkan modul dan tingkat keparahan, serta **ekspor CSV** seluruh hasil pemindaian.
- **Log Audit Tidak Dapat Diubah (`/dashboard/audit-logs`)**: Pencatatan setiap aktivitas analis dengan redaksi otomatis informasi sensitif.

### 3.4 Asisten AI (Dian/Nara), Bot Telegram & Server MCP
- **Asisten AI & Suara (Dian/Nara)**: Asisten interaktif sadar halaman (*page-aware*) dengan dukungan masukan suara Bahasa Indonesia, pengisian formulir otomatis (*prefill*), dan perintah cepat operasional.
- **Integrasi Telegram Bot (`/dashboard/telegram`)**: Kendali pemindaian SOC, ringkasan briefing, dan perlindungan anti-prompt-injection langsung melalui Telegram terhubung akun analis.
- **Model Context Protocol / MCP Server (`/dashboard/mcp`)**: Paparan alat SOC read-only secara terotentikasi token untuk integrasi klien AI eksternal secara terkendali.

### 3.5 Generator Laporan Resmi PDF (`src/lib/reports/official-pdf.ts`)
Aplikasi menyediakan **5 jenis laporan PDF resmi siap cetak** (A4, berkop resmi instansi dengan emblem vektor GUARDIANS, garis ganda kop, tabel rincian teknis terpaginasi otomatis, dan nomor halaman) untuk:
1. Laporan Audit OS Hardening & Forensik Host (`GUARDIANS-Laporan-Hardening-<hostname>.pdf`)
2. Laporan Analisis Malware & Forensik Berkas (`GUARDIANS-Laporan-Malware-<hash>.pdf`)
3. Laporan Analisis Phishing & Email (`GUARDIANS-Laporan-Phishing-<target>.pdf`)
4. Laporan Inspeksi QR Phishing (`GUARDIANS-Laporan-QR-<id>.pdf`)
5. Laporan Ringkasan Keamanan Command Center (`GUARDIANS-Ringkasan-Keamanan-<tanggal>.pdf`)

---

## BAB IV. KEAMANAN, PRIVASI & KEPATUHAN

### 4.1 Kedaulatan Data (*Data Sovereignty*) & Fail-Closed AI Routing
- Setiap muatan teks/indikator diperiksa terlebih dahulu terhadap indikator sensitif (alamat IP privat RFC1918, domain internal pada `INTERNAL_DOMAINS`, serta isi berkas/host lokal).
- Data sensitif secara paksa diarahkan ke model **Ollama Lokal** (*fail-closed*) sehingga tidak terkirim ke penyedia AI awan.
- Untuk IOC publik terverifikasi, router mendukung **multi-provider failover** (Groq, Gemini, dan OpenAI-compatible/DeepSeek).

### 4.2 Pengamanan Aplikasi & API
- **Autentikasi & Otorisasi**: Validasi sesi aktif pada seluruh rute API dan pembatasan khusus peran Admin untuk pemindaian host lokal.
- **SSRF Guard**: Blokir alamat loopback, link-local, metadata cloud, dan IP privat sebelum melakukan permintaan jaringan keluar pada modul Web Security, OSINT, dan QR Phishing.
- **Rate Limiting & Validasi Skema**: Pembatasan frekuensi berbasis *sliding window* per pengguna pada rute pemindaian dan validasi input berbasis Zod.
- **HTTP Security Headers**: Penerapan `Content-Security-Policy`, `Permissions-Policy` (`camera=(self), microphone=(self), geolocation=()`), `X-Content-Type-Options`, serta penyembunyian pesan galat internal (*safe error responses*).
- **Perlindungan Rahasia & Biner**: Seluruh kredensial hanya disimpan pada `.env.local` (dikecualikan oleh Git); biner `Guardians-OS-Scanner.exe` disimpan di luar folder `public/` dan hanya dapat diunduh melalui endpoint terotentikasi dengan verifikasi hash SHA-256.

### 4.3 Keselarasan Standar Keamanan
Rancangan dan aturan audit pada GUARDIANS diselaraskan dengan:
- **CIS Benchmark** (Windows Workstation/Server & Linux Server)
- **OWASP Web Security Standards**
- **ISO/IEC 27001:2022 (Annex A.8)**
- **SPBE / Pedoman Keamanan Informasi BSSN**
- **MITRE ATT&CK Framework**

---

## BAB V. HASIL PENGUJIAN & VERIFIKASI SISTEM

### 5.1 Metodologi Pengujian
Verifikasi kualitas perangkat lunak dilakukan melalui tiga lapis pemeriksaan otomatis pada kode sumber branch `main` (`1416397`):
1. **Pemeriksaan Tipe Statis**: `pnpm run typecheck` (`tsc --noEmit`).
2. **Analisis Kualitas Kode**: `pnpm run lint` (`eslint .`).
3. **Pengujian Unit & Integrasi Otomatis**: `pnpm run test` (`vitest run`) yang mencakup pengujian logika keamanan, parser forensik, rute API, SSRF guard, generator PDF, MCP, Telegram, dan sistem tema.

### 5.2 Rekapitulasi Hasil Verifikasi Nyata

| Jenis Pengujian | Perintah Eksekusi | Status | Hasil Terverifikasi |
| :--- | :--- | :---: | :--- |
| **TypeScript Typecheck** | `pnpm run typecheck` | **LULUS** | Exit code `0`, 0 galat tipe |
| **ESLint Static Audit** | `pnpm run lint` | **LULUS** | Exit code `0`, 0 error |
| **Unit & Integration Tests** | `pnpm run test` | **LULUS** | **94 / 94 berkas tes lulus**, **1.118 tes lulus** (2 *skipped* sengaja pada skenario jaringan opsional) |
| **Native Windows Scanner** | `Guardians-OS-Scanner.exe --stdout` | **LULUS** | Exit code `0`, membaca kontrol Windows nyata & artefak DFIR host secara read-only |

---

## BAB VI. PENUTUP & REKOMENDASI OPERASIONAL

### 6.1 Kesimpulan
Pengembangan **GUARDIANS Super App** telah mencapai kondisi siap operasional dan siap didemonstrasikan secara penuh. Seluruh 8 modul sensor keamanan, kemampuan forensik digital (berkas & host), manajemen kasus lintas modul, asisten AI/Telegram/MCP, serta generator laporan PDF resmi telah terintegrasi pada satu repositori utama (`main` @ `1416397`) dan terverifikasi lulus seluruh rangkaian pengujian otomatis.

### 6.2 Panduan Operasional Singkat & Langkah Lanjut
1. **Instalasi & Menjalankan Lokal**:
   ```bash
   pnpm install
   cp .env.example .env.local   # Isi kredensial Supabase, AI, dan API Threat Intel
   pnpm run dev
   ```
2. **Penerapan Migrasi Basis Data**: Jalankan 5 berkas SQL pada `supabase/migrations/` secara berurutan di Supabase SQL Editor untuk mengaktifkan penyimpanan penuh kasus, riwayat scan mandiri, dan domain resmi QR.
3. **Rekomendasi Produksi**: Lakukan rotasi berkala API key eksternal, jalankan *code signing* sertifikat instansi pada biner `Guardians-OS-Scanner.exe` sebelum distribusi massal ke seluruh perangkat pegawai, dan aktifkan instance Ollama lokal pada jaringan internal untuk menjamin pemrosesan data sensitif secara luring.

---

*Disusun secara sistematis berdasarkan hasil audit langsung terhadap kode sumber dan bukti pengujian otomatis GUARDIANS Super App (`main` @ `1416397`).*
