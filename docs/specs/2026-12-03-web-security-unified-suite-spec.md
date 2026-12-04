# Web Security Unified Suite: Capability Spec (v5 / Audit Ronde 4)

## 1. Outcome & Actors
- **Target User**: Analis keamanan (`soc_analyst`), administrator (`admin`), maupun pengguna non-teknis/awam yang membutuhkan pemeriksaan keamanan situs, tautan, IP, atau hash berkas secara cepat pada halaman `/dashboard/modules/web-security`.
- **Core Job-to-be-Done**: Memasukkan satu target (URL/domain, alamat IP, hash MD5/SHA-256) atau hingga 5 IOC sekaligus melalui *Unified Scanner Input Bar*, lalu memperoleh laporan terpadu 100% deterministik yang mencakup pemindaian celah pasif website, pengecekan reputasi ancaman (termasuk jalur redirect & threat feeds), serta cuplikan konfigurasi perbaikan siap pakai dalam Bahasa Indonesia.
- **Explicit Non-Goals (Out of Scope)**:
  - Pemindaian aktif/eksploitasi intrusif (SQLi payload injection, brute-force, port scanning aktif). Seluruh pemeriksaan website bersifat **pasif dan aman**.
  - Fitur AI Security Assistant (`assistant`, auto-summary LLM, panel chat) dan Analisis Pesan Penipuan (`scam-analyze`) telah dihapus sepenuhnya sesuai arahan pengguna.
  - Pembuatan PDF server-side menggunakan headless browser berat (ekspor PDF menggunakan tampilan cetak *print-friendly* `@media print` bersih via `window.print()`).

---

## 2. Business Rules & Invariants

### A. Proteksi SSRF, Pembatasan Laju & Batas Waktu (Wajib di Seluruh Backend)
- Semua input URL, domain, dan IP wajib melalui validator SSRF (`assertSafePublicUrl` / `assertSafePublicHost` / `assertSafePublicPort`) sebelum koneksi jaringan apa pun dijalankan.
- Menolak secara fail-closed: `localhost`, `127.0.0.0/8`, `10.0.0.0/8`, `192.168.0.0/16`, `172.16.0.0/12`, `169.254.0.0/16` (termasuk metadata cloud `169.254.169.254`), `0.0.0.0/8`, `100.64.0.0/10`, `198.18.0.0/15`, `255.255.255.255`, `::1`, `::`, `fc00::/7`, `fe80::/10`, NAT64 (`64:ff9b::`), IPv4-mapped IPv6 (`::ffff:127.0.0.1`, bentuk expanded `0000:...:ffff:...`), domain internal (`.local`, `.internal`, `.corp`, `.lan`, `INTERNAL_DOMAINS`), kredensial tertanam `user:pass@`, serta port non-web sensitif (`22`, `25`, `3306`, `5432`, `6379`, dll.).
- Normalisasi input bare `host:port` (mis. `example.com:8443/app`) ditangani aman tanpa salah terbaca sebagai URI scheme, sementara skema berbahaya (`ftp://`, `file:`, `javascript:`) tetap ditolak.
- Resolver DNS dan port wajib diperiksa sebelum setiap koneksi HTTP/TLS dan **sebelum setiap lompatan (hop) redirect** menggunakan `redirect: "manual"` (maksimal 6-8 hop), termasuk penghapusan kredensial tertanam pada hop lanjutan.
- Timeout setiap probe HTTP, TLS, DNS/RDAP, dan threat feed dibatasi ketat **maksimal 8.000 ms (8 detik)**; pembacaan HTML respons dibatasi streaming aman **maksimal 128 KB**.
- Seluruh route `/api/modules/web-security/*` dilindungi **Sliding-Window Rate Limiter** terpadu berbobot (`websec:<userId>`, 30 token per 60 detik per pengguna, di mana Cek Massal membebankan biaya proporsional jumlah indikator unik) yang mengembalikan HTTP `429 RATE_LIMITED` beserta header `Retry-After` dan `X-RateLimit-*`.

