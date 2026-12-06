# LAPORAN RESMI AUDIT PERFORMA APLIKASI WEB (MULTI-DEVICE)

## GUARDIANS SUPER APP
### Evaluasi Efisiensi GPU/WebGL, Ukuran Bundle Client, Re-Render React, Payload API, dan Kinerja Basis Data

---

| Atribut Dokumen | Keterangan |
| :--- | :--- |
| **Judul Dokumen** | Laporan Resmi Audit Performa Aplikasi Web (Multi-Device) GUARDIANS Super App |
| **Kode Dokumen** | `DOC-GUARDIANS-PERF-2026-02` |
| **Versi Aplikasi** | `v0.1.0` (Branch `main` @ `cdb8176`, termasuk pembaruan working tree lokal) |
| **Tanggal Penyusunan** | 6 Desember 2026 |
| **Jenis Audit** | Audit Kode Statis & Arsitektur Runtime (*Read-Only Diagnostic*) |
| **Unit / Instansi** | `[ISI NAMA INSTANSI / UNIT DIKLAT]` |
| **Tim Auditor / Pengembang** | `[ISI NAMA TIM PENGEMBANG]` |
| **Klasifikasi Dokumen** | Terbatas / Internal Instansi |

---

## RINGKASAN EKSEKUTIF

Dokumen ini menyajikan hasil audit performa menyeluruh (*end-to-end*) terhadap kode sumber **GUARDIANS Super App** sebanyak **345 berkas TypeScript/TSX** (`92` berkas `"use client"` dan `253` berkas server/shared), berkas gaya global (`globals.css`), konfigurasi build (`next.config.ts`), aset statis (`public/`), serta skema migrasi basis data Supabase. Fokus utama audit adalah memastikan aplikasi berjalan **ringan, responsif, hemat memori (RAM), dan hemat baterai** pada seluruh kelas perangkat: ponsel Android/iOS spesifikasi rendah, laptop dengan GPU terintegrasi, hingga desktop layar resolusi tinggi (*HiDPI*).

Secara fondasi fungsional, kode sumber berada pada kondisi stabil dan terverifikasi (**0 galat TypeScript**, **0 galat ESLint**, serta **1.211 pengujian lulus** dari **106 berkas tes**). Sejumlah praktik baik juga telah diterapkan, antara lain tidak ada pemblokiran *webfont* eksternal (0 KB, memakai font sistem), aset folder `public/` sangat ramping (~4,5 KB), tidak ada kebocoran pustaka server ke bundle browser, serta pemrosesan PDF QR (`pdfjs-dist`) yang sudah berjalan secara dinamis di Web Worker.

Namun, audit menemukan **6 temuan Kritis (*Critical*)**, **7 temuan Tinggi (*High*)**, **7 temuan Menengah (*Medium*)**, dan **3 temuan Rendah (*Low*)** yang secara signifikan membebani perangkat berspesifikasi rendah dan jaringan seluler:

1. **Penumpukan 2 hingga 3 konteks WebGL aktif bersamaan** pada halaman dashboard dan perpindahan rute, tanpa deteksi kemampuan perangkat rendah (`hardwareConcurrency`, `deviceMemory`, `saveData`, `(pointer: coarse)`), serta 6 dari 8 kanvas Three.js belum memanggil `renderer.forceContextLoss()`.
2. **Forced synchronous layout reflow hingga 11 kali per frame (~660 kali/detik)** pada `ThreatOrbitCanvas` di `/dashboard`, disertai post-processing `UnrealBloomPass` dan mode `powerPreference: "high-performance"`.
3. **Re-render penuh halaman 959 baris di setiap piksel scroll** pada halaman beranda (`/`), serta **CPU vertex morphing + `computeVertexNormals()` pada 1.500 vertex setiap frame** di `LusionStageCanvas`.
4. **Penggabungan 6 modul workspace ke dalam satu chunk raksasa** (`app/dashboard/modules/[module]/page.js`, tercatat `11.333,5 KB` pada dev build), **0 penggunaan `React.memo`** di seluruh kode, serta bug pada `places-map.tsx` yang menghancurkan dan membuat ulang peta Leaflet pada setiap ketikan keyboard.
5. **Over-fetching blob JSONB mentah (`payload` + `result`)** sebanyak 200 hingga 500 baris pada `GET /api/modules/jobs` dan hingga 4.000 baris pada `/dashboard` akibat eksekusi ganda `loadCommandStats()`, ditambah `getCurrentAnalystSession()` yang belum di-memoize dengan `React.cache()`.
6. **Beban idle persisten lintas halaman**: pemuatan eager asisten Dian (`176 KB` kode sumber) termasuk bagi pengunjung belum login, `MutationObserver` pada seluruh `document.body`, 15 animasi SVG di bawah `filter: drop-shadow`, overlay `feTurbulence` penuh layar di `z-index: 60`, serta pemuatan loader WebGL 18.000 partikel pada setiap muat awal dan klik tautan.

Seluruh temuan dirangkum beserta peta jalan perbaikan terukur dalam **4 gelombang eksekusi (*Wave 1 s.d. Wave 4*)** pada Bab V.

---

## BAB I. PENDAHULUAN & METODOLOGI AUDIT

### 1.1 Latar Belakang
GUARDIANS Super App menggabungkan visualisasi 3D interaktif (Three.js), pemetaan geografis (Leaflet), pembacaan QR kamera/PDF secara real-time, asisten suara AI (Dian/Nara), serta panel forensik dengan data terstruktur berskala besar. Tanpa disiplin *code splitting*, pengendalian siklus hidup WebGL, isolasi re-render React, dan proyeksi payload API yang hemat, kombinasi teknologi tersebut dapat menyebabkan *frame drop*, suhu perangkat meningkat, konsumsi baterai tinggi, dan waktu tunggu lama pada perangkat non-flagship atau jaringan seluler terbatas.

### 1.2 Tujuan Audit
1. Mengidentifikasi seluruh titik kemacetan (*bottleneck*) nyata pada sisi GPU/WebGL, CPU utama (*main thread*), memori (RAM/VRAM), ukuran bundle JavaScript, dan bandwidth jaringan/database.
2. Menyediakan bukti teknis terverifikasi per berkas dan baris kode tanpa asumsi spekulatif.
3. Menyusun rencana optimasi bertahap yang meminimalkan risiko regresi fungsional dan dapat diverifikasi dengan tolok ukur nyata.

