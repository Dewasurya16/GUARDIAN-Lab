# Email via Resend: Capability Spec

Status: disetujui 2026-12-06, diimplementasikan (lihat Catatan Implementasi)
Revisi 2026-12-06: briefing harian terjadwal (outcome 4, E7, `EMAIL_BRIEFING_TIME`) dihapus atas permintaan pengguna karena terasa spam. Ringkasan kini hanya lewat tombol "Ke Email" dan melampirkan PDF resmi yang sama dengan "Unduh PDF". Logo email disematkan inline (cid), bukan gambar dari `APP_URL`.
Tanggal: 2026-12-06

## 1. Outcome & Actors

- **Pengguna**: SOC Analyst dan Admin SOC yang sudah login (`user_profiles.is_active = true`).
- **Setelah fitur ini rilis, pengguna bisa**:
  1. **Kirim laporan ke email**: menekan "Kirim PDF ke Email Saya" di hasil analisis Phishing dan QR, lalu menerima PDF resmi yang sama dengan hasil unduhan sebagai lampiran.
  2. **Menerima notifikasi kasus**: email otomatis ketika kasus baru berseverity `high`/`critical` terbentuk, atau kasus aktif naik ke `critical`.
  3. **Email akun dari domain sendiri**: undangan, reset kata sandi, dan konfirmasi Supabase Auth dikirim lewat SMTP Resend memakai domain instansi, ditambah halaman "Lupa kata sandi".
  4. **Briefing harian**: ringkasan Command Center (7 hari) terkirim setiap hari pada `EMAIL_BRIEFING_TIME` WIB, plus tombol "Ke Email" di samping tombol Telegram yang sudah ada.

### Non-Goals (v1)
- Mengirim ke alamat di luar `user_profiles` aktif (tidak ada kolom "kirim ke alamat bebas").
- Preferensi berlangganan per pengguna (opt-out per jenis email). v1: semua analis aktif menerima notifikasi kasus dan briefing harian.
- Webhook status pengiriman Resend (bounce/complaint) dan template React Email.
- Email untuk modul yang belum menulis ke riwayat/kasus.

## 2. Business Rules & Invariants

- [ ] **E1. Bukan open relay.** Penerima selalu ditentukan server dari `user_profiles` aktif. Laporan hanya terkirim ke email analis yang sedang login. Body request tidak pernah memuat alamat penerima.
- [ ] **E2. Minimal data ke pihak ketiga.** Resend adalah layanan eksternal:
  - Notifikasi kasus hanya berisi kode kasus, tingkat bahaya, modul sumber, waktu, dan tautan `APP_URL/dashboard/kasus/<id>`. **Indikator dan judul kasus tidak disertakan.**
  - Briefing memakai fakta agregat yang sama dengan briefing Telegram (`briefingFacts`), tanpa judul/indikator kasus.
  - Lampiran laporan adalah pilihan sadar analis (tombol eksplisit + teks peringatan bahwa PDF dikirim lewat layanan email eksternal).
- [ ] **E3. Gagal email tidak menggagalkan alur utama.** Kegagalan kirim notifikasi tidak membuat scan atau pembuatan kasus gagal; cukup dicatat di log.
- [ ] **E4. Fitur mati dengan sopan.** Tanpa `RESEND_API_KEY`/`EMAIL_FROM`, endpoint mengembalikan `503 EMAIL_NOT_CONFIGURED`, tombol menampilkan pesan "Email belum dikonfigurasi", dan notifikasi/briefing dilewati tanpa error.
- [ ] **E5. Batas.** PDF lampiran maksimal 5 MB (base64 divalidasi Zod). Rate limit: 3 kirim laporan per menit per analis, 3 briefing manual per menit per analis.
- [ ] **E6. Audit.** Setiap kirim laporan dan briefing manual menulis `audit_logs` (`report_sent_email`, `summary_sent_email`). Notifikasi kasus tercatat di log server dengan `caseId` dan jumlah penerima.
- [ ] **E7. Idempoten untuk briefing terjadwal.** Tanggal terakhir terkirim (WIB) disimpan di `.data/email/briefing.json`, sehingga restart server tidak mengirim dua kali di hari yang sama. Gagal kirim dicoba lagi 15 menit kemudian.
- [ ] **E8. Copy Bahasa Indonesia** tanpa em dash, subjek jelas: `[GUARDIANS] Kasus KRITIS baru: CASE-0123`, `[GUARDIANS] Ringkasan keamanan 7 hari, 6 Des 2026`.

