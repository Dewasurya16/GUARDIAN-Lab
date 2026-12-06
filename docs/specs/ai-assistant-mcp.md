# Dian sebagai MCP Server — kendali seluruh modul dengan suara

Status: **diimplementasikan** (tahap 1–5). Melanjutkan [ai-assistant.md](ai-assistant.md) (Dian, asisten suara).

## 1. Ringkasan

Seluruh modul GUARDIAN Lab tersedia sebagai tool **Model Context Protocol** pada satu server (`src/lib/mcp`, SDK resmi `@modelcontextprotocol/sdk` 1.32.2). Server yang sama dipakai oleh tiga pintu masuk:

| Pintu | Transport | Identitas | Catatan |
|---|---|---|---|
| Dian (suara) | In-process (`InMemoryTransport`) | Sesi analis dari cookie | `src/app/api/assistant/route.ts` membuat klien MCP per permintaan |
| Klien MCP eksternal (mis. Claude Code) | Streamable HTTP, stateless, JSON (`/api/mcp`) | Bearer token pribadi | Nonaktif kecuali `ASSISTANT_MCP_ENABLED=true` |
| Telegram | Pemanggilan langsung ke kebijakan yang sama | Chat `tg_<id>`, peran analis | `src/lib/telegram/executor.ts` |

```
 Browser (Web Speech id-ID) ──► /api/assistant ──► Dian engine ── Aivene Responses API
                                                     │   tools = UI tools + tools/list MCP
                                                     ▼ tools/call (in-process)
 Claude Code ── /api/mcp (Bearer) ──►  GUARDIAN MCP Server  ◄── Telegram executor
                                        │ policy: argumen → peran → risiko/scope → konfirmasi → rate limit → audit
                                        ▼
                     lib/tools/* (OSINT, phishing, malware, web, OS) · soc-workspace · jobs
```

## 2. Dua jenis tool

| Jenis | Di mana | Contoh |
|---|---|---|
| **UI tool** | Tetap di `engine.ts`, karena bergantung pada snapshot halaman di browser | `navigate`, `open_feature`, `fill_fields`, `run_feature`, `press_control`, `focus_field`, `show_results`, `remember`, `forget`, `end_session` |
| **Server tool (MCP)** | `src/lib/mcp/tools/*`, dieksekusi di server | lihat tabel 3 |

Dian menerima keduanya dalam satu daftar tool. Instruksi model: pakai server tool untuk "cek/periksa/telusuri" dan pertanyaan insiden/persetujuan; pakai UI tool bila pengguna sedang berada di halaman modul tersebut atau meminta membuka halaman. Paling banyak satu server tool per giliran.

## 3. Katalog server tool

Risiko: **0** baca · **1** jalankan pasif · **2** berbayar · **3** berdampak (tidak pernah dijalankan).

| Tool | Risiko | Suara | Catatan |
|---|---|---|---|
| `osint_domain_lookup` | 1 | ✓ | DNS, RDAP, typosquatting; tautan ke modul untuk APT hunt lengkap |
| `osint_identity_lookup` | 1, atau **2** bila `paid_providers` | ✓ | Proses latar (job); hasil graph dibuka di modul OSINT lewat `?assistantJob=` |
| `phishing_analyze` | 1 | ✓ | `url` (target) atau `raw_email` (email mentah/.eml; diabaikan dari suara). Teks chat: SPF/DKIM/DMARC, Reply-To, pola isi, faktor skor |
| `malware_hash_lookup` | 1 | ✓ | Unggah file tetap lewat halaman |
| `web_security_scan` | 1 | ✓ | Pasif saja |
| `web_security_active_scan` | **3** | ✓ | Tidak dijalankan; dijawab dengan arahan ke Persetujuan HITL |
| `os_hardening_audit` | 1 | — | Butuh tempelan konfigurasi (≤ 100.000 karakter, opsional `os_version`); untuk MCP eksternal dan Telegram |
| `incidents_list`, `incidents_get` | 0 | ✓ | |
| `approvals_list` | 0 | ✓ | Hanya membaca; tidak ada tool keputusan |
| `audit_logs_search` | 0 | ✓ (admin) | Hanya untuk peran admin |
| `jobs_status` | 0 | ✓ | Status/hasil proses latar milik pemanggil |