### 1.3 Ruang Lingkup & Empat Jalur Pemeriksaan
Audit dilakukan secara paralel pada empat dimensi utama:
1. **Jalur 1 (Konfigurasi, Root Layout, Aset & CSS Global)**: `next.config.ts`, `src/app/layout.tsx`, `src/components/layout/soc-shell.tsx`, `src/components/theme/`, `src/app/globals.css`, dan seluruh berkas di `public/`.
2. **Jalur 2 (3D WebGL, Loop `requestAnimationFrame`, & GPU CSS)**: seluruh 9 implementasi WebGL/Three.js, seluruh loop `requestAnimationFrame`, event listener frekuensi tinggi (`scroll`, `pointermove`, `mousemove`, `resize`, `MutationObserver`), `backdrop-blur`, `will-change`, dan animasi `@keyframes`.
3. **Jalur 3 (Ukuran Bundle Client, Batas `"use client"`, & Re-Render React)**: audit pustaka pihak ketiga (`three`, `jspdf`, `pdfjs-dist`, `leaflet`, `jsqr`, `tldts`, `@supabase/ssr`), ukuran komponen client terbesar, komposisi `.next/static/chunks`, serta jalur re-render input/interaksi.
4. **Jalur 4 (API, Payload Database, Waterfall SSR, Polling & Caching)**: seluruh endpoint `src/app/api/**`, repositori `src/features/**`, skema migrasi `supabase/migrations/**`, interval polling client, dan header `Cache-Control`.

---

## BAB II. PETA BEBAN PERFORMA & DATA KUANTITATIF BASELINE

### 2.1 Peta Akar Masalah Lintas Lapisan

```mermaid
flowchart TD
    DEV["Perangkat Pengguna<br/>(HP Low-End / Laptop iGPU / Desktop HiDPI)"] --> T1["1. Boot & Paint Global"]
    DEV --> T2["2. GPU & WebGL"]
    DEV --> T3["3. Bundle JS & Re-Render React"]
    DEV --> T4["4. Jaringan, Polling & Basis Data"]

    T1 --> F1["GUARDIAN_LOADER_SCRIPT: WebGL 5,5k-18k partikel blokir LCP & tiap navigasi"]
    T1 --> F2["globals.css: Overlay fixed full-screen SVG feTurbulence aktif default"]

    T2 --> F3["2-3 WebGL context berjalan bersamaan (SocShell + Modul + Loader)"]
    T2 --> F4["ThreatOrbitCanvas: 11 forced reflow/frame + UnrealBloom + high-performance"]
    T2 --> F5["LusionStageCanvas: CPU morph 1.500 vertex + computeVertexNormals tiap frame"]
    T2 --> F6["NaraCharacter: 15 animasi SVG + drop-shadow + body MutationObserver"]

    T3 --> F7["ModuleWorkspaceClient: import statis 6 modul (11,33 MB dev chunk)"]
    T3 --> F8["AiAssistant 176 KB dimuat eager di / (belum login) & semua /dashboard"]
    T3 --> F9["0 React.memo: ketik input -> re-render 2.090 baris & destroy-recreate Leaflet"]
    T3 --> F10["Landing scroll: setScrollY/setScrollProgress re-render 959 baris tiap piksel"]

    T4 --> F11["GET /api/modules/jobs kirim payload+result JSONB utuh utk 200-500 baris"]
    T4 --> F12["/dashboard jalankan loadCommandStats() 2x (hingga 4.000 baris JSONB)"]
    T4 --> F13["getCurrentAnalystSession() tanpa React.cache(): 10-14 auth round-trip/halaman"]
    T4 --> F14["TTS WAV 116 KB/frasa no-store + fetch QR history mati + audit search tanpa debounce"]
```

### 2.2 Matriks Inventaris Implementasi WebGL & Three.js (9 Modul)

Hasil pemindaian menemukan **9 implementasi WebGL/Three.js** (`8` aktif pada rute dan `1` berkas mati `cyber-shield-canvas.tsx`), ditambah `1` konteks probe deteksi WebGL yang tidak dilepas di `threat-viewport.tsx:50-53`. **0 dari 9** memiliki gerbang deteksi perangkat spesifikasi rendah, dan **0 dari 9** benar-benar menghentikan penjadwalan `requestAnimationFrame` saat tab tersembunyi atau dijeda.

| Komponen & Berkas | Rute Pemasangan | Import | DPR Cap | AA & PowerPref | Beban Utama Per Frame | IO / `hidden` | `forceContextLoss()` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| `ThreatOrbitCanvas`<br>`src/components/command-center/threat-orbit-canvas.tsx` | `/dashboard` | Statis | `min(dpr, 1.5)` | `aa: true`, **`high-performance`** | `EffectComposer` + **`UnrealBloomPass`** + 4 shader GLSL + **11 forced reflow/frame** + 60fps tanpa batas | IO Ya; `hidden` Ya (RAF tetap berputar; `idle` bocor di L1158) | Ya |
| `LusionStageCanvas`<br>`src/components/three/lusion-stage-canvas.tsx` | `/`, `/login`, `/login/lupa-sandi`, `/login/atur-sandi` | Statis | `min(dpr, 1.25)` | `aa: dpr<1.25`, `default` | **CPU morph 1.500 vertex + `computeVertexNormals()`** + **6 lampu** + `clearcoat` + 11.264 tris + `matchMedia()` tiap frame | **Tidak ada IO**; `hidden` Ya (RAF tetap berputar) | **Tidak** |
| `DashboardAmbientCanvas`<br>`src/components/three/dashboard-ambient-canvas.tsx` | **Seluruh `/dashboard/**`** (`SocShell:207`) | Statis | `1` | `aa: false`, `low-power` | Grid 54x34 + 2 torus + 130 partikel (~30fps) + `matchMedia()` tiap frame | **Tidak ada IO**; `hidden` Ya (RAF tetap berputar) | **Tidak** |
| `GUARDIAN_LOADER_SCRIPT`<br>`src/components/theme/guardian-loader-script.ts` | Global boot (`layout.tsx:45`) + **tiap klik tautan internal** | Inline HTML | **`min(dpr, 2)`** | `aa: false`, raw WebGL | **5.500-18.000 partikel digambar 2x/frame (11k-36k sprite/frame)** + sync 2D `getImageData` + 60fps | **Tidak ada `hidden`**; **Tidak ada IO** | Ya (`WEBGL_lose_context`) |
| `OsHardeningShieldCanvas`<br>`src/components/three/os-hardening-shield-canvas.tsx` | `/dashboard/modules/os-hardening` (terbawa ke semua `[module]`) | Statis | `min(dpr, 1.25)` | `aa: true`, `default` | 4 lampu + `MeshPhysicalMaterial` (`clearcoat`) + 8 `MeshStandardMaterial` + 4 torus (~45fps) | **Tidak ada IO**; `hidden` Ya | **Tidak** |
| `QrDissectionCanvas`<br>`src/components/three/qr-dissection-canvas.tsx` | `/dashboard/qr-phising` | Dinamis (`ssr: false`) | `min(dpr, 1.5)` | `aa: true`, `low-power` | 441 `InstancedMesh` kubus (update matriks + warna GPU tiap frame ~41fps) + 150 partikel | IO Ya; `hidden` Ya (RAF tetap berputar) | Ya |
| `ModuleVisualStageCanvas`<br>`src/components/three/module-visual-stage-canvas.tsx` | `/dashboard/modules/{osint,phishing,web-security,data-breach}` | Dinamis (`ssr: false`) | `min(dpr, 1.35)` | `aa: true`, `low-power` | Mesh varian + 3 torus + 64 partikel (~41fps) + `matchMedia()` tiap frame | **Tidak ada IO**; `hidden` Ya | **Tidak** |
| `MalwareScannerCanvas`<br>`src/components/three/malware-scanner-canvas.tsx` | `/dashboard/modules/malware-scan` (terbawa ke semua `[module]`) | Statis | `min(dpr, 1.25)` | `aa: true`, `low-power` | Oktahedron + Ikosahedron + 3 torus + 72 shard (~41fps) + `matchMedia()` tiap frame | **Tidak ada IO**; `hidden` Ya | **Tidak** |
| `CyberShieldCanvas`<br>`src/components/three/cyber-shield-canvas.tsx` | **Tidak dipakai (0 importer)** | Mati | `min(dpr, 1.25)` | `aa: true`, **`high-performance`** | Berkas tidak terpakai (418 baris) | **Tidak ada IO**; `hidden` Ya | **Tidak** |

