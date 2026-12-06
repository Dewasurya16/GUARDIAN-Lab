# Username OSINT dengan Maigret

Hasil kini memakai satu node per akun, penyaringan halaman kosong dan analisis AI dengan skor indikasi Bot/Real. Lihat [analisis akun](./account-analysis.md) untuk kontrak terkini, sumber metrik dan keterbatasannya.

`/dashboard/modules/osint` memakai Maigret 0.6.7 dan Sherlock 0.16.2 secara paralel. Output tetap `IdentityReport`: graph interaktif, kartu kandidat akun, tautan profil, status sumber dan catatan. Modul domain/IP/URL tetap tersedia terpisah. Mesin pencarian tidak memerlukan API key atau kredit. Key User Scanner lama tidak dibaca.

## Instalasi

Python 3.10+ diperlukan pada host server. Buat virtual environment pada root proyek, lalu pasang versi yang dipin:

```powershell
python -m venv .venv-maigret
.venv-maigret/Scripts/python.exe -m pip install -r scripts/requirements-maigret.txt
```

Di Linux, gunakan `.venv-maigret/bin/python`. Aplikasi mendeteksi environment ini secara otomatis, lalu fallback ke Python sistem. `MAIGRET_PYTHON_PATH` dapat menunjuk executable Python absolut yang memiliki kedua paket. `SHERLOCK_PYTHON_PATH` opsional untuk interpreter Sherlock yang berbeda. Dockerfile memasang kedua paket di `/opt/maigret`.

## Perilaku

- Masukkan username persis. Username numerik dapat dipilih eksplisit melalui jenis `username`.
- Maigret tidak mendukung email atau nomor telepon. Endpoint tetap mengenali kedua jenis input tersebut agar memberi pesan tidak didukung, tanpa mengubahnya menjadi username atau mengirimnya ke scanner.
- Scan memakai database situs bawaan paket, maksimal 100 situs teratas, mengecualikan tag nsfw/dating, 10 koneksi paralel, timeout 6 detik per situs, 1 kali ulang untuk pemeriksaan yang gagal sementara, tanpa parsing profil, rekursi, AI, atau update database otomatis.
  Ulang 1 kali dipilih dari pengukuran 2026-12-06 (username `apify`, jaringan pengembangan yang mereset sebagian koneksi baru): tanpa ulang 37 dari 100 situs "Unknown" (30 dtk); 1 kali ulang 23 (32–35 dtk); 2 kali ulang 22 (44 dtk).
- Status `Claimed` menjadi kandidat graph, bukan bukti identitas pemilik. `Available` tidak menjadi temuan. `Unknown` menyebabkan status parsial; `Illegal` menunjukkan username tidak berlaku pada situs itu. Hasil bisa false positive dan perlu diverifikasi.
- Bridge Python hanya mengembalikan nama situs, URL dan status; halaman mentah serta data kontak tidak diteruskan atau disimpan. Tidak ada berkas laporan yang dibuat.
- Node menjalankan interpreter dengan argumen terpisah dan `shell: false`; input bukan perintah shell. Scanner menerima lingkungan proses terbatas tanpa kredensial Supabase atau key aplikasi. URL hasil hanya ditampilkan, tidak di-fetch oleh adapter Node.
- Proses dibatasi 110 detik, output 256 KB; pembatalan request menghentikan proses langsung. Perlu hosting Node yang mendukung subprocess dan durasi request ini, bukan edge runtime/serverless dengan larangan subprocess.
- Autentikasi analis, pembatasan 5 scan/menit dan satu scan aktif per pengguna, serta audit tanpa target tetap berlaku. Untuk multi-instance, pembatasan bersama perlu Redis. Tidak ada perubahan skema database.

## Verifikasi

```sh
pnpm exec vitest run tests/maigret.test.ts tests/identity-osint-route.test.ts tests/osint-phishing.test.ts
pnpm run typecheck
```

Tes fixture memeriksa mapping graph, hasil nihil/parsial, input tidak didukung, URL tidak aman, serta kegagalan proses. Scan nyata memerlukan akses internet ke situs-situs yang diperiksa dan dapat menghasilkan blokir jaringan atau CAPTCHA.

## Sherlock dan penggabungan graph

Sherlock menggunakan library Python langsung, database lokal bawaan paket dan maksimal 100 situs non-NSFW. Beberapa platform umum diprioritaskan (GitHub, GitLab, Instagram, Twitter, Reddit, YouTube, Telegram dan lainnya), sisanya diambil menurut urutan nama situs. Sherlock memiliki batas bawaan 20 thread dan timeout 6 detik per request. Proses dibatasi 110 detik seperti Maigret. Tidak ada laporan teks/CSV atau respons halaman mentah yang disimpan. WAF dipetakan ke Unknown.

Kedua mesin dijalankan paralel pada salinan report terpisah. Kegagalan satu mesin tidak menghapus hasil mesin lain. `checks` menyimpan status publik Claimed/Available/Unknown/Illegal untuk analisis konflik; `contributors` menyimpan sumber asli pada node profil.

