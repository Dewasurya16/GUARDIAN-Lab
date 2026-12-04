# Nara — Asisten Suara AI (landing page & dashboard)

Tombol mikrofon 🎙 di pojok kanan bawah landing page dan seluruh dashboard. **Hanya mode suara**, hanya setelah login (tanpa sesi: ajakan masuk; API mengembalikan 401).

## Alur sesi
1. Klik **Aktifkan asisten suara** → Nara menyapa (salam dibuat AI dari kepribadian, memori, dan halaman saat ini).
2. Nara **terus mendengarkan**: setelah setiap balasan dibacakan, mikrofon otomatis aktif lagi; jeda hening/`no-speech`/`network` memulai ulang pendengaran. Mikrofon dijeda selama Nara berbicara agar suaranya sendiri tidak terdengar sebagai perintah.
3. Sesi berlanjut setelah navigasi (diumumkan "Anda sekarang di halaman …").
4. Sesi berakhir bila pengguna **berpamitan dengan suara** ("sampai jumpa", "cukup", "matikan asisten") atau **mengklik** tombol mikrofon lagi.

## Responses API
Server memanggil Aivene `POST {BASE_URL_AIVENE}/responses` (`src/lib/ai/aivene.ts` → `createAiveneResponse`, model `hosted/deepseek-v4.1-flash-1017`, `store:false`). Satu permintaan per ucapan berisi `instructions` (kepribadian + aturan + katalog), satu `input` berpagar (percakapan, memori, snapshot halaman), dan `tools` (aksi). Output `message` → teks yang dibacakan; `function_call` → aksi yang divalidasi server. Bila model hanya memanggil tool tanpa teks, server menyusun kalimat ringkas. Bila Aivene gagal: pencarian lokal (atau salam bawaan).

## Kepribadian
`src/features/assistant/persona.ts`: **Nara**, rekan analis SOC virtual — tenang, hangat, singkat, proaktif menawarkan langkah berikutnya, jujur bila data tidak ada, humor ringan, selalu meminta konfirmasi sebelum menjalankan analisis.

## Memori
- **Jangka pendek:** 12 giliran terakhir sesi ini (`sessionStorage`).
- **Jangka panjang:** fakta tentang analis (nama panggilan, preferensi, fokus kerja) di server `.data/assistant/memory.json`, dikunci dengan hash user id, maks. 30 fakta × 200 karakter. Disimpan lewat tool `remember`, dihapus lewat `forget` atau tombol **Lihat memori → Hapus semua memori** (`GET`/`DELETE /api/assistant/memory`).
- Pengaman memori: fakta harus berasal dari ucapan pengguna pada giliran itu (bukan teks halaman/hasil OSINT); ditolak bila memuat kata sandi/OTP/token/kunci, string panjang mirip rahasia, pola prompt injection, atau IP privat/domain internal. `forget` hanya berlaku bila pengguna mengucapkan lupakan/hapus. Memori dikirim ke model sebagai DATA berpagar `MEMORY-…`.

## MCP server

Selain aksi UI di bawah, Nara memakai **GUARDIAN MCP server** untuk menjalankan modul dan membaca data SOC langsung di server (cek domain, telusuri akun, daftar insiden, dll.). Rincian di [ai-assistant-mcp.md](ai-assistant-mcp.md).

## Aksi (function tools)
| Tool | Efek di browser |
|---|---|
| `navigate` | buka halaman/fitur (id dari katalog) |
| `open_feature` | buka fitur lain + isi formulir via `?assistant=1&…` |
| `fill_fields` | isi kolom halaman saat ini (dikte) |
| `run_feature` | usulkan tombol jalankan → **konfirmasi suara "ya"/"batal"** → tekan → kabari "Proses selesai" |
| `show_results` | daftar halaman relevan |
| `remember` / `forget` | ubah memori jangka panjang |
| `end_session` | tutup sesi (hanya bila ucapan berisi pamit/berhenti) |

| `press_control` | tekan tab/panel (langsung) atau tombol lain (setelah "ya") |
| `focus_field` | mulai mode dikte pada satu kolom |

## Input suara (mode dikte)
Selama sesi aktif, asisten menjadi **input aplikasi**: ucapan diketik langsung ke kolom aktif tanpa melalui AI (cepat, dan isi dikte tidak dikirim ke Aivene).
- Kolom aktif dipilih dengan **mengklik kolom**, mengucapkan **"pilih kolom email"** (dicocokkan lokal dengan label), atau oleh AI (`focus_field`, mis. "saya mau mengetik catatan").
- Format otomatis per jenis kolom (`src/features/assistant/spoken.ts`): email/URL/domain/username/hash tanpa spasi dan huruf kecil ("john et mail titik com" → `john@mail.com`); telepon menjadi angka ("nol delapan satu dua…"); teks bebas diberi huruf kapital; input satu baris diganti, textarea ditambahkan. Nilai pendek dibacakan ulang untuk verifikasi.
- Perintah dikte: "hapus" (kata terakhir), "kosongkan", "baris baru", "kolom berikutnya/sebelumnya", "selesai". Awali dengan **"Nara, …"** untuk memberi perintah tanpa keluar dari dikte; "jalankan" saja juga diteruskan ke asisten.
- Perintah lokal lain: "gulir ke bawah/atas", "kembali".
- Riwayat percakapan hanya mencatat "(mendikte ke kolom X)", bukan isi dikte.

## Tombol yang dapat ditekan dengan suara
- `data-assistant-action="run"` → tombol analisis (selalu konfirmasi "ya").
- Tab/panel (`role="tab"`, `aria-pressed`, `aria-expanded`, `data-assistant-action="ui"`) → langsung ditekan.
- Tombol lain yang terlihat → ditekan setelah "ya".
- **Tidak pernah**: label yang cocok `CONTROL_DENY_LABEL` (setujui, tolak, konfirmasi, hapus, logout/keluar, putuskan, cabut, nonaktifkan, reset, bayar, kata sandi) atau elemen di dalam `data-assistant="off"` (tombol keputusan & dialog HITL, logout, putuskan sesi Telegram). Klasifikasi dicek ulang di browser tepat sebelum menekan dan di server.

Bila pengguna berkata "jalankan/mulai" tetapi model lupa memanggil `run_feature`, server mengusulkan tombol jalankan **hanya jika tepat satu** yang aktif — konfirmasi "ya" tetap wajib.

## Pengaman lain
- Hanya tombol bertanda `data-assistant-action="run"` yang dapat ditekan; HITL, hapus, logout tidak pernah. Konfirmasi diperiksa di browser, bukan oleh AI. Run tidak diusulkan bila asisten sekaligus berpindah halaman.
- Nilai isian harus diucapkan pengguna dan divalidasi per jenis (email, URL, tel, select, checkbox). Kolom password/OTP/kartu/file/`data-assistant="off"` tidak dibaca atau diisi.
- Ucapan, riwayat, memori, dan snapshot dipagari penanda acak; canary + deteksi injeksi + validasi balasan (URL dihapus kecuali yang diucapkan pengguna). Snapshot berisi IP privat/domain internal disembunyikan sebelum dikirim ke Aivene.
- 20 permintaan/menit per analis; pemeriksaan same-origin.

Pengujian: `tests/assistant.test.ts` (28 tes). Uji live tambahan: pindah tab, mulai dikte catatan, ekspor laporan (konfirmasi), daftar tombol. Uji live Aivene 4 Des 2026: salam, simpan memori, salam dengan nama, isi kolom + run, "apa yang kamu ingat", navigasi, pamit (≈0,7–2,7 dtk per giliran). Pengenalan suara/text-to-speech belum diuji di browser nyata.