### 2.3 Top 10 Komponen `"use client"` Terbesar & Pemanfaatan Memoization

Di seluruh 92 berkas `"use client"`, ditemukan **0 penggunaan `React.memo`**, **0 penggunaan list virtualization**, dan hanya **2 berkas yang memakai `next/dynamic`**.

| Peringkat | Berkas Komponen Client | Baris | Ukuran | `useState` | `useMemo` | `React.memo` | Dampak Performa Utama |
| :---: | :--- | ---: | ---: | ---: | ---: | ---: | :--- |
| 1 | `src/app/dashboard/modules/[module]/web-security-panels.tsx` | 2.090 | 88,8 KB | 8 | 0 | 0 | 21 loop `.map()`, ikut re-render saat pengguna mengetik URL/indikator di induk |
| 2 | `src/components/command-center/threat-orbit-canvas.tsx` | 1.327 | 56,7 KB | 3 | 0 | 0 | Import statis `three` + `EffectComposer` + `UnrealBloomPass` |
| 3 | `src/app/dashboard/modules/[module]/os-hardening-report-panel.tsx` | 1.266 | 53,6 KB | 6 | 0 | 0 | Import statis `official-pdf.ts` (60,3 KB / 1.703 baris) |
| 4 | `src/app/dashboard/modules/[module]/identity-workspace.tsx` | 1.169 | 46,8 KB | 17 | 0 | 0 | `layoutIdentityGraph` tanpa `useMemo`, memicu teardown peta Leaflet tiap ketikan |
| 5 | `src/app/dashboard/modules/[module]/phishing-workspace.tsx` | 1.128 | 47,2 KB | 18 | 0 | 0 | Import statis `official-pdf.ts`, input & panel hasil berada dalam 1 komponen |
| 6 | `src/components/three/lusion-stage-canvas.tsx` | 986 | 34,6 KB | 2 | 0 | 0 | Import statis `three` di `/` dan `/login*`, CPU vertex morph |
| 7 | `src/components/assistant/ai-assistant.tsx` | 967 | 60,1 KB | 22 | 0 | 0 | Dimuat eager di `/` & semua `/dashboard/**`, `MutationObserver` di `document.body` |
| 8 | `src/components/landing/lusion-guardians-landing.tsx` | 959 | 39,6 KB | 7 | 0 | 0 | Seluruh halaman `/` adalah `"use client"`, re-render tiap piksel scroll |
| 9 | `src/app/dashboard/modules/[module]/scan-result-cards.tsx` | 941 | 35,3 KB | 2 | 0 | 0 | Import statis di `ModuleWorkspaceClient` & `MalwareWorkspace` |
| 10 | `src/app/dashboard/modules/[module]/web-security-workspace.tsx` | 899 | 37,3 KB | 14 | 0 | 0 | Menyimpan state form bersama `WebsiteVulnerabilityPanel` (2.090 baris) |

### 2.4 Komposisi Ukuran Chunk Client & Aset Runtime Terukur

*Catatan: Angka chunk di bawah berasal dari berkas `.next/static/chunks` hasil build pengembangan (belum diminifikasi & menyertakan source map), digunakan untuk membandingkan proporsi beban antarrute secara objektif.*

| Artefak / Chunk Terukur | Ukuran Terukur | Penyebab Utama |
| :--- | ---: | :--- |
| `app/dashboard/modules/[module]/page.js` (dev chunk) | **11.333,5 KB** | `ModuleWorkspaceClient` meng-import statis 6 modul + 2 Three.js canvas + `official-pdf.ts` + `leaflet.css` |
| `app/login/atur-sandi/page.js` & `lupa-sandi/page.js` (dev chunk) | **10.150,1 KB / 10.104,1 KB** | Import statis `LusionStageCanvas` (Three.js) + `@supabase/ssr` |
| `app/page.js` (dev chunk) | **8.471,1 KB** | Import statis `LusionStageCanvas` + `LusionGuardiansLanding` + `AiAssistant` (176 KB src) |
| `app/dashboard/layout.js` (dev chunk) | **8.237,7 KB** | Import statis `DashboardAmbientCanvas` (Three.js) + `AiAssistant` di setiap rute dashboard |
| `app/dashboard/page.js` (dev chunk) | **7.918,9 KB** | Import statis `ThreatOrbitCanvas` (Three.js + Postprocessing Bloom) |
| `app/login/page.js` (dev chunk) | **7.467,8 KB** | Import statis `LusionStageCanvas` (Three.js) |
| `.data/assistant/voice/*.wav` (24 frasa bersama) | **2.784,0 KB** | Audio WAV tidak terkompresi (rata-rata **116 KB/frasa**, rentang 47-178 KB) dengan `no-store` |
| `.data/sim-store.json` (175 job demo/minimal) | **752,0 KB** | Penyimpanan payload + result JSONB penuh (data breach produksi dapat mencapai 200 KB-2+ MB per 1 baris) |
| `public/brand/*` (7 aset logo & favicon) | **4,5 KB** | Sangat optimal (SVG 0,2-0,4 KB, PNG email 2,4 KB) |

