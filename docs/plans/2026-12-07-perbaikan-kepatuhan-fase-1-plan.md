# Perbaikan Kepatuhan Fase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the 0–30 day findings of the compliance review: AI routing of sensitive data (T3), body size limits (T6), MFA (T4), per-search justification for identity OSINT (T1), identity history retention (T5).

**Architecture:** Server-side guards at the existing choke points: the hybrid router, the middleware, `getCurrentAnalystSession`, the identity entry points (web route, Telegram parser, MCP tool) and the scan-history store. MFA uses Supabase Auth TOTP (`auth.mfa.*`); the assurance level is read from the verified session.

**Tech Stack:** Next.js 15 route handlers (nodejs), Supabase Auth/PostgREST, zod, vitest (`environment: node`, `renderToStaticMarkup`).

**Spec:** [docs/specs/2026-12-07-perbaikan-kepatuhan-fase-1-spec.md](../specs/2026-12-07-perbaikan-kepatuhan-fase-1-spec.md)

> **MFA deferred (2026-12-07).** The user said "MFA jangan dibuat dulu" during Task 7. Tasks 6–9 are not part of this
> phase: Task 6 (3c44e0c) was reverted, because without the enrolment page (Tasks 7–8) every admin would have lost
> admin rights. MFA lines below (constraints, Review Focus 1 and 4) apply only when MFA is picked up again.

## Global Constraints

- UI copy in Indonesian; error JSON keeps each route's existing shape (`{ error: { code, message, requestId } }`).
- New error codes: `MFA_REQUIRED` (403, deferred with MFA), `PAYLOAD_TOO_LARGE` (413), `LENGTH_REQUIRED` (411), `JUSTIFICATION_REQUIRED` via the route's validation error (422).
- Limits: malware body 26 MiB (`MAX_MALWARE_UPLOAD_BYTES + 1 MiB`), other API bodies 1 MiB; password 12–72 chars; caseRef 3–100; purpose 10–300; retention default 90 days, purge every 6 h.
- Env flags: `IDENTITY_AI_CLOUD_TRANSFER_APPROVED` (default false), `IDENTITY_HISTORY_RETENTION_DAYS` (default 90, 1–3650).
- (Deferred with MFA) Simulation sessions (no Supabase, never in production) satisfy MFA.
- Never send `internal_sensitive` payloads to a cloud model, in any routing mode.

## Review Focus

1. (Deferred with MFA) An admin at `aal1` must lose every admin power, including those checked with `session.role === "admin"` directly (users page, all-users history/logs, MCP admin tools).
2. A request with `Transfer-Encoding: chunked` and no `Content-Length` must be refused before any body read (middleware) and capped in the malware route.
3. Retention must never delete a scan with `incident_id` set, nor non-identity scans.
4. (Deferred with MFA) The login flow for a user with a verified factor must end on the MFA page, not silently in the dashboard at `aal1` with a broken experience.
5. Telegram and Nara must ask for case/purpose instead of failing opaquely.

---

### Task 1: Sensitive payloads stay local in every routing mode (T3)

**Files:** Modify `src/lib/ai/hybrid-router.ts`; Test `tests/hybrid-router.test.ts`

- [ ] Replace the cloud_only test with two: `routes public_ioc to Groq with OpenRouter failover when AI_ROUTING_MODE=cloud_only` (same assertions as today, `declaredClassification: "public_ioc"`, content without private IPs) and `keeps internal_sensitive payloads on local Ollama even when AI_ROUTING_MODE=cloud_only` (primary `ollama`, fallback `null`; executing with a failing runner rejects `LOCAL_MODEL_UNAVAILABLE` and the runner is called once, with `ollama`).
- [ ] Run `pnpm exec vitest run tests/hybrid-router.test.ts` → the new sensitive test FAILS.
- [ ] In `classifyAndResolveRoute`, resolve `mustForceLocal` before the `cloud_only` branch; in `executeWithHybridRouter`, fail closed for `internal_sensitive` in any mode.
- [ ] Run the test file → PASS. Commit `fix(ai): data internal_sensitive tetap ke model lokal di mode cloud_only`.

### Task 2: Identity AI uses cloud only after transfer approval (T3)

**Files:** Modify `src/lib/ai/identity-profiler.ts`, `.env.example`; Test `tests/identity-profiler.test.ts`

**Interfaces:** Produces `identityCloudTransferApproved(env = process.env): boolean` (true only for `"true"`).

- [ ] Tests: `uses only the local model when cloud transfer is not approved` (synthesize records targets; flag unset → only `ollama`), `tries Groq first when IDENTITY_AI_CLOUD_TRANSFER_APPROVED=true`.
- [ ] Run → FAIL. Implement: push the Groq target only when approved and not sensitive. Document the flag in `.env.example`.
- [ ] Run → PASS (existing profiler tests that expect Groq set the flag). Commit.

