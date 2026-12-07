# Perbaikan kepatuhan keamanan, fase 1 (0–30 hari)

Tanggal: 2026-12-07 · Status: dikerjakan atas permintaan "perbaiki sesuai ini" terhadap
[KAJIAN-KEPATUHAN-KEAMANAN-INDONESIA.pdf](../reports/KAJIAN-KEPATUHAN-KEAMANAN-INDONESIA.pdf)
· Rencana: [2026-12-07-perbaikan-kepatuhan-fase-1-plan.md](../plans/2026-12-07-perbaikan-kepatuhan-fase-1-plan.md)

> **MFA ditunda (2026-12-07).** Atas instruksi pengguna "MFA jangan dibuat dulu", butir 7–11 dan keputusan builder
> 1, 4, 5 tidak dikerjakan di fase ini. Tahap awalnya (status MFA di sesi) sempat di-commit (3c44e0c) lalu dibatalkan
> dengan revert, karena tanpa halaman pendaftaran MFA admin akan kehilangan hak admin. Rancangan di bawah tetap
> menjadi acuan bila MFA dikerjakan nanti.

## Tujuan

Menutup temuan teknis yang dijadwalkan pada baris "0–30 hari" di Bagian 5 kajian:
mode AI dan data sensitif (T3), kebijakan kata sandi (T4, sebagian; MFA ditunda), batas ukuran unggahan (T6),
dasar pencarian OSINT Identitas (T1, sebagian), serta retensi riwayat OSINT (T5, sebagian). Saran kajian adalah
rancangannya; dokumen ini mencatat cara penerapannya dan keputusan yang diambil builder.

**Anti-sasaran (gagal walau teknis berjalan)**
- Data `internal_sensitive` tetap bisa sampai ke AI cloud lewat jalur mana pun.
- Riwayat yang menjadi bukti kasus ikut terhapus oleh retensi.
- Pencarian identitas dari kanal mana pun (web, Telegram, MCP/Nara) berjalan tanpa nomor kasus dan tujuan.

## Perilaku

### T3 — AI dan data sensitif
1. Router AI: payload `internal_sensitive` (dideklarasikan atau naik otomatis karena IP privat/domain internal) selalu
   diarahkan ke Ollama lokal tanpa cadangan cloud, **di mode `hybrid` maupun `cloud_only`**. Payload `public_ioc`
   tidak berubah. Bila Ollama tidak tersedia, pemanggil memakai ringkasan deterministik yang sudah ada.
2. Profil AI OSINT Identitas memproses data pribadi subjek. Groq (cloud) hanya dipakai bila
   `IDENTITY_AI_CLOUD_TRANSFER_APPROVED=true`, yang boleh diaktifkan setelah dasar transfer ke luar negeri dipenuhi
   (UU PDP Pasal 56). Bawaan: hanya Ollama lokal.
3. Ringkasan AI scan malware hanya menerima ringkasan bukti tingkat verdict (jenis berkas, verdict, skor, sinyal
   statis, hasil reputasi, teknik MITRE). String mentah, URL/IP terekstrak, metadata dokumen, hex preview, dan nama
   berkas tidak dikirim ke model. Ini juga mempersempit ruang prompt injection (T9).

### T6 — Batas ukuran body dan kejujuran dokumentasi
4. Middleware menolak permintaan API ber-body di atas batasnya **sebelum** route membaca body: `413` bila
   `Content-Length` melebihi batas, `411` bila body dikirim chunked tanpa `Content-Length`. Batas: 26 MiB untuk
   `/api/modules/malware`, 1 MiB untuk route API lain.
5. Route malware tetap membaca body dengan batas byte (lapis kedua), dan `readJsonBody` membatasi JSON 1 MiB.
6. README tidak lagi mengklaim berkas tidak pernah diunggah; label "Sandbox" di antarmuka diganti "Analisis Statis".

### T4 — MFA (butir 7–11 ditunda) dan kata sandi
Butir 7–11 ditunda (lihat catatan di atas); hanya butir 12 yang dikerjakan di fase ini. Bila MFA dikerjakan nanti,
anti-sasarannya: admin tanpa MFA tetap memegang hak admin; analis memakai OSINT Identitas/Data Breach tanpa MFA;
analis yang belum mendaftar MFA terkunci tanpa jalan keluar.

7. Sesi analis membawa status MFA (`aal1`/`aal2`, sudah/belum mendaftar faktor). Sesi simulasi lokal dianggap
   memenuhi MFA (tidak ada Supabase).
8. **Hak admin memerlukan `aal2`.** Admin yang belum memverifikasi MFA diperlakukan sebagai analis sampai verifikasi,
   dan melihat banner "Verifikasi MFA untuk mengaktifkan hak Admin".
9. **OSINT Identitas dan Data Breach memerlukan `aal2`** untuk semua peran: API menjawab `403 MFA_REQUIRED`, dan
   halaman menampilkan tautan ke Keamanan Akun. Membuat token MCP dan menautkan Telegram juga memerlukan `aal2`,
   karena keduanya membuka akses ke modul tersebut dari kanal lain.