---

## BAB III. RINCIAN TEMUAN AUDIT BERDASARKAN TINGKAT KEPARAHAN

### 3.1 Temuan Kritis (*Critical*)

#### C1. `ThreatOrbitCanvas`: Forced Reflow 11x/Frame, Post-Processing Berat, GPU Diskrit, dan Jalur Pause Bocor
- **Lokasi**: `src/components/command-center/threat-orbit-canvas.tsx` (L337-L364, L828-L835, L925-L1162), `src/components/command-center/threat-viewport.tsx` (L17-L18, L50-L53)
- **Akar Masalah**:
  1. Fungsi `placeLabel()` (L925-L938) dipanggil hingga **11 kali per frame** (3 label tahap, hingga 7 label menara, 1 label kasus) tanpa batas FPS. Setiap pemanggilan menulis style (`opacity`, `transform`, `textContent`) lalu membaca geometri layout (`mount.clientHeight`, `element.offsetWidth`, `mount.clientWidth`), memicu hingga **660 forced layout reflow per detik**.
  2. Renderer memakai `powerPreference: "high-performance"` (memaksa aktivasi discrete GPU pada laptop dual-GPU sehingga boros baterai), `antialias: true`, dan `EffectComposer` + `UnrealBloomPass` (5-mip Gaussian blur di mode gelap) tanpa adaptasi perangkat mobile/low-end.
  3. Sebanyak 5 elemen HUD di `threat-viewport.tsx:18` memakai `backdrop-blur-[2px]` langsung di atas kanvas WebGL 60fps; kelas arbitrary ini lolos dari aturan penetralan `.backdrop-blur-xs..xl` di `globals.css:724-731`.
  4. Baris `if (idle) return;` diletakkan pada **L1158**, setelah seluruh loop 800 partikel stream, 80 partikel emisi, alokasi ratusan array sementara, 2x `scene.updateMatrixWorld()`, raycasting, upload buffer GPU (`needsUpdate = true`), dan 11 reflow label sudah selesai dieksekusi.
  5. Probe deteksi dukungan WebGL (`threat-viewport.tsx:50-53`) membuat konteks WebGL buangan tanpa melepaskannya dengan `WEBGL_lose_context`.
- **Dampak**: Panas berlebih dan penurunan FPS parah pada halaman utama `/dashboard` di HP dan laptop GPU terintegrasi, bahkan saat animasi dijeda atau mode *reduced-motion* aktif.

#### C2. Penumpukan 2 hingga 3 WebGL Context Bersamaan + Import Statis Three.js di Shell + Loader 18.000 Partikel
- **Lokasi**: `src/components/layout/soc-shell.tsx` (L9, L207), `src/components/three/dashboard-ambient-canvas.tsx` (L97-L304), `src/components/theme/guardian-loader-script.ts` (L100-L180), `src/components/layout/navigation-progress.tsx` (L42-L50), `src/app/layout.tsx` (L45)
- **Akar Masalah**:
  1. `SocShell` meng-import secara statis dan merender `<DashboardAmbientCanvas>` pada **setiap rute `/dashboard/**`**, termasuk halaman berbasis tabel (`/riwayat`, `/kasus`, `/audit-logs`, `/users`, `/telegram`, `/mcp`). Hal ini memaksa pustaka `three` masuk ke `app/dashboard/layout.js` dan menciptakan **2 konteks WebGL bersamaan** di `/dashboard`, `/dashboard/qr-phising`, dan seluruh halaman modul.
  2. Pada **setiap muat awal halaman dan setiap klik tautan internal**, `GUARDIAN_LOADER_SCRIPT` membuat **konteks WebGL ke-3** secara penuh layar pada `dpr <= 2`, memindai piksel via 2D `getImageData`, lalu menggambar **5.500 hingga 18.000 partikel sebanyak dua kali per frame (11.000-36.000 point sprite/frame)** dengan fragment `discard`. Layar tertutup penuh selama 310-610 ms (catch-up + settle), menghambat *Largest Contentful Paint* (LCP) dan berebut CPU/GPU dengan hidrasi React.
  3. Enam dari delapan kanvas Three.js tidak memanggil `renderer.forceContextLoss()` saat unmount, sehingga navigasi cepat lintas modul di browser mobile (batas 8-16 WebGL context) berisiko memicu `webglcontextlost`.
- **Dampak**: Waktu muat awal melambat, transisi halaman terasa berat, konsumsi memori GPU berlipat, dan rawan blank/hilang konteks WebGL di Safari iOS / Chrome Android.

#### C3. `LusionStageCanvas` & `LusionGuardiansLanding`: CPU Vertex Morphing Setiap Frame + Re-Render 959 Baris Tiap Piksel Scroll
- **Lokasi**: `src/components/three/lusion-stage-canvas.tsx` (L257-L426, L749-L915), `src/components/landing/lusion-guardians-landing.tsx` (L208-L276), `src/components/landing/scroll-reveal.tsx` (L74-L84)
- **Akar Masalah**:
  1. `LusionStageCanvas` (di-import statis di `/`, `/login`, `/login/lupa-sandi`, `/login/atur-sandi`) memodifikasi **1.500 vertex** `IcosahedronGeometry(1.04, 4)` pada CPU lalu memanggil `fluidGeo.computeVertexNormals()` **setiap frame (~50fps)**, ditambah 6 lampu simultan (3 `PointLight`), `MeshPhysicalMaterial` (`clearcoat`), 11.264 segitiga torus, 24 panggilan `curve.getPointAt()`, `matchMedia()` per frame, serta lerp 60+ material secara terus-menerus.
  2. `LusionGuardiansLanding` (959 baris `"use client"`) memanggil `setScrollY(y)` dan `setScrollProgress(...)` langsung di dalam event `scroll`, memicu re-render penuh pohon DOM beranda hingga 60-120 kali/detik bersamaan dengan loop WebGL.
  3. Sebanyak 15 komponen `ScrollReveal3D` ditambah wrapper hero mempertahankan `will-change: transform, opacity` secara permanen di memori tekstur GPU mobile bahkan setelah elemen tampil sepenuhnya.
- **Dampak**: Scroll patah-patah (*jank*) pada halaman depan (`/`) dan beban berat tidak perlu pada halaman autentikasi (`/login*`).