### Task 3: Malware AI summary gets verdict-level evidence only (T3, T9)

**Files:** Modify `src/lib/ai/scan-summarizer.ts`; Test `tests/scan-summarizer-evidence.test.ts`

**Interfaces:** Produces `aiEvidenceFor(module, evidence): Record<string, unknown>`; for `malware_scan` returns `{ scanMode, fileType, verdict, riskScore, staticSignals, reputation: { virusTotal, malwareBazaar, threatFox }, mitre }` (no fileName, strings, URLs/IPs, document metadata, hex).

- [ ] Test `sends no raw strings, URLs, metadata or file name to the model`: capture the prompt via a config whose runner records it (or call `aiEvidenceFor` directly) with a report containing a marker string in `forensicStrings`, `extractedUrls`, `documentMetadata.author`, `hexPreview`, `fileName`; assert none of the markers appear and `verdict`/`riskScore` do.
- [ ] Run → FAIL. Implement and use it for the prompt; the deterministic fallback still receives the full evidence.
- [ ] Run → PASS. Commit.

### Task 4: Body size limits (T6)

**Files:** Create `src/lib/http/body-limits.ts`; Modify `src/middleware.ts`, `src/app/api/modules/malware/route.ts`, `src/lib/http/read-json-body.ts`; Tests `tests/body-limits.test.ts`, `tests/malware-upload-limit.test.ts`

**Interfaces:** Produces `apiBodyLimit(pathname): number`, `checkRequestBodyHeaders({ method, pathname, contentLength, transferEncoding }): null | { status: 411 | 413; code: "LENGTH_REQUIRED" | "PAYLOAD_TOO_LARGE" }`, `readLimitedBody(request, maxBytes): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; reason: "too_large" | "unreadable" }>`.

- [ ] Tests: limits per path; GET ignored; chunked without length → 411; length over → 413; `readLimitedBody` stops at the limit for a stream with no length; malware route with a chunked 27 MiB body → 413 and the scanner is not called; `readJsonBody` over 1 MiB → 413.
- [ ] Run → FAIL. Implement; middleware returns JSON errors for `/api/*` only. Verify against the dev server with `curl` (chunked and oversize) that the middleware sees the headers.
- [ ] Run → PASS. Commit.

### Task 5: Honest docs and labels (T6)

**Files:** Modify `README.md`, `src/app/dashboard/modules/[module]/module-workspace-client.tsx`, `src/components/**/malware-scanner-canvas.tsx`, `scene-math.ts`, `malware-workspace.tsx`; Test `tests/malware-labels.test.ts`

- [ ] Test: no user-facing "Sandbox" claim remains in the malware module sources (read the files, assert no `/Isolated Sandbox|Sandbox Terisolasi/`), and the README malware section mentions the upload.
- [ ] Run → FAIL; relabel to "Analisis Statis"; README states files are uploaded, parsed in memory, never executed or stored. → PASS. Commit.

### Task 6: MFA state in the session; admin powers need aal2 (T4) — DEFERRED, reverted

**Files:** Create `src/lib/auth/mfa.ts`; Modify `src/lib/auth/session.ts`, `src/components/layout/soc-shell.tsx`; Test `tests/auth-mfa-session.test.ts`

**Interfaces:** Produces `type MfaLevel = "aal1" | "aal2"`; `resolveMfaState({ currentLevel, verifiedFactors }): { level: MfaLevel; enrolled: boolean }`; `AnalystSession` gains `mfa: { level: MfaLevel; enrolled: boolean }` and `adminPendingMfa: boolean`; `mfaSatisfied(session): boolean` (true for simulation or `aal2`).

- [ ] Tests: admin at aal1 → `role: "soc_analyst"`, `adminPendingMfa: true`; admin at aal2 → admin; analyst unaffected; simulation → satisfied; shell renders the pending banner with a link to `/dashboard/keamanan`.
- [ ] Run → FAIL. Implement with `supabase.auth.mfa.getAuthenticatorAssuranceLevel()` after `getUser()` succeeds. → PASS. Commit.

### Task 7: MFA API and admin reset (T4) — DEFERRED

**Files:** Create `src/app/api/auth/mfa/route.ts` (GET status), `src/app/api/auth/mfa/enroll/route.ts`, `src/app/api/auth/mfa/verify/route.ts`, `src/app/api/admin/users/[id]/mfa/route.ts` (DELETE); Modify `src/app/api/auth/login/route.ts`; Test `tests/mfa-routes.test.ts`

