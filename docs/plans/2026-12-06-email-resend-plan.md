# Email via Resend: Implementation Plan

Spec: `docs/specs/2026-12-06-email-resend-spec.md`
Status: selesai 2026-12-06 (perubahan terhadap rencana: lihat spec bagian 5)

## Task 1: Fondasi email (`src/lib/email/`)
- `pnpm add resend`.
- `src/lib/env.ts`: tambah `RESEND_API_KEY` (OptionalSecret), `EMAIL_FROM` (opsional, format `Nama <alamat>`), `EMAIL_BRIEFING_CRON` (opsional). Update `.env.example`.
- `src/lib/email/client.ts`: `isEmailConfigured()`, `sendEmail({ to, subject, html, text, attachments? })` yang membungkus SDK Resend, melempar `EmailNotConfiguredError` / `EmailSendError`.
- `src/lib/email/recipients.ts`: `activeAnalystEmails()` dari `user_profiles` (service role), `maskEmail()`.
- `src/lib/email/layout.ts`: kerangka HTML sederhana + versi teks, escaping semua nilai dinamis.
- Test: `tests/email-client.test.ts` (tidak terkonfigurasi → error tipe benar; masking; escaping HTML).

## Task 2: Kirim laporan PDF
- `src/app/api/email/report/route.ts` (POST): same-origin, sesi aktif, rate limit 3/menit, body `{ kind: "identity" | "data_breach", fileName, pdfBase64 }` divalidasi Zod (≤ 5 MB, header `%PDF`), kirim ke email sesi saja, audit `report_sent_email`.
- `src/components/reports/email-report-button.tsx`: tombol dengan state idle/mengirim/sukses/error + catatan pihak ketiga. Memakai builder PDF yang sudah ada (`official-pdf.ts`) untuk menghasilkan Blob alih-alih `save()`.
- Pasang di `src/app/report/identity/report-client.tsx` dan `src/app/report/data-breach/page.tsx`.
- Test: validasi body (bukan PDF, terlalu besar, kind salah).

## Task 3: Notifikasi kasus
- `src/features/cases/notify.ts`: `notifyCaseEvent({ caseId, code, severity, sourceModule, kind: "created" | "escalated" })` → HTML minimal (E2) ke `activeAnalystEmails()`.
- Kait di `fileFinding`: setelah `created` dengan severity high/critical, dan di `attach` ketika `raiseSeverity` menaikkan ke `critical`. Dipanggil tanpa `await` yang memblok + `.catch` log (E3). `raiseSeverity` perlu mengembalikan severity sebelum/sesudah.
- Test: `tests/case-notify.test.ts` dengan repo simulasi + email stub: created high → kirim; created medium manual → tidak; eskalasi ke critical → kirim; email gagal → `fileFinding` tetap sukses.

## Task 4: Auth email
- Halaman `src/app/login/lupa-sandi/page.tsx` (form email → `supabase.auth.resetPasswordForEmail`, redirect ke `/login/atur-sandi`), dan `src/app/login/atur-sandi/page.tsx` (form sandi baru → `updateUser`). Respons selalu "Jika email terdaftar, tautan sudah dikirim" (tidak membocorkan akun).
- Tautan "Lupa kata sandi?" di `login-form.tsx`; middleware mengizinkan dua rute ini tanpa sesi.
- Dokumentasi SMTP Supabase + DNS Resend di `docs/specs/email-setup.md`.

## Task 5: Briefing email
- `src/lib/email/briefing.ts`: `buildBriefingEmail(summary, days, briefing)` memakai `plainSummary` + `briefingChatText` yang sama dengan Telegram.
- `src/app/api/dashboard/command/briefing/email/route.ts`: klon pola route Telegram, kirim ke email sesi, audit `summary_sent_email`.
- Tombol "Kirim ke Email" di `command-client.tsx` di samping tombol Telegram.
- Terjadwal: queue `guardians-briefing` di `src/workers/queues.ts` dengan repeatable job (`EMAIL_BRIEFING_CRON`, `tz: "Asia/Jakarta"`), handler di `src/workers/run.ts` mengirim ke semua analis aktif, `jobId` per tanggal (E7).

## Verifikasi (Gate 2)
`pnpm typecheck`, `pnpm lint`, `pnpm test`, lalu cek manual: tombol laporan & briefing (state sukses/error/503) lewat preview route. Build hanya jika dev server di port 3000 tidak jalan.

Urutan: 1 → 2 → 3 → 5 → 4. Task 1 wajib duluan; sisanya bisa diulas per task.