#### C4. Monolitik `ModuleWorkspaceClient` (6 Modul dalam 1 Chunk) & Bug Destroy/Recreate Peta Leaflet Tiap Ketikan
- **Lokasi**: `src/app/dashboard/modules/[module]/module-workspace-client.tsx` (L6-L12), `src/app/dashboard/modules/[module]/places-map.tsx` (L3, L37, L49, L62), `src/app/dashboard/modules/[module]/identity-workspace.tsx` (L160, L791)
- **Akar Masalah**:
  1. `ModuleWorkspaceClient` meng-import statis keenam workspace modul beserta 2 kanvas Three.js, `official-pdf.ts` (1.703 baris), dan `leaflet.css`. Pengunjung yang hanya membuka `/dashboard/modules/ss7` (*Coming Soon*) tetap mengunduh dan mem-parse lebih dari 10.000 baris kode modul lain.
  2. Pada `places-map.tsx:49`, `const places = report.nodes.filter(...)` menghasilkan referensi array baru pada setiap render yang masuk ke dependency `useEffect(..., [places])`. Akibatnya, **setiap ketikan 1 huruf pada kolom input `IdentityWorkspace` atau klik kartu lokasi** mengeksekusi `map.remove()` lalu membangun ulang seluruh instance Leaflet, memuat ulang tile peta OpenStreetMap, dan menghitung ulang `layoutIdentityGraph()` tanpa memoization.
- **Dampak**: Penggunaan kuota & waktu parse JS membengkak di seluruh modul, serta lag ekstrem + kedipan peta di modul OSINT Identitas.

#### C5. `GET /api/modules/jobs` Mengirim Blob JSONB `payload` & `result` Mentah untuk 200-500 Baris
- **Lokasi**: `src/app/api/modules/jobs/route.ts` (L20, L36-L53, L95, L113-L142), `src/app/dashboard/riwayat/riwayat-client.tsx` (L46, L96-L102, L187), `src/app/dashboard/riwayat/feature-history-section.tsx` (L24-L31)
- **Akar Masalah**:
  - Endpoint `GET /api/modules/jobs` mengambil kolom `payload` dan `result` penuh untuk hingga 200 baris (`500` baris bila filter `?severity=` aktif) lalu mengembalikannya utuh melalui `withSummaries()` (`{ ...row, summary }`).
  - Padahal tampilan `/dashboard/riwayat` hanya menggunakan field ringkas (`id`, `created_at`, `completed_at`, `caseId`, `caseCode`, `summary`), sementara detail hasil penuh sudah diambil terpisah saat baris diklik via `GET /api/modules/jobs/[id]`.
  - Satu baris Data Breach dapat berisi hingga 5.000 temuan (200 KB hingga 2+ MB), sementara Web Security / OS Hardening / Identity OSINT mencapai 20-80+ KB per baris. Di lingkungan produksi, 200 baris riwayat dapat membengkak menjadi **5-50+ MB JSON per satu permintaan**.
- **Dampak**: Pengunduhan sangat lambat di jaringan seluler, main thread membeku saat `JSON.parse()`, dan kebocoran penggunaan RAM di state React.

#### C6. Eksekusi Ganda `loadCommandStats()` di `/dashboard` & `getCurrentAnalystSession()` Tanpa `React.cache()`
- **Lokasi**: `src/features/command-center/load-stats.ts` (L10, L35-L69), `src/app/api/dashboard/command/route.ts` (L30), `src/app/api/dashboard/command/briefing/route.ts` (L35), `src/lib/auth/session.ts` (L58-L94), serta 6 berkas `page.tsx` di `src/app/dashboard/`
- **Akar Masalah**:
  1. Membuka `/dashboard` (atau menekan tombol 7h/14h/30h) memicu dua panggilan berurutan: `/api/dashboard/command` dan `/api/dashboard/command/briefing`. Keduanya menjalankan `loadCommandStats()` secara terpisah yang menarik hingga **2.000 baris `scan_jobs` lengkap JSONB** (total hingga **4.000 baris JSONB per kunjungan**), bahkan ketika briefing AI sudah ada di cache.
  2. `getCurrentAnalystSession()` melakukan 2 panggilan jaringan eksternal berurutan ke Supabase (`auth.getUser()` lalu query `user_profiles`) dan tidak dibungkus `React.cache()`. Enam halaman dashboard memanggilnya dua kali dalam 1 siklus render (Layout + Page), ditambah panggilan ulang pada tiap client API fetch, menghasilkan **10 hingga 14 round-trip autentikasi** per muatan halaman dingin.
- **Dampak**: Latensi tinggi (TTFB & waktu tampil data) pada setiap perpindahan halaman dashboard, terutama saat koneksi ke Supabase memiliki latensi seluler.

---

### 3.2 Temuan Tinggi (*High*)

#### H1. `AiAssistant` (Dian) Eager `176 KB` + `document.body` `MutationObserver` + 15 Animasi SVG `drop-shadow` + Typo Queue QR
- **Lokasi**: `src/app/page.tsx` (L2, L11), `src/components/layout/soc-shell.tsx` (L11, L313), `src/components/assistant/ai-assistant.tsx` (L196, L484-L510, L772-L836, L963), `src/components/assistant/nara/nara-character.tsx` (L36-L118, L353-L429), `src/features/assistant/dian-speech.ts` (L210)
- **Bukti**:
  1. Total **26 berkas (~176 KB kode sumber)** dimuat secara eager di `/` (termasuk saat `signedIn={false}`) dan seluruh halaman dashboard meski asisten tidak pernah dibuka.
  2. `NaraCharacter` menjalankan **15 animasi CSS tak terbatas** di dalam SVG berukuran 6,2 KB yang dibungkus `drop-shadow(...)`, memaksa rasterisasi & blur SVG terus-menerus pada 60fps. Selain itu, timer idle 6-12 detik memanggil `el.getBoundingClientRect()` (forced reflow) dan mengubah DOM SVG, yang memicu **`MutationObserver` pada `document.body`** milik `AiAssistant` sendiri setiap 6-12 detik meski halaman diam.
  3. Polling `/api/cases?status=open&limit=100` dijalankan ulang setiap `visibilitychange` tanpa jeda/cooldown; polling `watchJob()` tidak berhenti saat `document.hidden`; `/api/assistant/voice` dipanggil `no-store` di tiap muat halaman.
  4. **Temuan bug fungsional terkait performa**: `src/features/assistant/dian-speech.ts:210` menggunakan query `queue=guardians-qr-phishing` (dua huruf `h`), sedangkan konstanta sebenarnya di `src/features/qr-phishing/types.ts:3` adalah `QR_HISTORY_QUEUE = "guardians-qr-phising"` (satu `h`), menyebabkan query DB yang selalu mengembalikan array kosong.

