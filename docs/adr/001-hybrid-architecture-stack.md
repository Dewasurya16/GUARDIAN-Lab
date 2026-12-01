# ADR 001: Hybrid Architecture Stack for GUARDIANS Super App

**Status**: Accepted  
**Tanggal**: 2026-12-01  

---

## Context
GUARDIANS adalah Super App keamanan siber (*SOC Operations & AI Triage*) untuk lingkungan instansi. Sistem harus mendukung streaming progres analisis ke UI web, pemrosesan scan berat asinkron (ClamAV/YARA, web scanner, korelasi log SIEM), isolasi ketat data sensitif instansi agar tidak bocor ke LLM cloud, serta kontrol akses berbasis peran (RLS) dan jejak audit yang tidak dapat dimanipulasi klien.

## Decision
1. **Web & API Gateway**: Next.js (App Router) + TypeScript strict + Tailwind CSS + Vercel AI SDK (`ai`, `@ai-sdk/react`).
2. **AI Agent Orchestrator**: **LangGraph.js** (`@langchain/langgraph`) dengan state graph eksplisit, kontrak input/output Zod (`zod`), dan dukungan native *human-in-the-loop* (HITL) untuk gerbang tabel `approvals`.
3. **Hybrid Model Router (Vercel AI SDK Unified Providers)**:
   - Jalur `internal_sensitive` (dan auto-escalated RFC1918/domain internal): **Ollama lokal** melalui `@ai-sdk/openai-compatible` (endpoint `/v1` bawaan Ollama agar selalu kompatibel dengan versi terbaru `ai` tanpa konflik peer dependency).
   - Jalur `public_ioc`: Dual-ready **Gemini** (`@ai-sdk/google`, default) atau **Groq** (`@ai-sdk/groq`, dikontrol via env `CLOUD_LLM_PROVIDER`), dengan fallback otomatis ke Ollama lokal.
4. **Database, Auth & RLS**: **Supabase** (`@supabase/supabase-js` + `@supabase/ssr`). Role analis (`soc_analyst`, `admin`) disimpan pada tabel server-managed `public.user_profiles` dan dievaluasi oleh fungsi `SECURITY DEFINER` `public.current_user_role()` di seluruh kebijakan RLS.
5. **Background Queue & Observability**: **BullMQ** + `ioredis` (dengan pemisahan antrean per modul keamanan) dan **Pino** (`pino`) dengan aturan redaksi otomatis untuk token, API key, dan header otorisasi.
6. **Test Runner**: **Vitest** untuk unit & integration TDD cepat di ekosistem TypeScript/ESM.

## Alternatives Rejected
- **Mastra**: Ergonomis, tetapi LangGraph.js lebih unggul untuk grafik state deterministik, audit transisi per node, dan pola *human-in-the-loop approval* di sistem keamanan instansi.
- **JWT `raw_user_meta_data` untuk RLS**: Ditolak keras karena dapat dimodifikasi sendiri oleh pengguna melalui Supabase Auth API (celah eskalasi hak akses).
- **JWT `app_metadata.role` saja**: Perubahan pencabutan role analis tertunda sampai token kedaluwarsa; tabel `user_profiles` + fungsi `SECURITY DEFINER` berlaku seketika dan lebih mudah diaudit.
- **Eksekusi CLI scanner langsung di Next.js Route Handler**: Ditolak karena rawan timeout HTTP, pemborosan memori, serta risiko keamanan isolasi proses; wajib lewat BullMQ ke worker terisolasi.

## Consequences
- Menjalankan stack lokal penuh membutuhkan Redis (untuk BullMQ), Ollama lokal (untuk jalur privat & fallback), serta project Supabase (lokal CLI atau instance self-hosted/cloud).
- Evaluasi RLS melakukan lookup indeks primary-key pada `user_profiles(id)` yang sangat cepat (O(1) PK lookup, `STABLE SECURITY DEFINER`), dengan opsi optimasi cache/Custom Access Token Hook di masa depan bila beban RPS meningkat ekstrem.
- Penggunaan `@ai-sdk/openai-compatible` untuk Ollama memastikan seluruh model lokal tetap kompatibel dengan `generateObject` / `streamText` dari Vercel AI SDK.
