# DESIGN.md - GUARDIANS Super App (v3.0 Editorial 3D Showcase Edition)

Panduan sistem desain resmi untuk GUARDIANS Super App pada branch `Dewa_dev`: memadukan arsitektur antarmuka **Editorial 3D Interaktif** (header melayang bercrest tengah, mega-menu layar penuh berhuruf condensed kapital besar, tombol sapuan vertikal taktil, dock kontrol 3D di bawah, dan laci samping berbatas `1px` tajam) dengan palet warna institusional **GUARDIANS Putih Biru Muda (`#0284C7`) + Dark Obsidian (`#040710`)**.

## 1. Produk, Audiens & Karakter Visual

- **Produk & Audiens**: Pusat operasi keamanan siber hybrid (SOC) instansi untuk analis (`soc_analyst`), administrator (`admin`), serta tampilan eksekutif.
- **Personality**: **Editorial, Presisi Arsitektural, Berdaulat** (kontras tajam, ruang napas lapang, garis batas `1px` tegas, bebas dekorasi AI generik atau gradasi ungu/pink).
- **3 Dials**:
  - `ENERGY`: **2 (Balanced Editorial 3D)** - Panggung WebGL 3D penuh layar menjadi fokus utama pada Landing & Login, sementara workspace tabel, formulir, dan forensik SOC tetap tenang serta mudah dipindai.
  - `RHYTHM`: **3 (Editorial Asymmetric)** - Judul display *condensed uppercase* berpadu dengan grid asimetris, bingkai sudut *viewfinder*, pita marquee, dan pemisah garis `1px` terstruktur.
  - `MOTION`: **3 (Choreographed + GPU Guard)** - Kurva expo-out (`cubic-bezier(0.23, 1, 0.32, 1)`) untuk sapuan tombol vertikal (`scaleY 0 -> 1`), masuknya mega-menu berurutan, pantulan mikro *bounce-up* (`cubic-bezier(0, 0.975, 0, 1)`), serta kepatuhan penuh pada `prefers-reduced-motion: reduce` dan tombol **Jeda 3D**.

---

## 2. Sistem Warna & Kontras (WCAG AA >= 4.5:1)

### Mode Gelap (Dark Obsidian Default)
| Token CSS | Nilai Hex | Peran & Alasan Penggunaan |
|---|---|---|
| `--bg-obsidian` | `#040710` | Latar dasar panggung WebGL 3D & ruang operasi gelap. |
| `--bg-panel` | `#0B1220` | Permukaan panel editorial, laci samping, dan kartu modul. |
| `--border-tactical` | `#1E293B` | Garis batas struktural `1px` presisi pada seluruh komponen. |
| `--text-on-dark` | `#F8FAFC` | Teks primer kontras tinggi (rasio > 16:1). |
| `--text-muted-dark` | `#94A3B8` | Label metadata & teks sekunder (rasio >= 6.2:1). |
| `--accent-primary` | `#14B8A6` | Teal Kedaulatan Lokal (inti Ollama & aksen primer mode gelap). |
| `--status-info` | `#38BDF8` | Sky Blue Sinyal (aksen sensor publik & sorotan aktif). |

### Mode Terang (Putih Biru Muda)
| Token CSS | Nilai Hex | Peran & Alasan Penggunaan |
|---|---|---|
| `--bg-obsidian` | `#F2F7FD` | Kanvas terang bersih bernuansa langit lembut. |
| `--bg-panel` | `#FFFFFF` | Permukaan kartu, laci editorial, dan bilah atas putih bersih. |
| `--border-tactical` | `#D4E4F7` | Garis batas arsitektural biru lembut `1px`. |
| `--text-on-dark` | `#0F172A` | Teks primer tinta obsidian (rasio > 15:1). |
| `--text-muted-dark` | `#475569` | Teks sekunder (rasio >= 7.0:1). |
| `--accent-primary` | `#0284C7` | Biru Langit Institusional (aksi utama & sapuan tombol mode terang). |

---

## 3. Tipografi Editorial & Komponen Khas

- **Display Condensed (`font-editorial`)**: `"Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Segoe UI", system-ui, sans-serif` (kapital, tracking rapat `-0.015em`, `line-height: 0.96`) untuk judul hero, tautan mega-menu layar penuh, dan nomor indeks modul.
- **UI & Body Grotesque (`font-sans`)**: `"Bahnschrift", "Segoe UI Variable", "Segoe UI", Inter, system-ui, sans-serif` untuk keterbacaan formulir, deskripsi, dan alur SOC.
- **Data & Hash (`font-mono-data`)**: `"Cascadia Code", Consolas, ui-monospace, monospace` dengan `font-variant-numeric: tabular-nums`.
- **Pola Komponen Seragam (`/`, `/login`, `/dashboard/*`)**:
  1. **Floating Centered-Crest Header**: Tombol burger-ke-close SVG 2-garis di kiri, crest geometris **GUARDIANS** di tengah, serta kontrol cepat + Theme Toggle di kanan.
  2. **Full-Screen Editorial Mega-Menu**: Overlay penuh layar dengan tautan display besar berurutan (*stagger*) di kiri dan direktori 5 Modul Sensor berbatas `1px` di kanan, dapat ditutup dengan `Escape`.
  3. **Tactile Vertical-Wipe Controls (`.ui-wipe-btn`)**: Efek sapuan isi warna dari bawah ke atas (`scaleY(0 -> 1)`) disertai mikro-pantulan isi (`uiBounceUp`) pada hover.
  4. **Editorial Slide-Out Drawer (`.editorial-drawer`)**: Panel geser samping dengan garis pembatas `1px`, indikator aktif tajam, dan *sticky footer* bergradasi.
  5. **Minimal Brand Preloader**: Transisi pembuka singkat crest + *rotating bar spinner* (dilewati otomatis saat `prefers-reduced-motion: reduce` atau kunjungan ulang dalam sesi yang sama).

---

## 4. Isolasi 3D, Aksesibilitas & Anti-Slop

- **Performa WebGL**: `pixelRatio <= 1.25`, batas frame `~50 fps` (Landing/Login) & `~30 fps` (Dashboard), pembersihan total `dispose()` saat unmount, serta fallback CSS grid bersih jika WebGL nonaktif.
- **Aksesibilitas**: Target sentuh minimum `44x44px` (`min-h-11`), tombol hanya-ikon wajib `aria-label`, seluruh overlay/drawer menutup dengan tombol `Escape`, cincin `:focus-visible` tegas, nol horizontal scroll dari `375px` hingga `1440px+`.
- **Kejujuran Copy**: Nol statistik karangan, nol em dash pada salinan UI, dan seluruh 5 Modul Keamanan (Threat OSINT, Phishing & Email, Malware & File Scan, Web Security Scan, OS Hardening Audit) tertaut langsung dan akurat.
