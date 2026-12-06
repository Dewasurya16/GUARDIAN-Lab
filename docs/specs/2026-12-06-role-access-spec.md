# Spec: Pemisahan Peran Admin dan Analis, Manajemen User, Riwayat per User

Tanggal: 2026-12-06 · Status: disetujui 2026-12-06 (kasus per user, ringkasan agregat tim, Telegram tetap untuk semua)

## 1. Outcome & Aktor

- **Analis (`soc_analyst`)**: memakai modul pemeriksaan, hanya melihat riwayat scan dan log audit miliknya sendiri.
- **Admin (`admin`)**: semua yang bisa dilakukan analis, ditambah melihat riwayat dan log seluruh user, dan mengelola user.

## 2. Aturan Bisnis & Invarian

| # | Aturan |
|---|---|
| R1 | Riwayat scan: analis hanya melihat baris `scan_jobs.requested_by = dirinya`. Admin melihat semua, dengan filter per user. |
| R2 | Log audit: analis hanya melihat baris `audit_logs.actor_id = dirinya`. Admin melihat semua, dengan filter per user. |
| R3 | Pembatasan R1 dan R2 ditegakkan di **dua lapis**: query server (filter eksplisit) dan RLS database (migrasi `0007`). Klien tidak pernah mengirim `userId` sebagai sumber kebenaran untuk analis. |
| R4 | Halaman `/dashboard/users` dan API `/api/admin/users*` hanya untuk admin. Analis menerima 404 di halaman dan 403 di API. Menu tidak tampil untuk analis. |
| R5 | Manajemen user: lihat daftar, ubah peran (analis atau admin), aktifkan atau nonaktifkan. Setiap perubahan tercatat di audit log (`user_role_changed`, `user_status_changed`). |
| R6 | Admin tidak bisa menonaktifkan atau menurunkan peran dirinya sendiri, dan sistem menolak perubahan yang menyisakan nol admin aktif. |
| R7 | User nonaktif langsung kehilangan akses: sesi sudah memeriksa `is_active` di setiap permintaan. |
| R8 | Halaman MCP disembunyikan dari menu dan dari katalog asisten. URL langsung hanya bisa dibuka admin. API MCP tidak berubah. |
| R9 | Email memakai logo GUARDIANS sebagai PNG yang di-host di `APP_URL/brand/` (Gmail dan Outlook tidak merender SVG), dengan teks alternatif sebagai cadangan bila gambar diblokir. |

## 3. State & Edge Cases

- Daftar user: Loading, Empty (hanya mungkin di mode simulasi), dan Error, ditambah status per baris saat menyimpan.
- Mode simulasi: manajemen user hanya tampil baca dan tombol ubah dinonaktifkan dengan keterangan.
- Riwayat lama dengan `requested_by = NULL` (dibuat sistem atau worker): hanya terlihat oleh admin.
- Konflik: dua admin mengubah user yang sama, yang terakhir menang. Respons selalu mengembalikan baris terbaru.

## 4. Saran Fitur per Peran

| Fitur | Analis | Admin | Catatan |
|---|---|---|---|
| Modul pemeriksaan (Phishing, QR, Malware, Web, OSINT, Data Breach) | Ya | Ya | Sudah ada |
| Riwayat scan dan log audit | Milik sendiri | Semua user | Spec ini |
| Kasus | Kasus yang ia buka atau berisi scan miliknya | Semua kasus | Keputusan pengguna. Kasus lain menjawab 404 |
| Command Center / Ringkasan | Lihat | Lihat | Angka agregat, lihat Q2 |
| Manajemen user | Tidak | Ya | Spec ini |
| Konfigurasi Telegram Bot | Ya | Ya | Keputusan pengguna: tetap untuk semua |
| Pemindaian lokal OS Hardening | Tidak | Ya | Sudah admin saja |
| Hapus domain resmi QR milik orang lain | Tidak | Ya | Sudah ada |
| Kunci API dan domain Data Breach | Tidak | Ya | Sudah ada sebagian |
| Token MCP | Tidak | Ya | Halaman disembunyikan |
| Kirim briefing ke semua analis | Tidak | Ya | Saran |

## 5. Di Luar Lingkup

- Undangan user lewat email (Supabase invite), menghapus akun permanen, dan peran baru selain dua yang ada.

## 6. Catatan Implementasi (2026-12-06)

- Notifikasi email kasus sekarang dikirim ke admin aktif dan analis pemilik scan pemicu (`caseRecipientEmails`), bukan ke semua analis, agar keberadaan kasus tidak bocor.
- Angka agregat (Ringkasan, Command Center, briefing) dibaca dengan reader service karena RLS 0007 membatasi analis ke barisnya sendiri. Daftar kasus bernama di orbit Command Center tetap difilter per analis.
- Migrasi `0007_role_scoped_reads.sql` harus dijalankan manual lewat SQL Editor Supabase.
- **Hapus riwayat scan** (`DELETE /api/modules/jobs/[id]`): analis hanya scan miliknya, admin semua; scan orang lain menjawab 404. Scan yang menjadi bukti kasus ditolak `409 SCAN_IN_CASE` agar timeline kasus utuh. Setiap penghapusan dicatat `scan_deleted` di log audit, dan log audit sendiri tidak ikut terhapus. Tombol dengan konfirmasi inline ada di Riwayat Scan, Malware, OS Hardening, QR, dan daftar modul umum. Riwayat Web Security disimpan di browser dan sudah punya tombol hapus sendiri.
