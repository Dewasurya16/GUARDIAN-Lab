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