Resource: `guardian://catalog` (halaman, modul, tool yang tersedia untuk pemanggil). Prompt: `persona_nara`.

Belum dibuat dari rancangan awal: perluasan graph identitas, ringkasan network anomaly, triase insiden, status tautan Telegram, dan resource per insiden/job (dapat ditambah sebagai tool baru tanpa mengubah engine).

## 4. Kebijakan (`src/lib/mcp/policy.ts`)

Urutan pada setiap pemanggilan:

1. **Argumen.** Divalidasi dengan skema zod `strict()`; argumen tambahan ditolak.
2. **Peran.** Tool `adminOnly` hanya untuk admin. Daftar tool yang diberikan ke model juga mengikuti peran.
3. **Risiko dan izin.**
   - Risiko 3 tidak pernah dijalankan; pengguna diarahkan ke halaman Persetujuan.
   - Token MCP membutuhkan scope yang sesuai: `read` untuk risiko 0, `run` untuk risiko 1, `paid` untuk risiko 2.
   - Telegram tidak boleh menjalankan tool berbayar.
4. **Konfirmasi suara (risiko 2).** Server membuat `confirmation_id` sekali pakai, berlaku 60 detik, dan terikat pada pengguna. Id ini dikirim ke browser, **tidak pernah ke model**. Ucapan "ya" mengirim `event: "confirm"`. Klien MCP eksternal mengonfirmasi lewat persetujuan tool di kliennya sendiri dan scope `paid`.
5. **Rate limit.** 10 panggilan per menit per tool per pengguna, dan 5 panggilan berbayar per jam. `/api/mcp` dibatasi 60 permintaan per menit per token.
6. **Proses panjang.** Dijalankan sebagai job di memori: maksimal 3 berjalan per pengguna, TTL 30 menit, hanya terlihat oleh pemiliknya.
7. **Audit.** Ditulis ke Log Audit sebagai `mcp_tool_call` (nama tool, pintu masuk, status). Argumen sensitif di-hash atau hanya dicatat jenisnya.

Pengaman tambahan:

- **Target harus diucapkan pengguna.** Argumen `grounded` (domain, URL, username, email, nomor, hash) harus valid dan muncul dalam ucapan pengguna pada giliran itu. Bila tidak, argumen dibuang dan tool tidak dijalankan.
- **Hasil tool tidak masuk ke model.** Yang dibacakan adalah kalimat `spoken` buatan kode. Teks pihak ketiga dari hasil OSINT (bio, nama tampilan) tidak dapat menyuntikkan instruksi ke Dian.
- **Akses data SOC.**
  - Suara memakai sesi analis (RLS Supabase).
  - Token MCP dan Telegram memakai pembaca layanan setelah kebijakan memeriksa peran dan scope.
  - `/api/mcp` memeriksa pada setiap permintaan bahwa pemilik token masih aktif, dan memakai perannya saat itu.
- **Token.** Hanya hash SHA-256 yang disimpan (`.data/mcp/tokens.json`). Setiap pengguna maksimal 10 token aktif, berlaku maksimal 90 hari, dan dapat dicabut di **Dashboard → Akses MCP**.
- **Origin.** Header `Origin` lintas situs ditolak oleh `/api/mcp`.
- **Tindakan yang tidak tersedia.** Keputusan HITL, penghapusan, logout, dan pencabutan akses tidak tersedia lewat suara maupun MCP.

## 5. Alur suara

**"Dian, cek domain contoh titik com"**

1. Model memanggil `osint_domain_lookup {target:"contoh.com"}`.
2. Engine memeriksa bahwa targetnya diucapkan pengguna, lalu memanggil tool lewat MCP.
3. Dian membacakan hasilnya: "contoh.com: risiko 0 dari 100…".
4. Panel menampilkan tombol "Buka di halaman modul".

