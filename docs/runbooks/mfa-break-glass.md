# Runbook: Admin Terkunci dari Authenticator (Jalan Darurat)

Dipakai hanya bila **tidak ada admin lain** yang bisa menekan **Reset Authenticator** di `/dashboard/users`, dan admin yang terkunci juga **tidak punya kode cadangan** yang tersisa.

Akun admin sengaja tidak bisa dipulihkan lewat email: siapa pun yang membobol kotak masuk admin akan langsung mendapat hak admin. Urutan jalan keluar untuk admin yang kehilangan HP:

1. Kode cadangan miliknya sendiri, di halaman kode, tombol **Pakai kode cadangan**.
2. Admin lain menekan **Reset Authenticator** di `/dashboard/users`.
3. Runbook ini.

## Sebelum mulai

1. **Pastikan identitasnya.** Hubungi orangnya lewat saluran yang tidak bergantung pada akun itu: telepon kantor, atau tatap muka. Jangan percaya permintaan yang hanya datang lewat chat atau email.
2. Yang menjalankan langkah ini harus pemilik proyek Supabase (akses Dashboard).

## Langkah

1. Buka Supabase Dashboard, pilih proyek GUARDIANS, lalu **Authentication**, lalu **Users**.
2. Cari user berdasarkan email, buka detailnya.
3. Di bagian **Multi-Factor Authentication**, hapus faktor TOTP-nya.
   Supabase mengakhiri semua sesi user itu saat faktor terverifikasi dihapus.
4. Minta user masuk lagi. Aplikasi langsung membuka halaman **Hubungkan Aplikasi Authenticator**, lalu menampilkan 10 kode cadangan baru. Minta ia menyimpannya kali ini.
5. Bila user itu analis (bukan admin) dan masih punya permintaan pemulihan email yang menunggu, batalkan di SQL Editor agar tidak selesai belakangan:
   `UPDATE public.auth_mfa_recovery_requests SET status = 'cancelled', resolved_at = NOW() WHERE user_id = '<uuid user>' AND status = 'pending';`

## Sesudahnya

1. Catat kejadian ini secara manual (siapa, kapan, alasan, cara verifikasi identitas). Penghapusan lewat Dashboard **tidak** masuk ke log audit GUARDIANS.
2. Bila kotak masuknya hilang karena dibobol, ganti juga kata sandinya dan periksa log audit untuk aktivitas mencurigakan.
3. Tambahkan admin kedua agar jalan darurat ini tidak dibutuhkan lagi. Halaman Kelola User menampilkan peringatan selama admin aktif kurang dari dua.