## 3. State & Edge Cases

- **Tombol kirim (laporan & briefing)**: idle, mengirim (spinner, tombol nonaktif), sukses ("Terkirim ke a***@domain.go.id"), error (pesan + "Coba lagi"). Status 503 menampilkan "Email belum dikonfigurasi oleh admin".
- **Tidak ada penerima aktif**: notifikasi dan briefing dilewati, log `warn`.
- **Resend menolak** (domain belum terverifikasi, kuota habis): `502 EMAIL_SEND_FAILED` ke UI, detail hanya di log server.
- **Mode simulasi** (tanpa Supabase): email analis simulasi tidak nyata, jadi kirim laporan mengembalikan `409 EMAIL_UNAVAILABLE_IN_SIMULATION`.

## 4. Konfigurasi

| Env | Contoh | Keterangan |
|---|---|---|
| `RESEND_API_KEY` | `re_xxx` | Opsional; tanpa ini fitur mati (E4) |
| `EMAIL_FROM` | `GUARDIANS SOC <soc@domain-instansi.go.id>` | Domain harus terverifikasi di Resend |
| `EMAIL_BRIEFING_TIME` | `07:00` | Opsional, jam WIB `JJ:MM`; kosong = briefing terjadwal mati |

Langkah manual pengguna: buat akun Resend, tambahkan domain, pasang record DNS (SPF, DKIM, opsional DMARC) yang diberikan Resend, buat API key, lalu atur SMTP kustom di Supabase Dashboard (Auth, SMTP Settings: `smtp.resend.com`, port `465`, user `resend`, password = API key).

## 5. Catatan Implementasi (2026-12-06)

- **Revisi: semua laporan bisa dikirim ke email sendiri** (permintaan pengguna, 2026-12-06). Kebijakan per jenis ada di `REPORT_KIND_POLICY` (`src/lib/email/report-request.ts`):
  - `phishing`, `qr`, `web_security`: `public_ioc`, langsung terkirim.
  - `malware`, `os_hardening`, `identity`, `data_breach`: `internal_sensitive`, wajib konfirmasi. Tombol menampilkan langkah konfirmasi, dan server menolak tanpa `confirmedSensitive: true` dengan `428 SENSITIVE_CONFIRMATION_REQUIRED`. Audit log mencatat klasifikasi yang sesuai.
  - Penerima tetap hanya alamat akun yang login.
- **Laporan berbasis cetak** (Web Security, Identity, Data Breach) dikirim sebagai lampiran HTML statis. `src/components/reports/html-snapshot.ts` menyalin elemen laporan, membuang `.no-print`, tombol, script, dan atribut `on*`, menanam CSS, mengubah gambar dan canvas same-origin menjadi data URI, dan membuang `@font-face` agar lampiran tidak memanggil server. Server menolak HTML yang memuat `<script>`, handler inline, atau tautan `javascript:`.
- **Email sambutan pendaftaran**: `src/lib/email/welcome.ts`, dikirim tanpa ditunggu dari `/api/auth/register`. Respons memuat `welcomeEmail: boolean` agar form bisa memberi tahu pengguna.
- **Template email** (`src/lib/email/layout.ts`): bilah terracotta, header gelap bertanda GUARDIANS, eyebrow, badge nada (danger/warn/safe/info), tabel fakta, tombol aksi, preheader, dan versi teks polos.
- **Briefing terjadwal berjalan di server web** (`src/instrumentation.ts`), bukan di worker BullMQ: worker `src/workers/run.ts` tidak dijalankan oleh script atau docker-compose mana pun, jadi jadwal di sana tidak akan pernah berjalan. Konsekuensi: jika suatu saat web dijalankan lebih dari satu instance, setiap instance punya penanda sendiri. Pindahkan ke worker bila itu terjadi.
- Setup admin: `docs/specs/email-setup.md`.