**"Telusuri username natgeo dengan bot detector Instagram"**

1. Tool berisiko 2, sehingga Dian bertanya: "…memakai kredit Apify… Lanjutkan?"
2. Pengguna menjawab "ya". Job dimulai: "Saya telusuri natgeo…".
3. Browser memeriksa `/api/assistant/jobs/{id}` setiap 4 detik.
4. Setelah selesai, Dian membacakan ringkasan. Ucapan "buka hasil" membuka graph di modul OSINT tanpa pencarian ulang.

**"Jalankan active scan ke situs itu"**

Dian menjawab bahwa tindakan berdampak memerlukan persetujuan HITL dan menampilkan tautan ke halaman Persetujuan.

Uji langsung (model Aivene + MCP server asli): cek domain dibacakan dalam ±2 detik; identitas natgeo dengan Bot Detector: konfirmasi → job selesai 126 detik → "114 akun ditemukan, skor verifikasi 75, indikasi akun valid, akun Instagram tidak terindikasi bot".

## 6. Menghubungkan Claude Code

1. Atur `ASSISTANT_MCP_ENABLED=true` di `.env.local`.
2. Di **Dashboard → Akses MCP**, buat token. Pilih izin `read`/`run`/`paid` dan masa berlakunya.
3. Jalankan perintah yang ditampilkan:
   ```
   claude mcp add --transport http guardian-lab http://<host>:3001/api/mcp --header "Authorization: Bearer glmcp_…"
   ```

Bila aplikasi diakses dari jaringan lain, pakai HTTPS. Token yang dikirim lewat HTTP dapat disadap.

## 7. Konfigurasi

| Variabel | Default | Fungsi |
|---|---|---|
| `ASSISTANT_SERVER_TOOLS` | `true` | `false` membuat Dian hanya memakai UI tool |
| `ASSISTANT_MCP_ENABLED` | `false` | Mengaktifkan `/api/mcp` dan pembuatan token |

## 8. Kode dan pengujian

- `src/lib/mcp/registry.ts`: tipe tool, risiko, scope, outcome.
- `src/lib/mcp/policy.ts`: kebijakan, konfirmasi, rate limit, audit.
- `src/lib/mcp/jobs.ts`: proses latar.
- `src/lib/mcp/tokens.ts`: token pribadi.
- `src/lib/mcp/server.ts`: server MCP, host in-process.
- `src/lib/mcp/tools/modules.ts`, `src/lib/mcp/tools/soc.ts`.
- Route: `src/app/api/mcp/route.ts`, `src/app/api/mcp/tokens/route.ts`, `src/app/api/assistant/jobs/[id]/route.ts`.
- Halaman: `src/app/dashboard/mcp/page.tsx`.
- Diubah: `engine.ts` (host MCP), `ai-assistant.tsx` (konfirmasi tool, polling job, tautan hasil), `identity-workspace.tsx` (`?assistantJob=`), `telegram/executor.ts` (memakai tool yang sama), `soc-workspace/repository.ts` (pembaca layanan).
- `tests/mcp.test.ts` (14 test): kebijakan (konfirmasi sekali pakai/kedaluwarsa, scope, peran, risiko 3, rate limit, job), daftar tool per peran via MCP, Dian sebagai host (grounding, id konfirmasi tidak masuk balasan), token (hash, cabut, kedaluwarsa), `/api/mcp` lewat JSON-RPC (404 nonaktif, 401, tools/list, tools/call, scope, Origin).

## 9. Keterbatasan

- **Job dan konfirmasi disimpan di memori proses.** Keduanya hilang bila server dimulai ulang, dan tidak berbagi state antarinstance.
- **Rate limit juga per proses.**
- **Telegram tanpa peran admin.** Chat Telegram belum dipetakan ke peran akun yang tertaut, sehingga tool admin tidak tersedia di sana.
- **Mikrofon dari perangkat lain.** Mikrofon dari perangkat lain di jaringan tetap memerlukan HTTPS (lihat catatan di ai-assistant.md).