10. Halaman **Keamanan Akun** (`/dashboard/keamanan`): daftar faktor TOTP (QR + kunci rahasia), verifikasi kode,
    dan status. Setelah login dengan kata sandi, pengguna yang punya faktor diarahkan ke halaman ini untuk memasukkan kode.
11. Admin dapat **mereset MFA** analis lain (menghapus semua faktornya); tercatat `user_mfa_reset` di log audit.
12. Kata sandi baru minimal **12** karakter (daftar akun dan atur ulang sandi). Kata sandi lama tetap berlaku.

### T1 — Dasar pencarian OSINT Identitas
13. Setiap pencarian identitas wajib menyertakan **nomor kasus / surat tugas** (3–100 karakter) dan **tujuan**
    (10–300 karakter), dari web, Telegram (baris `Kasus:` dan `Tujuan:`), maupun MCP/Nara (`case_ref`, `purpose`).
14. Keduanya dicatat di metadata log audit dan payload riwayat, ditampilkan di hasil dan laporan cetak.
    "Perluas dari node ini" memakai dasar pencarian yang sama.

### T5 — Retensi riwayat OSINT Identitas
15. Riwayat OSINT Identitas yang **tidak** dilampirkan ke kasus dihapus otomatis setelah
    `IDENTITY_HISTORY_RETENTION_DAYS` hari (bawaan 90). Penghapusan berjalan saat server mulai, lalu tiap 6 jam,
    dan dicatat `identity_history_purged` (jumlah, batas hari) di log audit.

## Bukan sasaran fase 1 (menyusul di fase 2/3)
- MFA (butir 7–11): ditunda atas instruksi pengguna.
- Peran/izin khusus OSINT Identitas dan persetujuan atasan untuk preset Lengkap (sisa T1).
- Enkripsi kolom hasil OSINT (sisa T5), worker malware terisolasi (sisa T6), pembatas laju Redis (T7),
  rantai hash log audit (T8), label "dibuat AI" dan peringatan kontradiksi (sisa T9), pemeriksaan CI (T12),
  memori Nara (T13), batas waktu sesi tidak aktif (T14).
- Dokumen tata kelola: DPIA (T2), daftar penyedia dan transfer (sisa T3), rekam pemrosesan, prosedur insiden,
  prosedur hak subjek data (T10, T11).

## Keputusan yang diambil builder (mohon dicek)
Keputusan 1, 4, dan 5 menyangkut MFA dan ikut ditunda.

1. Admin tanpa MFA **turun ke hak analis**, bukan ditolak masuk: tidak ada yang terkunci, dan semua pemeriksaan admin
   yang tersebar ikut terlindungi tanpa diubah satu per satu.
2. Cloud AI untuk OSINT Identitas dimatikan secara bawaan dan hanya dibuka dengan flag
   `IDENTITY_AI_CLOUD_TRANSFER_APPROVED`. Bila `.env.local` tidak menyalakan Ollama, penjelasan AI identitas menjadi
   "tidak tersedia" sampai flag dinyalakan atau Ollama dijalankan.
3. Dasar hukum (Pasal 20) ditetapkan di tingkat instansi (dicatat di DPIA/rekam pemrosesan), sedangkan per
   pencarian dicatat nomor kasus dan tujuan.
4. Tidak ada saklar untuk mematikan MFA, termasuk di lingkungan pengembangan dengan Supabase. Mode simulasi
   lokal tanpa Supabase tidak memerlukan MFA.
5. Token MCP dan tautan Telegram yang sudah ada tetap berlaku; yang baru memerlukan MFA. Cabut dan buat ulang bila
   ingin semua terikat ke sesi MFA.
6. Retensi berlaku untuk riwayat OSINT Identitas saja (data pribadi pihak ketiga). Modul lain tidak berubah.

## Pengujian
- Router: `internal_sensitive` di `cloud_only` → Ollama tanpa cadangan; gagal → `LOCAL_MODEL_UNAVAILABLE`, cloud tidak dipanggil.
- Profil identitas: tanpa flag tidak ada target Groq; dengan flag Groq lebih dulu.
- Ringkasan malware: prompt tidak memuat string, URL, metadata, nama berkas.
- Batas body: middleware (413/411), route malware tanpa `Content-Length` di atas batas → 413.
- MFA (ditunda): status sesi, admin turun ke analis, `403 MFA_REQUIRED` di route sensitif, enroll/verify/reset dengan klien tiruan.
- Kata sandi: skema pendaftaran dan formulir atur ulang menolak kurang dari 12 karakter.
- Dasar pencarian: skema, route, Telegram, MCP, audit, riwayat.
- Retensi: hanya baris identitas lama tanpa kasus yang dihapus; audit dicatat.
- `pnpm run typecheck`, `pnpm run lint`, `pnpm exec vitest run`.