#### H2. Overlay Full-Screen SVG `feTurbulence` Aktif Default di Semua Perangkat
- **Lokasi**: `src/app/globals.css` (L290-L307), `src/app/layout.tsx` (L27)
- **Bukti**: Atribut `data-texture="on"` aktif secara baku dan merender `body::before` (`position: fixed; inset: 0; z-index: 60`) berisi filter SVG `<feTurbulence type="fractalNoise" numOctaves="2">` berulang menutupi seluruh layar. Lapisan transparan di atas WebGL dan area gulir ini menambah beban compositing GPU pada setiap frame.

#### H3. Kaskade Re-Render pada Workspace Monolitik (0 `React.memo`)
- **Lokasi**: `web-security-workspace.tsx` + `web-security-panels.tsx` (2.090 baris), `command-client.tsx`, `phishing-workspace.tsx` (1.128 baris), `os-hardening-workspace.tsx` (861 baris), `malware-workspace.tsx` (753 baris)
- **Bukti**: State input formulir dan hover disimpan di komponen induk yang merender langsung panel laporan ribuan baris serta kanvas 3D tanpa `React.memo`. Setiap penekanan tombol keyboard atau hover grafik memicu rekonsiliasi ulang seluruh subtree laporan.

#### H4. Import Statis Pustaka Berat yang Hanya Dibutuhkan Saat Aksi Tertentu
- **`official-pdf.ts` (60,3 KB / 1.703 baris)**: Di-import statis pada 4 berkas (`malware-workspace.tsx:27`, `os-hardening-report-panel.tsx:12`, `phishing-workspace.tsx:30`, `qr-report.tsx:11`), padahal `summary-actions.tsx:38` sudah memakai `await import(...)` saat tombol cetak diklik.
- **`jsqr` (273 KB pkg) & `tldts` (2,91 MB pkg / Public Suffix List)**: Di-import statis pada jalur `/dashboard/qr-phising` (`decode-qr.ts:1`, `lookalike.ts:1`, `link-anatomy.ts:1`) sehingga ikut dimuat sebelum pengguna memindai QR.
- **`leaflet/dist/leaflet.css`**: Di-import statis di `places-map.tsx:3` sehingga ikut terbawa ke seluruh modul `/dashboard/modules/[module]`.
- **`@supabase/ssr`**: Di-import statis pada `forgot-password-form.tsx:5`.

#### H5. Animasi CSS Non-Composited (`top`, `left`, `width`) Berjalan Terus-Menerus
- **Lokasi**: `src/app/dashboard/qr-phising/qr.module.css` (L47-L56, L125-L132, L147-L166), `src/app/globals.css` (L1015-L1032)
- **Bukti**: `@keyframes travel` (`.hero::after` berjalan selamanya dengan `left: -40% -> 100%`), `@keyframes sweep` (`.scanline` menganimasikan `top` + `box-shadow` di atas video kamera), `@keyframes slide` (`left: 0 -> 60%`), dan `@keyframes nav-progress-indeterminate` (`width: 14% -> 56% -> 82%`). Animasi properti layout tersebut memaksa *Layout + Paint* pada main thread di setiap frame, bukan *Composite* GPU (`transform`).

#### H6. Audio TTS WAV Tanpa Kompresi (~116 KB/Frasa) dengan `Cache-Control: no-store`
- **Lokasi**: `src/app/api/assistant/speech/route.ts` (L62), `src/lib/ai/aivene.ts` (L80), `src/components/assistant/ai-assistant.tsx` (L747)
- **Bukti**: 24 frasa pendek di `.data/assistant/voice/` berukuran 2,78 MB (rata-rata 116 KB per frasa). Aktivasi suara menjalankan `warmSpeech(THINKING_FILLERS)` (~550-700 KB WAV), dan metode `POST` + `no-store` membuat browser tidak dapat menyimpan cache frasa statis lintas reload.

#### H7. Pencarian `AuditLogsClient` Tanpa Debounce/Abort, Fetch Riwayat QR Mati, & Risiko URI Limit Kasus
- **`audit-logs-client.tsx:23-53` & `soc-workspace/repository.ts:67`**: Setiap ketikan huruf langsung menembak `/api/audit-logs` tanpa debounce dan tanpa `AbortController` (15 huruf = 15 request paralel / 45 round-trip Supabase + risiko *race condition*), serta memakai `select("*")` yang menarik kolom `metadata` JSONB tak ditampilkan.
- **`use-qr-scan.ts:52-88, 245` & `qr-view.tsx:25`**: `useQrScan` masih menarik `GET /api/modules/jobs?queue=guardians-qr-phising&limit=20` pada setiap mount dan seusai pemindaian, padahal komponen `<QrHistory>` sudah dihapus dari tampilan.
- **`cases/repository.ts:127-175`**: Daftar kasus analis menyisipkan hingga 1.000 UUID ke parameter `.or(...)` (berisiko HTTP 414 PostgREST), detail kasus `get(id)` menarik `audit_logs` dan `scan_jobs` tanpa `.limit()`, dan `loadCommandStats()` menjalankan `repo.list` secara sekuensial setelah `Promise.all`.

---

### 3.3 Temuan Menengah (*Medium*)

| Kode | Area Temuan | Lokasi Utama | Ringkasan Teknis & Akar Masalah |
| :---: | :--- | :--- | :--- |
| **M1** | Alokasi kanvas QR tiap 300 ms & tanpa cek `document.hidden` | `use-qr-camera.ts:65-71`, `decode-qr.ts:58-81` | Tiap 300 ms membuat elemen `<canvas>` baru hingga 900x900 (~3,2 MB RGBA / ~10 MB/dtk GC churn) dan tetap aktif saat tab tersembunyi. |
| **M2** | Konteks `ThemeProvider` tidak di-memoize | `theme-provider.tsx:211-215, 419-432` | Nilai literal objek di `ThemeContext.Provider` menyebabkan semua consumer `useTheme()` re-render 2x setiap kali toast tema muncul dan menutup. |
| **M3** | Listener `pointermove` & `resize` tanpa throttle / `{ passive: true }` | 6 kanvas 3D, `login-3d-shell.tsx:193`, `guardian-loader-script.ts:148` | Pemanggilan `getBoundingClientRect()` di setiap gerak kursor serta `renderer.setSize()` + `render()` sinkron tanpa throttle saat ukuran layar berubah. |
| **M4** | 95 selector `[class*="..."]` & sisa `backdrop-blur` | `globals.css:386-938`, `ai-assistant.tsx:912`, `dian-menu.tsx:34`, `dian-note.tsx:37` | 95 selector substring attribute meningkatkan biaya *Recalculate Style*; `.backdrop-blur` polos pada panel Dian masih aktif. |
| **M5** | `SpeechBubble` setState 60fps & `readFileSync` sinkron | `speech-bubble.tsx:19-40`, `download-agent/route.ts:48-49` | `SpeechBubble` memicu `setState` + `scrollHeight` di 60fps meski teks berubah ~26Hz; endpoint metadata agen menjalankan `readFileSync` + SHA-256 sinkron pada event loop tanpa cache. |
| **M6** | Indeks DB belum lengkap & query terbuang di `/dashboard` | `dashboard/page.tsx:62`, `0001_init_cybersec.sql:183-185` | `getOverviewMetrics()` menghitung `scansLast7Days` namun tidak digunakan; belum ada indeks `scan_jobs(created_at DESC)`, `(queue_name, created_at DESC)`, `(module, created_at DESC)`, dan `incidents(created_by, created_at DESC)`. |
| **M7** | Header cache aset `/brand/*` & refetch berulang `UserScopeFilter` | `next.config.ts:100-107`, `user-scope-filter.tsx:34`, `src/app/page.tsx:8` | Aset statis `/brand/*` belum diberi `Cache-Control` panjang; `UserScopeFilter` mengulang fetch `/api/admin/users` setiap navigasi; `/` dipaksa dinamis oleh pengecekan sesi server. |

