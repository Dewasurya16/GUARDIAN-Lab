# DESIGN.md - GUARDIANS Super App (v3.0 Humanist Editorial-Architectural Edition)

Panduan sistem desain resmi GUARDIANS Super App dengan pendekatan **Editorial-Arsitektural Taktil (Humanist / Architectural Tactile)**: tenang, matang, presisi, dan terinspirasi material fisik (kertas cetak, linen hangat, batu mineral, tanah liat bakar, dan besi mentah). Bebas warna neon, bebas gradasi sintetis, bebas glow, dan bebas bayangan tebal.

## 1. Produk, Audiens & Karakter Visual

- **Produk & Audiens**: Ruang operasi keamanan siber (SOC) instansi untuk analis (`soc_analyst`), administrator (`admin`), serta pemantauan manajemen eksekutif.
- **Personality**: **Taktil, Arsitektural, Bersahaja** (hierarki tipografi kontras tinggi ala studio arsitektur dan majalah cetak modern, pemisahan ruang dengan garis hairline 1px, serta aksen Terracotta tunggal yang hemat dan tegas).
- **3 Dials**:
  - `ENERGY`: **1 (Calm Architectural)** - Fokus mutlak pada keterbacaan data, kejelasan tindakan, dan ketenangan operasional tanpa kebisingan visual.
  - `RHYTHM`: **2 (Editorial Structured)** - Pembagian kolom editorial teratur dengan aturan garis tipis (`1px hairline`), spasi napas lega, dan angka `tabular-nums`.
  - `MOTION`: **1-2 (Functional Tactile Transitions)** - Transisi halus antar Light & Dark Mode (`220ms ease`), hover bersih pada border/warna tanpa efek glow, dan kepatuhan penuh pada `prefers-reduced-motion: reduce`.

---

## 2. Sistem Warna & Kontras WCAG AA (>= 4.5:1)

### Light Mode (Mineral Paper & Deep Forest - Editorial Minimalist)

| Token CSS | Nilai Hex | Peran & Rasio Kontras |
|---|---|---|
| `--bg-base` | `#F5F6F4` | Background utama (Cool Mineral White). |
| `--bg-surface` | `#FFFFFF` | Surface, kartu, navbar, dan modal (Pure White). |
| `--text-primary` | `#161817` | Teks utama & judul (Crisp Deep Charcoal, rasio ~17.9:1 di atas `#FFFFFF`). |
| `--text-secondary` | `#5F6662` | Teks sekunder, deskripsi & metadata (Muted Slate Gray, rasio ~5.8:1 di atas `#FFFFFF`). |
| `--border-hairline` | `#E0E3DF` | Garis pemisah 1px struktural halus tanpa bayangan tebal. |
| `--accent-primary` | `#1E4635` | Tombol utama (Primary CTA) & aksen aktif (Deep Forest Green). |
| `--accent-fg` | `#FFFFFF` | Teks di atas tombol utama (Pure White, rasio ~10.8:1 di atas `#1E4635`). |
| `--accent-hover` | `#153326` | Hover tombol utama (Darker Pine Green, rasio ~14.1:1 dengan `#FFFFFF`). |
| `--hover-neutral-bg` | `#ECEFE9` | Hover elemen netral / tombol sekunder dengan border `#E0E3DF`. |
| `--badge-bg` / `--badge-text` | `#E6ECE8` / `#1E4635` | Badge, tag & chip (rasio ~9.1:1). |

### Dark Mode (Raw Iron & Muted Terracotta - Mineral Charcoal)

| Token CSS | Nilai Hex | Peran & Rasio Kontras |
|---|---|---|
| `--bg-base` | `#141312` | Background utama (Raw Iron / Deep Mineral Charcoal). |
| `--bg-surface` | `#201E1C` | Surface, kartu, kontainer, header, dan sidebar (Dark Basalt / Warm Graphite). |
| `--text-primary` | `#EBE6DC` | Teks utama & judul (Warm Chalk / Raw Linen, rasio ~13.3:1 di atas `#201E1C`). |
| `--text-secondary` | `#91877A` | Teks sekunder & caption (Muted Warm Taupe, rasio ~4.65:1 di atas `#201E1C`). |
| `--border-hairline` | `#33302C` | Garis pemisah 1px struktural (Deep Hairline Bronze-Charcoal). |
| `--accent-primary` | `#B24F3F` | Aksen utama / CTA / tab aktif (Muted Terracotta / Earth Clay). |
| `--accent-fg` | `#FFFFFF` | Teks di atas tombol CTA (rasio ~5.15:1 di atas `#B24F3F`). |
| `--accent-hover` | `#C95F4F` | Warna hover aksen utama (Soft Warm Terracotta). |
| `--badge-bg` | `#2A2623` | Latar badge, tag tenang, dan permukaan sekunder. |