Duplikat akun disubstitusi menjadi satu node berdasarkan URL profil ternormalisasi: alias www untuk platform yang dikenal, twitter.com→x.com, penyeragaman kapital username untuk GitHub/Instagram/X, trailing slash dan parameter tracking. Query ID, fragment dan kapital path situs lain tetap dibedakan. Nama situs atau kesamaan username lintas platform bukan dasar penggabungan. `aggregation` mencatat jumlah profil awal, unik dan duplikat dihapus; satu edge menghubungkan target dengan setiap akun, tanpa node tautan anak yang berulang.

Normalisasi dilakukan deterministik sebelum AI supaya penggabungan tetap tersedia ketika kuota AI habis. AI menerima graph gabungan, status sumber, asal temuan dan bukti status masing-masing mesin, lalu menjelaskan konsolidasi melalui `consolidations`. AI hanya boleh mengesahkan `same_account` bila dua mesin memiliki status Claimed pada URL akun yang sama, dengan kutipan keduanya; output tanpa bukti itu diturunkan menjadi `needs_review`. AI tidak diizinkan menyatukan akun dengan URL berbeda berdasarkan tebakan identitas. Deteksi dua mesin tidak membuktikan identitas asli dan mungkin menggunakan metode pemeriksaan yang serupa.

AI menilai maksimal 12 node, memprioritaskan node dengan metrik aktivitas, lalu node yang ditemukan kedua mesin. Seluruh akun yang tidak terbukti kosong tetap ditampilkan di graph. Tes tambahan ada di `tests/identity-merge.test.ts`; pengujian AI memeriksa bukti gabungan dan penolakan konsolidasi palsu.

Sumber: [PyPI Maigret](https://pypi.org/project/maigret/), [Library API](https://maigret.readthedocs.io/en/latest/library-usage.html), [Sherlock](https://pypi.org/project/sherlock-project/).

## Verifikasi bukti dan profil AI

Form menyediakan `includeAi` (default true). Setelah kedua scanner dan pemeriksaan halaman selesai, AI menilai maksimal 12 akun. Bukti awal adalah status scanner, nama situs dan URL; GitHub menyediakan konfirmasi login, display name/bio publik, tanggal pembuatan dan event publik. Server Mastodon yang didukung menyediakan jumlah status, tanggal pembuatan dan waktu posting. Platform lain mungkin belum memiliki metrik aktivitas. Pemeriksaan halaman menggunakan transport publik dengan validasi DNS/IP; isi halaman mentah tidak dikirim ke AI. Tidak mengambil kontak, riwayat lokasi atau kredensial. Kontrak skor dan batasan terbaru ada pada [analisis akun](./account-analysis.md).

Keluaran AI berisi ringkasan jejak digital, observasi, review tiap kandidat, tingkat keyakinan rendah/sedang, rujukan ID bukti, dan keterbatasan. Kutipan tidak dikenal, node tidak cocok dan review duplikat ditolak. Jika bukti hanya Maigret, hasil dipaksa ke `insufficient_evidence` dan keyakinan rendah. `profile_supported` berarti profil publik didukung API, bukan kepemilikan atau identitas orang terverifikasi. Graph bukti tidak diubah oleh klaim AI.

Menggunakan Groq `openai/gpt-oss-120b`, yang tersedia pada [Free Plan Groq](https://console.groq.com/docs/rate-limits), dengan `GROQ_API_KEY` server yang sudah ada. Kuota dan biaya mengikuti paket akun Groq Anda; integrasi tidak mengubah paket atau menaikkan limit. Pastikan akun tetap pada Free Plan jika ingin tanpa biaya API. `OSINT_AI_GROQ_MODEL` dapat mengatur model; jangan memilih model berbayar. Fallback hanya Ollama lokal (`OLLAMA_BASE_URL`, `OLLAMA_MODEL`), tanpa Gemini/OpenRouter. Inferensi lokal tidak memiliki biaya API, tetapi memakai sumber daya mesin.

Jika indikator internal terdeteksi pada bukti, hanya Ollama dipakai, termasuk ketika konfigurasi umum aplikasi memakai cloud_only. Teks bio diperlakukan sebagai data tidak tepercaya di prompt; AI tidak mendapat tools atau akses browser. Tidak menyimpulkan atribut sensitif, kepribadian, lokasi, atau identitas asli dari username. Hasil tetap perlu peninjauan manusia.

Batas waktu tahap AI termasuk pengambilan bukti adalah 35 detik, tanpa retry model otomatis. Kegagalan atau kuota AI habis menghasilkan status `unavailable` dan tetap mengembalikan hasil Maigret. Audit mencatat provider/model/status saja, tidak prompt, profil, target atau bio. Tes tambahan: `tests/identity-profiler.test.ts` dan `tests/identity-osint-route.test.ts`.
