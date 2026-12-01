## Ringkasan Perubahan
<!-- Jelaskan singkat fitur/perbaikan pada branch ini -->

## Modul / Scope
- [ ] Core Foundation / Infra
- [ ] Threat OSINT & Phishing
- [ ] Malware & File Scan
- [ ] Web Security Scan
- [ ] Network Anomaly (SIEM)
- [ ] Database Migration / RLS

## Checklist Keamanan & Kedaulatan Data
- [ ] Tidak ada secret, `.env.local`, atau credential hardcoded yang ikut ter-commit.
- [ ] Data `internal_sensitive` / IP privat RFC1918 tetap terkunci ke model lokal (Ollama).
- [ ] Tidak ada eksekusi shell mentah dari input/output LLM.
- [ ] Perubahan skema DB menggunakan file migrasi berversi di `supabase/migrations/`.

## Bukti Verifikasi (Gate 2)
- [ ] `pnpm run typecheck` (0 error)
- [ ] `pnpm run test` (semua test lulus)
- [ ] `pnpm run lint` (0 error)