- [ ] Tests (mock `createSupabaseServerClient` / admin client): enroll removes unverified factors then returns `{ factorId, qrCode, secret }`; verify calls `challengeAndVerify` and maps a wrong code to 422 `MFA_CODE_INVALID`; login answers `mfa: "verify"` when `nextLevel` is aal2 and current aal1; admin reset deletes every factor, writes `user_mfa_reset`, refuses non-admins (404 like the users API) and resetting self.
- [ ] Run → FAIL; implement; → PASS. Commit.

### Task 8: Account security page and login redirect (T4) — DEFERRED

**Files:** Create `src/app/dashboard/keamanan/page.tsx`, `src/app/dashboard/keamanan/mfa-panel.tsx`; Modify `src/app/login/login-form.tsx`, `src/components/layout/soc-shell.tsx` (nav link), `src/app/dashboard/users/users-client.tsx` (reset button); Test `tests/mfa-panel.test.ts`

- [ ] Tests (renderToStaticMarkup): not enrolled → "Daftarkan MFA" button; enrolled at aal1 → code input; aal2 → "MFA aktif"; login form helper `postLoginPath(response, next)` returns `/dashboard/keamanan?next=…` for `mfa: "verify"`.
- [ ] Run → FAIL; implement; → PASS. Commit.

### Task 9: Sensitive modules require MFA (T4) — DEFERRED

**Files:** Modify `src/app/api/modules/osint/identity/route.ts`, `src/app/api/modules/data-breach/route.ts`, `src/app/api/modules/data-breach/export/route.ts`, `src/app/api/mcp/tokens/route.ts`, `src/app/api/telegram/link/route.ts`, `src/app/dashboard/modules/[module]/identity-workspace.tsx`, data breach client; Test `tests/mfa-enforcement.test.ts`

**Interfaces:** Produces `mfaRequiredResponse(requestId)` in `src/lib/auth/mfa.ts`.

- [ ] Tests: each route answers 403 `MFA_REQUIRED` for an aal1 session and proceeds for aal2/simulation; the identity workspace shows the Keamanan Akun link for that code.
- [ ] Run → FAIL; implement; → PASS. Commit.

### Task 10: Password minimum 12 (T4)

**Files:** Modify `src/lib/auth/middleware-guard.ts`, `src/app/login/login-form.tsx`, `src/app/login/atur-sandi/reset-password-form.tsx`; Test existing register tests + `tests/password-policy.test.ts`

- [ ] Test: 11-char password rejected, 12 accepted, messages say 12. → FAIL; implement; → PASS. Commit.

### Task 11: Case reference and purpose for every identity search (T1)

**Files:** Create `src/features/identity-osint/justification.ts`; Modify identity route, `identity-workspace.tsx`, `src/features/identity-osint/types.ts` (`IdentityReport.justification?`), `src/app/report/identity/report-client.tsx`, `src/lib/telegram/identity.ts`, `src/lib/telegram/executor.ts`, `src/lib/telegram/catalog.ts`, `src/lib/mcp/tools/modules.ts`; Tests `tests/identity-justification.test.ts` + updates to route/telegram/mcp tests

**Interfaces:** Produces `IdentityJustificationSchema = z.object({ caseRef, purpose })`, `type IdentityJustification`.

- [ ] Tests: schema bounds; route without justification → 422; route stores it in audit metadata and history payload and returns it on the report; Telegram parser reads `Kasus:`/`Tujuan:` lines and explains when missing; MCP tool requires `case_ref`/`purpose`.
- [ ] Run → FAIL; implement; → PASS. Commit.

### Task 12: Identity history retention (T5)

**Files:** Create `src/features/scan-history/retention.ts`, `src/instrumentation.ts`; Modify `src/features/soc-workspace/sim-store.ts` (purge helper); Test `tests/identity-retention.test.ts`

**Interfaces:** Produces `identityRetentionDays(env): number`, `purgeExpiredIdentityHistory({ now, store }): Promise<number>`, `startRetentionSchedule()`.

- [ ] Tests: deletes only `guardians-identity` rows older than the cutoff with no case; leaves case evidence and other modules; writes one audit entry when rows were deleted and none otherwise; env parsing bounds.
- [ ] Run → FAIL; implement (Supabase: `delete().eq("queue_name","guardians-identity").is("incident_id",null).lt("created_at",cutoff)`); → PASS. Commit.

### Task 13: Docs and full verification

**Files:** Modify `docs/specs/identity-osint.md`, `.env.example`, `README.md` (security section)

- [ ] Document the new behaviour and flags. Run `pnpm run typecheck`, `pnpm run lint`, `pnpm exec vitest run`; all green (record unrelated failures by name). Commit.
