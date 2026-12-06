# GuardianLabBot: modul Telegram mengikuti landing page (short design)

Disetujui pengguna 2026-12-06 ("kerjakan").

## Intent
Menu bot Telegram memakai daftar modul yang sama dengan landing page (8 modul + Ruang Komando SOC dan
Log Audit), dan input serta keluaran tiap modul di chat mendekati yang tersedia di aplikasi web.

## Goals / non-goals
- Menu utama: AI Assistant, Ruang Komando SOC (Ringkasan SOC, Ringkasan Keamanan AI, Log Audit), lalu
  8 modul sesuai urutan landing. "OSINT Domain, IP, URL" tidak ada di landing dan dilebur ke Phising.
- Non-goal: upload file malware dari chat (modul web sengaja meng-hash di browser agar biner tidak
  pernah sampai ke server), penyedia berbayar dari chat (tetap ditolak kebijakan Telegram), SS7 (belum ada).

## Modul
| Modul | Input di chat | Keluaran |
|---|---|---|
| OSINT Identitas | username, email, nomor (gabungan) | ringkasan + lokasi estimasi + file graph |
| Phising & Email Detector | URL/domain, email mentah ditempel, atau file .eml/.txt (≤ 100 KB) | risiko, verdict, typosquatting, SPF/DKIM/DMARC, Reply-To/Return-Path, pola isi, faktor skor |
| QR Phising & QRIS | foto QR, gambar sebagai file, atau isi QR (tautan, payload QRIS) | tujuan akhir, redirect, umur domain, sumber reputasi, temuan; QRIS: merchant, kota, NMID, checksum |
| Malware & File Scan | SHA-256 | verdict, VirusTotal, MalwareBazaar, ThreatFox, sinyal |
| Web Security Scan | URL | grade, skor, header gagal, TLS, CAA, temuan teratas |
| OS Hardening Audit | konfigurasi ditempel atau file teks (≤ 100 KB, UTF-8/UTF-16); Linux/Windows otomatis | skor, risiko, kontrol gagal teratas + perbaikan, CVE |
| Data Breach | domain instansi | jumlah per tingkat, akun **disamarkan**, tindakan, kesimpulan |
| SS7 | — | "dalam pengembangan" |

## Keputusan (calls)
- Modul yang sudah punya alat MCP tetap lewat alat itu (satu kebijakan, batas laju, audit); keluaran chat
  ada di field `text` alat, yang memang untuk kanal chat. Phising mendapat input `raw_email`.
- QR dan Data Breach tidak dijadikan alat MCP (tidak memperluas akses asisten suara dan klien MCP).
  Logikanya dipindah dari route web ke fungsi bersama, sehingga batas laju, riwayat dan audit sama
  dengan web dan dihitung bersama.
- Foto QR dibaca di server dengan `sharp` (dependensi langsung, versi yang sudah dipakai Next) + `jsqr`.
- Data Breach di chat menyamarkan alamat akun karena isi chat tersimpan di server Telegram; daftar lengkap
  tetap di aplikasi web.