### Status Semantik Mineral (Nol Neon, WCAG AA >= 4.5:1)
- **Aman / Terverifikasi (Sage / Mineral Green)**: Light `#2D5A3D` di `#EDF2EC`, Dark `#98BD9F` di `#1B241E`.
- **Peringatan / Menunggu (Raw Ochre / Brass)**: Light `#7C5314` di `#F7F1E3`, Dark `#D8B376` di `#292319`.
- **Kritis / Bahaya (Oxide Crimson / Kiln Rust)**: Light `#8E2E22` di `#F8ECEA`, Dark `#E29A8E` di `#2B1C1A`.
- **Info / Netral (Warm Slate / Stone)**: Light `#4A443D` di `#EAE5DC`, Dark `#D4CEC4` di `#2A2623`.

---

## 3. Bentuk, Elevasi & Tipografi

1. **Presisi Radius Arsitektural**:
   - Input, tombol, dan tag: `rounded-md` (`6px`).
   - Kartu, panel, dan modal: `rounded-lg` (`8px`).
   - Hindari tombol berbentuk pil (`rounded-full`) agar struktur terasa tajam dan arsitektural; bentuk bulat penuh hanya untuk titik indikator status (`h-2 w-2`).
2. **Garis Pemisah, Bukan Bayangan**:
   - Semua pemisahan kartu, tabel, sidebar, dan header menggunakan `1px solid var(--border-hairline)`.
   - Tidak ada `box-shadow` tebal, tidak ada glow neon, dan tidak ada tumpukan glassmorphism.
3. **Tipografi & Aksesibilitas**:
   - Judul berjarak huruf rapat (`tracking-tight`), label/eyebrow berjarak huruf longgar (`tracking-[0.18em]` uppercase), dan seluruh angka metrik memakai `tabular-nums` + `.font-mono-data`.
   - Target sentuh minimum `44x44px` (`min-h-11`), navigasi keyboard penuh dengan cincin `:focus-visible` Terracotta, nol horizontal overflow, dan nol em dash pada copy UI.

---

## 4. Pengecualian: Viewport 3D Ringkasan (`/dashboard`)

Disetujui pemilik produk (2026-12-05) agar peta alur ancaman 3D terasa seperti layar taktis. Pengecualian ini **hanya berlaku di dalam viewport kanvas** `ThreatOrbitCanvas`. Kartu, tombol, teks, dan grafik di luarnya tetap mengikuti bagian 1 sampai 3.