### B. Fitur A: Website Vulnerability Scanner (Passive & Safe Checks Only)
- **SSL/TLS & HTTPS Inspector + Port-80 Enforcement + DNS CAA**: Mendeteksi penggunaan HTTPS, validitas sertifikat (`authorized`, `isSelfSigned`, `isExpired`), protokol TLS, **Cipher Suite**, **Subject CN & SANs**, penerbit (*issuer*), tanggal berlaku (`validFrom` & `validTo`), sisa masa aktif hari, validasi redirect port 80 ke HTTPS pada keluarga domain yang sama, serta catatan **DNS CAA** (`dns.resolveCaa`).
- **HTTP Security Headers Analyzer + Browser Isolation & Cache Audit**: Memeriksa keberadaan dan kualitas konfigurasi 6 header wajib (`Content-Security-Policy` akurat membedakan wildcard telanjang `*` vs subdomain `https://*.domain`, `Strict-Transport-Security`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`), header isolasi modern (**COOP**, **CORP**, **COEP**), serta peringatan `Cache-Control` bila halaman mengirim `Set-Cookie` tanpa `private`/`no-store`.
- **Passive HTML Security Auditor (<= 128 KB)**: Memeriksa Mixed Content aktif (`http://` pada `<script>`, `<iframe>`, `<link rel="stylesheet">`), `<form action="http://...">`, skrip pihak ketiga tanpa atribut Subresource Integrity (`integrity=`), **Reverse Tabnabbing** (`<a target="_blank">` tanpa `rel="noopener"`/`noreferrer`), serta eksposur `<meta name="generator">`.
- **Cookie Security & CORS Auditor**: Memeriksa flag `Secure`, `HttpOnly`, dan `SameSite` pada seluruh header `Set-Cookie`, serta mendeteksi konfigurasi CORS berbahaya (`Access-Control-Allow-Origin: *` + `Access-Control-Allow-Credentials: true`).
- **Domain Anti-Spoofing Posture (SPF & DMARC)**: Audit DNS TXT pasif pada domain utama (`v=spf1`) dan `_dmarc.<domain>` (`v=DMARC1`).
- **Basic Technology & Exposure Check**: Deteksi teknologi dari header respons (`Server`, `X-Powered-By`, `X-AspNet-Version`, `X-Generator`, `Via`, `CF-Ray`, `X-Vercel-Id`) serta pemeriksaan pasif `/robots.txt` dan `/.well-known/security.txt` (fallback `/security.txt`).
- **Scoring, 5-Category Scorecard, Checklist Remediasi & Snippets**: Skor `0-100`, grade `A-F`, perbandingan skor (*Score Delta*), rincian skor 5 kategori (`SSL / TLS`, `Security Headers`, `Cookie & CORS`, `HTML & SRI`, `SPF & DMARC`), daftar periksa interaktif (*Tandai Sudah Ditinjau*) pada setiap temuan, dan cuplikan perbaikan konkret (**Nginx**, **Apache**, **Next.js**).
- **Kompatibilitas Mundur**: Menjaga kontrak tipe & perilaku dasar `runWebSecurityScan()` agar seluruh pengujian existing (`tests/stage-4c-scanners.test.ts`, `execute-scan-job.ts`, `scan-result-cards.tsx`) tetap lulus 100%.

### C. Fitur B: Threat Intelligence Checker (Tunggal & Massal)
- Mendukung 3 jenis indikator otomatis: **URL / Domain**, **IP Address (IPv4/IPv6)**, dan **File Hash (MD5 32-hex / SHA-256 64-hex)**, menolak skema berbahaya (`file://`, `ftp://`, `javascript:`) dengan `SSRF_BLOCKED`.
- **Mode Cek Massal (Bulk IOC Batch)**: Menerima 1 hingga 5 indikator unik sekaligus (pisahkan baris baru atau koma, deduplikasi otomatis, isolasi per indikator bila salah satu diblokir SSRF) dan menampilkan ringkasan agregat serta drilldown detail tiap indikator.
- **1-Click Defang & Copy IOC**: Menyalin indikator dalam bentuk aman (`hxxps://` dan `[.]`) agar tidak menjadi tautan aktif saat ditempel ke tiket insiden atau pesan tim.
- **Redirect Chain Tracer**: Melacak rute pengalihan hop-demi-hop dari sisi server (maks 8 hop, budget <= 8 detik, setiap hop lolos SSRF Guard host & port), menandai *protocol downgrade*, lonjakan lintas domain, pemendek tautan, dan redirect loop.
- **Domain & Phishing Heuristics + DNS/WHOIS + 1-Click Pivot IP**: Analisis typosquatting/combosquatting, subdomain berlebihan, punycode, karakter `@`, HTTP plaintext, kata kunci phishing, DNS (A, AAAA, MX, TXT) dengan tombol pivot 1-klik (`min-h-11` + teks cetak aman di mode PDF), serta WHOIS/RDAP dasar.
- **Integrasi Threat Feed API + Graceful Fallback**: Mendukung `VIRUSTOTAL_API_KEY` dan `GOOGLE_SAFE_BROWSING_API_KEY` dari `.env.local`, dengan fallback deterministik berlabel **`Mode Demo / Heuristik Lokal`** apabila API key kosong.

### D. Ekspor Laporan & Riwayat Scan
- **Ekspor 4 Format**: **Export JSON** (`.json`), **Export Markdown** (`.md`), **Export CSV** (`.csv` dengan proteksi *CSV Formula Injection* + UTF-8 BOM), dan **Export PDF (Cetak)** berbasis `@media print`.
- **Recent Scans (`localStorage`) + Pencarian**: Menyimpan riwayat scan terbaru di browser dengan deduplikasi case-insensitive, validasi integritas skema, dan kotak filter pencarian cepat ketika terdapat minimal 2 riwayat.

---

## 3. API Contracts & Trust Boundaries

Seluruh endpoint berada di bawah `/api/modules/web-security/*`, mewajibkan sesi analis aktif (`getCurrentAnalystSession()`), dilindungi rate limiter (`429 RATE_LIMITED`), mengembalikan amplop standar `{ requestId, data }` atau `{ error: { code, message, details?, requestId } }`, dan mencatat audit log ke `getSocWorkspaceRepository().appendAuditLog(...)`:

| Endpoint | Method | Input Utama (Zod) | Output Utama |
| :--- | :--- | :--- | :--- |
| `/api/modules/web-security` | `POST` | `{ targetUrl, mode?, includeThreatIntel? }` | `{ report, threatIntel, fixSnippets }` |
| `/api/modules/web-security/threat-check` | `POST` | `{ indicator }` (URL, Domain, IP, MD5, SHA-256) | `{ threatIntel }` |
| `/api/modules/web-security/threat-batch` | `POST` | `{ indicators: string[] }` (1-5 indikator) | `{ scanType, targetLabel, threatIntel?, threatBatch }` (`BulkThreatBatchReport`) |

**Environment Variable Tambahan (Opsional)**:
- `GOOGLE_SAFE_BROWSING_API_KEY` (opsional di `src/lib/env.ts` & `.env.example`, bersama `VIRUSTOTAL_API_KEY` yang sudah ada).

---

## 4. Acceptance Criteria (Verifiable)
1. Target privat, metadata cloud, NAT64, port non-web (termasuk `example.com:6379`), dan redirect hop ke IP/port terlarang ditolak dengan `400 SSRF_BLOCKED` atau diblokir oleh Redirect Tracer.
2. Pemindaian website publik mengembalikan skor `0-100`, grade `A-F`, 5 category score bars, detail TLS (`Subject CN`, `Berlaku Sejak`, `Berlaku Hingga`, Port 80 -> HTTPS), 6 security header, Passive HTML Audit, Cookie/CORS, SPF/DMARC, teknologi/file publik, temuan terkelompok, dan cuplikan perbaikan Nginx/Apache/Next.js.
3. Threat Intelligence Checker mendukung cek tunggal dan cek massal (maks 5 IOC), bekerja penuh dalam `Mode Demo / Heuristik Lokal` saat API key kosong, serta menyediakan pivot IP 1-klik dari hasil DNS.
4. Ekspor JSON, Markdown, dan Print PDF serta pencarian *Recent Scans* di `localStorage` berjalan bersih tanpa error di tema Dark & Light.
5. `tsc --noEmit`, `eslint .`, `vitest run`, `next build`, dan verifikasi live server lokal seluruhnya selesai dengan `Exit 0`.