---

### 3.4 Temuan Rendah (*Low*)

| Kode | Area Temuan | Lokasi Utama | Catatan |
| :---: | :--- | :--- | :--- |
| **L1** | 3 berkas client mati (0 importer) | `cyber-shield-canvas.tsx` (418L), `osint-workspace.tsx` (478L), `qr-history.tsx` | Aman dihapus untuk merampingkan repositori dan mencegah import tidak sengaja. |
| **L2** | 7 penggunaan `transition-all` | `lusion-guardians-landing.tsx:890`, `theme-toggle.tsx:165-183`, `malware-forensics-panel.tsx:683`, `phishing-workspace.tsx:871`, `web-security-panels.tsx:110` | Ganti ke properti spesifik (`transform`, `opacity`, `background-color`) agar tidak memantau seluruh properti CSS. |
| **L3** | Cleanup timer minor & `prefers-reduced-motion` | `nara-character.tsx:53`, `malware-forensics-panel.tsx:73`, `web-security-panels.tsx:80`, `globals.css:1164-1429` | Timer `greetPointer` belum dibersihkan saat unmount; interval progres scan tetap berjalan di tahap akhir; `will-change` belum dibersihkan pada mode *reduced motion*. |

---

## BAB IV. ASPEK YANG SUDAH OPTIMAL (*VERIFIED CLEAN*)

Untuk mencegah optimasi yang tidak tepat sasaran, audit juga memverifikasi komponen yang sudah bekerja secara optimal:

1. **Zero Pemblokiran Webfont**: Aplikasi sepenuhnya memanfaatkan font sistem dan monospace lokal (`globals.css:213,328`) tanpa permintaan jaringan Google Fonts maupun `@font-face` eksternal (0 KB beban jaringan).
2. **Aset Statis `public/` Sangat Ramping**: Seluruh 7 berkas aset brand hanya berukuran total **4,5 KB**, dan tidak terdapat gambar bitmap raksasa atau data URI base64 berat di dalam komponen `.tsx`.
3. **Batas Server vs Client Bersih**: Pustaka berat sisi server (`zod`, `bullmq`, `ioredis`, `ai`, `libphonenumber-js`, `@modelcontextprotocol/sdk`) terkonfirmasi **0 kali bocor** ke bundle runtime client (seluruh referensi client hanya berupa `import type`).
4. **Dekoder PDF QR Sudah Optimal**: `pdfjs-dist` (`decode-pdf.ts:20-21`) telah dimuat secara dinamis (*on-demand*) dan dieksekusi menggunakan Web Worker.
5. **Penggunaan `<img>` Sudah Tepat**: Hanya terdapat 2 elemen `<img>` (pratinjau blob kamera lokal di `qr-capture.tsx:79` dan templat email HTML di `email/layout.ts:116`), sehingga tidak ada aset halaman yang kehilangan optimasi gambar.
6. **Kompresi HTTP & Kesadaran Tab Dasar**: Kompresi gzip bawaan Next.js tetap aktif, seluruh 8 kanvas Three.js telah memeriksa `document.hidden` untuk menahan render, dan 0 *shadow map* mahal digunakan.

---

## BAB V. PETA JALAN REMEDIASI BERTAHAP (4 WAVE) & TARGET DAMPAK

### 5.1 Rencana Eksekusi Bertahap

