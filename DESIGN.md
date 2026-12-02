# DESIGN.md - GUARDIANS Super App (v2.0 Tactical 3D Edition)

Panduan sistem desain resmi untuk seluruh tim pengembang GUARDIANS Super App: menggabungkan visualisasi spasial **Three.js 3D** bernuansa pusat komando siber dengan panel kerja 2D kontras tinggi yang tajam dan nyaman dipakai analis.

## 1. Produk, Audiens & Karakter Visual

- **Produk & Audiens**: Pusat operasi keamanan siber (SOC) instansi untuk analis (`soc_analyst`), administrator (`admin`), serta ruang monitor eksekutif.
- **Personality**: **Taktis, Presisi, Berdaulat** (obsidian gelap berstruktur arsitektural dengan aksen Teal Kedaulatan Data dan Amber Sinyal; bebas gradasi ungu/pink AI generik).
- **3 Dials**:
  - `ENERGY`: **2 (Balanced Tactical)** - Kanvas 3D Three.js memberi kedalaman visual pada area komando utama, sementara panel tabel dan formulir tetap tenang serta mudah dipindai.
  - `RHYTHM`: **2 (Varied Breaks)** - Hero/Header spasial 3D berpadu dengan grid metrik `tabular-nums` dan panel inspeksi berbatas 1px tegas.
  - `MOTION`: **2 (Subtle Interactive 3D + GPU Guard)** - Rotasi orbital halus, respons paralaks kursor pada objek Three.js, otomatis berhenti saat tab tidak aktif, patuh `prefers-reduced-motion: reduce`, dan dilengkapi tombol **Jeda 3D** untuk perangkat kantor tanpa GPU diskrit.

---

## 2. Sistem Warna & Kontras (WCAG AA >= 4.5:1)

| Token CSS | Nilai Hex | Peran & Alasan Penggunaan |
|---|---|---|
| `--bg-obsidian` | `#060B14` | Latar dasar pusat komando & ruang kanvas WebGL Three.js. |
| `--bg-panel` | `#0F172A` | Permukaan kartu taktis, navigasi, dan kontainer modul di mode komando. |
| `--bg-canvas` | `#F8FAFC` | Permukaan terang opsional untuk area bacaan tabel padat. |
| `--border-tactical` | `#1E293B` | Garis batas 1px struktural pada panel gelap. |
| `--text-on-dark` | `#F8FAFC` | Teks primer di atas panel obsidian (rasio kontras > 16:1). |
| `--text-muted-dark` | `#94A3B8` | Teks sekunder di atas panel gelap (rasio kontras >= 6.2:1). |
| `--accent-primary` | `#14B8A6` | Teal Kedaulatan Lokal (melambangkan inti lokal Ollama & aksi primer). |
| `--status-warning` | `#F59E0B` | Amber Sinyal (simpul IOC publik, fallback, dan gerbang persetujuan HITL). |
| `--status-danger` | `#EF4444` | Merah Kritis (indikator blokir SSRF/RFC1918, ancaman tinggi, fail-closed). |
| `--status-success` | `#22C55E` | Hijau Terverifikasi (persetujuan disetujui, layanan aktif). |

---

## 3. Aturan Visualisasi Three.js 3D

1. **Makna Fungsional (Purpose-Gated 3D)**:
   - Inti Geodesik Teal merepresentasikan **Zona Privat Instansi & Ollama Lokal (`internal_sensitive`)**.
   - Cincin Orbital merepresentasikan **Perisai RLS, SSRF & RFC1918 Guard**.
   - Simpul Satelit merepresentasikan **4 Modul Sensor Keamanan (OSINT, Malware, Web, Hardening)**.
2. **Isolasi Performa & Memori**:
   - Wajib dimuat secara *client-only* (`next/dynamic` dengan `ssr: false` atau mount di `useEffect`) dengan pembersihan penuh `geometry.dispose()`, `material.dispose()`, dan `renderer.dispose()` saat komponen dilepas.
   - Wajib memiliki fallback SVG/UI bersih apabila WebGL dinonaktifkan di browser pengguna.
   - Tabel data, input teks, hash `SHA-256`, dan tombol keputusan HITL **wajib tetap berupa DOM HTML 2D tajam** (bukan teks di dalam tekstur 3D) demi aksesibilitas keyboard dan kemudahan salin-tempel.

---

## 4. Tipografi, Aksesibilitas & Anti-Slop Copy

- **Angka Tabular**: Semua skor risiko, hitungan insiden, dan waktu UTC wajib memakai `tabular-nums` dan font monospace (`Cascadia Code`, `Consolas`) untuk hash/IP/kode insiden.
- **Target Sentuh & Keyboard**: Minimum `44x44px` (`min-h-11`) untuk setiap tombol, input, dan kontrol jeda 3D, dengan cincin `:focus-visible` jelas.
- **Kejujuran Data**: Nol angka statistik karangan, nol em dash pada salinan UI, dan label eksplisit untuk mode simulasi maupun pratinjau kontrak worker tim.
