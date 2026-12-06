# Setup Email (Resend)

Panduan satu kali untuk admin. Tanpa langkah ini, semua fitur email mati dengan pesan "Email belum dikonfigurasi" dan aplikasi tetap berjalan normal.

## 1. Akun dan domain Resend

1. Daftar di https://resend.com, lalu buka **Domains → Add Domain**.
2. Masukkan subdomain pengirim, misalnya `mail.domain-instansi.go.id`. Subdomain disarankan agar reputasi email utama instansi tidak ikut terdampak.
3. Resend menampilkan beberapa record DNS. Tambahkan semuanya di pengelola DNS domain:
   - **MX** dan **TXT (SPF)** untuk subdomain `send.<subdomain>`.
   - **TXT (DKIM)** `resend._domainkey.<subdomain>`.
   - Opsional tapi disarankan: **TXT (DMARC)** `_dmarc.<domain>` dengan nilai awal `v=DMARC1; p=none;`.
4. Tunggu status domain **Verified** (biasanya beberapa menit, maksimal 72 jam).
5. Buka **API Keys → Create API Key**, izin **Sending access**, batasi ke domain tadi. Salin key (diawali `re_`), karena hanya tampil sekali.

## 2. Environment aplikasi (`.env.local`)

```env
RESEND_API_KEY=re_xxxxxxxxxxxx
EMAIL_FROM=GUARDIANS SOC <soc@mail.domain-instansi.go.id>
APP_URL=https://alamat-guardians-anda
```

`APP_URL` dipakai untuk tautan di email (buka kasus, buka Command Center). Logo GUARDIANS ikut di dalam email (gambar inline), jadi tetap tampil walau `APP_URL` masih localhost. Restart server setelah mengubah env.

Tidak ada lagi email ringkasan harian otomatis (dihapus 2026-12-06 karena terasa spam). Ringkasan hanya dikirim saat analis menekan **Ke Email**, ke alamatnya sendiri. `EMAIL_BRIEFING_TIME` yang tersisa di `.env` diabaikan.

## 3. Email akun Supabase (reset kata sandi, undangan)

Di Supabase Dashboard proyek:

1. **Authentication → Emails → SMTP Settings → Enable custom SMTP**:
   - Host `smtp.resend.com`, port `465`, username `resend`, password = API key Resend.
   - Sender email sama dengan `EMAIL_FROM`, sender name `GUARDIANS SOC`.
2. **Authentication → URL Configuration**:
   - Site URL = `APP_URL`.
   - Tambahkan `APP_URL/login/atur-sandi` ke **Redirect URLs**. Tanpa ini, tautan reset kata sandi ditolak Supabase.
3. Opsional: ubah template **Reset Password** dan **Invite user** ke Bahasa Indonesia di **Authentication → Emails → Templates**.

## 4. Cek cepat

| Fitur | Cara uji |
|---|---|
| Laporan PDF | Jalankan analisis Phishing atau QR, tekan **Kirim PDF ke Email Saya** |
| Ringkasan | Command Center, tombol **Ke Email**: email ringkasan dengan lampiran PDF yang sama dengan **Unduh PDF** |
| Notifikasi kasus | Scan target yang hasilnya berbahaya (tinggi/kritis), cek email semua analis aktif |
| Lupa sandi | `/login`, tautan **Lupa kata sandi?** |

Kegagalan kirim tercatat di log server dengan komponen `case-notify`, atau route `/api/email/report` dan `/api/dashboard/command/briefing/email`.