- **Dials viewport**: `ENERGY 3 / MOTION 3`. Partikel, sapuan radar, dan gelombang kejut dari inti diperbolehkan.
- **Ikut tema**: palet viewport ada di `ORBIT_THEMES` (`src/components/command-center/flow-math.ts`). Kedua tema menampilkan layar taktis bercahaya dengan blending aditif dan bloom (`UnrealBloomPass`), terang naik sesuai severity sehingga glow paling kuat jatuh ke kasus kritis: mode gelap memakai latar `#0B0A09` dengan aksen Terracotta, sedangkan mode terang memakai layar konsol obsidian-zamrud `#07140F` dengan aksen hijau Emerald yang selaras dengan Deep Forest.
- **3D harus bermakna, alurnya 3 tahap, dibaca dari belakang ke depan**: (1) satu baris menara modul di belakang orbit, tinggi = jumlah scan, tutup = porsi scan tinggi dan kritis, sinar uplink di atasnya; (2) aliran partikel berekor ke inti hologram (fresnel + cincin giroskop), kepadatan dan warna dari data nyata; (3) kasus aktif mengorbit inti, cincin = modul sumber, tinggi titik = severity, busur = indikator sama. Label tahap 3D hanya di layar lebar; di HP KPI header yang menyebut tiga tahap.
- **Satu layar, tanpa scroll halaman di desktop**: header ringkas (judul, KPI alur 1 sampai 3, rentang, menu Mulai Scan), lalu viewport 3D dan panel grafik bertab (Status, Per Hari, Per Alat; tidak menduplikasi halaman Kasus dan Riwayat Scan yang sudah ada di navbar; klik titik kasus di peta mengganti panel dengan detail kasus) yang menggulir di dalam panelnya sendiri. Di HP keduanya bertumpuk.
- **Bahasa awam di dashboard**: tab Status terbuka lebih dulu, berisi kartu status (Aman, Perlu Perhatian, Bahaya) dan grafik yang masing-masing punya baris "Artinya:" dari data nyata (`plainSummary`). Pakai "pemeriksaan" untuk scan dan "tingkat bahaya" untuk severity di teks yang dibaca orang awam.
- **Analisis AI di tab Status**: kartu "Analisis AI" (ringkasan, yang perlu diperhatikan, maksimal 3 saran) dari `/api/dashboard/command/briefing`. Hanya angka agregat yang dikirim ke model, tanpa judul kasus atau indikator. Jawaban divalidasi skema; kalau AI gagal, kartu menampilkan pesan dan tombol Coba Lagi, kartu status dari data asli tetap ada. Selalu sebut nama model dan bahwa AI bisa keliru.
- **Perbandingan periode**: KPI header memberi lencana "naik N / turun N" terhadap periode sebelumnya yang sama panjang (berbahaya naik = merah, turun = hijau; jumlah pemeriksaan netral). Disembunyikan bila data terpotong batas baris.
- **Aksi ringkasan** di bawah kartu status: Unduh PDF (laporan resmi untuk pimpinan), Ke Telegram (hanya ke chat milik analis yang login), Dengarkan (Dian membacakan status lalu mendengarkan pertanyaan).
- **Overlay HUD**: permukaan `--bg-surface` 86% dengan teks `text-ink` dan `text-stone` (kontras mengikuti token tema), tombol `min-h-11`.
- **Gerak & aksesibilitas**: `prefers-reduced-motion` melewati intro dan memulai dalam keadaan dijeda. Kamera bisa diputar lewat keyboard (panah) dan `Escape` keluar dari fokus. Setiap kasus tetap bisa dicapai lewat daftar di samping viewport. Render berhenti saat viewport tidak terlihat atau tab tersembunyi.

---

## 5. Pengecualian: Kartu Autentikasi (`/login`)

Disetujui pemilik produk (2026-12-06): pendaftaran akun harus terasa lebih hidup dan tiga dimensi. Pengecualian ini **hanya berlaku di kartu autentikasi dan kanvas 3D latarnya**; halaman lain tetap mengikuti bagian 1 sampai 3.

- **Dials kartu**: `MOTION 3`. Warna, radius, garis hairline, dan larangan glow serta bayangan tebal tetap berlaku.
- **Kartu miring mengikuti pointer** (maksimal 5 derajat), hanya untuk mouse dan pena.
- **Tab Masuk/Daftar** memakai satu pelat aksen yang bergeser; panel masuk dengan putaran perspektif.
- **Daftar dua langkah** (Identitas, Data Akun) dengan indikator progres, supaya kartu muat di satu layar. Pindah langkah bergeser masuk dan memicu satu gelombang sonar dari inti 3D; fokus pindah ke judul langkah.
- **Inti 3D bereaksi pada form**: makin lengkap isian, makin cepat putaran dan makin lebar cincin (`charge` di `LusionStageCanvas`). Akun berhasil dibuat memicu tiga gelombang sonar dan centang yang tergambar.
- **Syarat kata sandi** ditampilkan sebagai daftar yang tercentang langsung saat diketik, bukan hanya pesan error saat kirim.
- **Gerak & aksesibilitas**: `prefers-reduced-motion` mematikan semua animasi kartu, kemiringan, dan jeda pengalihan; centang tetap tampil utuh. Panel simulasi lokal hanya tampil di tab Masuk.