| Gelombang | Fokus Utama | Daftar Aksi Konkret | Dampak Utama yang Diharapkan |
| :--- | :--- | :--- | :--- |
| **Wave 1**<br>*(GPU, 3D WebGL & Boot)* | Menghentikan *frame drop*, panas perangkat, dan blokir LCP | 1. Buat helper kapabilitas perangkat `src/lib/device-tier.ts` (`low` / `balanced` / `high`) + siklus `IntersectionObserver` & `visibilitychange` yang benar-benar membatalkan/melanjutkan RAF.<br>2. Perbaiki `ThreatOrbitCanvas` (cache lebar via `ResizeObserver` hapus 11 reflow/frame, pindahkan `if (idle) return` ke atas, turunkan `powerPreference`, matikan `UnrealBloomPass` di mobile/low-end & light mode, hapus `backdrop-blur-[2px]`, tutup probe context).<br>3. Hentikan penumpukan WebGL: matikan `DashboardAmbientCanvas` saat halaman sudah memiliki 3D stage dan di perangkat `low`/mobile (pakai `.tactical-grid-bg`), tambahkan `renderer.forceContextLoss()` di 6 kanvas, dan ganti `GUARDIAN_LOADER_SCRIPT` pada navigasi rute & perangkat ringan ke progress bar CSS ringan.<br>4. Optimalkan `LusionStageCanvas` (ringankan vertex morph & lampu di perangkat ringan, hapus `matchMedia()` per frame), default `data-texture="off"` di perangkat touch, ubah keyframes `top`/`left`/`width` ke `transform`, hapus permanent `will-change` pascareveal, dan hapus `drop-shadow` pada `NaraCharacter`. | Penurunan beban GPU **60-80%** di HP & laptop; eliminasi 660 reflow/detik di `/dashboard`; LCP dan transisi antarhalaman jauh lebih cepat; mencegah `webglcontextlost`. |
| **Wave 2**<br>*(Bundle JS & React Re-Render)* | Memangkas waktu unduh/parse JS dan menghilangkan lag ketikan/scroll | 1. `next/dynamic(..., { ssr: false })` untuk seluruh kanvas Three.js statis dan pemecahan `ModuleWorkspaceClient` per slug modul.<br>2. Lazy-load `AiAssistant` (Dian) di balik tombol launcher ringan (<2 KB), hindari pemuatan voice engine 176 KB bagi pengunjung `/` belum login, pindahkan `MutationObserver` dari `document.body`, dan perbaiki typo `guardians-qr-phising` di `dian-speech.ts`.<br>3. Dynamic import saat klik/aksi untuk `official-pdf.ts` (4 berkas), `jsqr`, `tldts`, `MapsPanel` (`leaflet.css`), dan `supabase-browser`.<br>4. Perbaiki hot-path re-render: `useMemo` di `places-map.tsx` & `identity-workspace.tsx`, ubah scroll `/` ke RAF + CSS var/ref tanpa `setState`, memoize `ThemeProvider`, pasang `React.memo` di panel laporan besar, serta tambahkan debounce + `AbortController` di `AuditLogsClient`. | Penurunan initial JS pada `/dashboard/modules/*`, `/`, dan `/login*` secara drastis; scroll beranda stabil 60fps; pengetikan di OSINT & Web Security bebas lag; peta Leaflet tidak lagi berkedip/reload. |
| **Wave 3**<br>*(Payload API, DB, Polling & Cache)* | Menghemat kuota jaringan, CPU parsing JSON, dan beban Supabase | 1. Rampingkan `GET /api/modules/jobs` agar proyeksi daftar tidak mengirim blob mentah `payload` & `result` (tetap penuh di `/api/modules/jobs/[id]`).<br>2. Tambah cache memori ber-TTL singkat (15-30 dtk, ter-scope per `days` & `ownerId` + invalidasi saat scan/kasus baru) pada `loadCommandStats()`, dan bungkus `getCurrentAnalystSession()` dengan `React.cache()`.<br>3. Hapus fetch riwayat mati di `useQrScan`, tambahkan cooldown `visibilitychange` + jeda `document.hidden` pada `watchJob` & `useQrCamera` (reuse 1 kanvas), cache metadata `download-agent` secara asinkron.<br>4. Hapus hitung `scansLast7Days` tak terpakai di `/dashboard/page.tsx`, atur `Cache-Control` `/brand/*` di `next.config.ts`, dan siapkan migrasi opsional `0008_perf_indexes.sql`. | Penghematan payload HTTP `/dashboard/riwayat` **90-98%** pada data produksi; pemotongan ~50% query `/dashboard` dan ~50% auth round-trip SSR; baterai & kuota seluler jauh lebih hemat. |
| **Wave 4**<br>*(Kebersihan Kode & Verifikasi Gate 2)* | Validasi regresi & bukti ukuran production build | 1. Hapus 3 berkas mati (`cyber-shield-canvas.tsx`, `osint-workspace.tsx`, `qr-history.tsx`) dan rapikan 7 `transition-all`.<br>2. Tambahkan unit test regresi untuk `device-tier`, strip payload `/api/modules/jobs`, cache `loadCommandStats`, dan koreksi `dian-speech` QR queue.<br>3. Verifikasi akhir: `pnpm run typecheck`, `pnpm run lint`, `pnpm test`, serta `pnpm run build` untuk memvalidasi ukuran bundle produksi per rute. | Nol regresi fungsional, seluruh 106+ berkas tes lulus, dan ukuran bundle produksi terukur secara akurat. |

### 5.2 Matriks Perilaku Adaptif Target per Kelas Perangkat

| Kelas Perangkat | Kriteria Deteksi (`device-tier.ts`) | Kebijakan Visual & Animasi Target |
| :--- | :--- | :--- |
| **Tier `low`** *(HP Low-End / Hemat Data / Reduced Motion)* | `prefers-reduced-motion: reduce`, atau `saveData === true`, atau `hardwareConcurrency <= 4` / `deviceMemory <= 4` pada layar sentuh `(pointer: coarse)` | Matikan `DashboardAmbientCanvas` (pakai grid CSS); nonaktifkan `UnrealBloomPass` & `data-texture`; batasi DPR = `1`; loader navigasi berupa bar CSS tipis; animasi idle SVG Dian dijeda. |
| **Tier `balanced`** *(Laptop Standar / iGPU / Mobile Menengah)* | Perangkat non-low dengan iGPU atau layar menengah | Maksimal 1 WebGL context aktif per halaman; `powerPreference: "low-power"` atau `"default"`; DPR dibatasi `1.25`; RAF benar-benar berhenti saat off-screen atau tab tersembunyi; `UnrealBloomPass` dimatikan pada mode terang. |
| **Tier `high`** *(Desktop / Workstation GPU Kuat)* | `hardwareConcurrency > 4`, pointer presisi `(pointer: fine)`, bukan *save-data* / *reduced-motion* | Visual 3D penuh dengan batas DPR optimal (`1.5`), tetap memakai `IntersectionObserver`, `visibilitychange` stop-RAF, dan zero forced reflow. |

---

## BAB VI. PENUTUP & REKOMENDASI TINDAK LANJUT

### 6.1 Kesimpulan
Hasil audit menunjukkan bahwa **GUARDIANS Super App** memiliki arsitektur keamanan, pengujian otomatis, dan fondasi aset yang sangat kuat, namun masih membawa sejumlah beban grafis, bundel JavaScript, re-render React, serta transfer payload JSONB yang terlalu berat untuk perangkat kelas menengah ke bawah dan jaringan seluler. Seluruh akar masalah telah terpetakan secara presisi sampai tingkat berkas dan baris kode.

### 6.2 Rekomendasi Tindak Lanjut
1. Prioritaskan eksekusi **Wave 1 dan Wave 2** segera untuk memperoleh lompatan responsivitas visual, kelancaran scroll/input, dan penghematan baterai terbesar bagi pengguna di semua perangkat.
2. Lanjutkan dengan **Wave 3** sebelum peluncuran data produksi skala besar agar pertumbuhan isi tabel `scan_jobs` dan `incidents` tidak memperlambat halaman `/dashboard` dan `/dashboard/riwayat`.
3. Terapkan berkas migrasi indeks basis data (`0008_perf_indexes.sql`) di Supabase SQL Editor bersamaan dengan perilisan Wave 3, serta dokumentasikan perbandingan hasil `pnpm run build` sebelum dan sesudah optimasi sebagai bukti peningkatan terukur.

---

*Disusun berdasarkan hasil audit statis langsung terhadap seluruh 345 berkas kode sumber, konfigurasi Next.js, skema migrasi Supabase, dan verifikasi baseline otomatis GUARDIANS Super App (`main` @ `cdb8176`, 6 Desember 2026).*
