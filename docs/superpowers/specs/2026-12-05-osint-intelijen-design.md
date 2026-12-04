# OSINT Intelijen: social account verification, demo slice (design)

Source: `PRD_Verifikasi_Akun_Media_Sosial_OSINT.md` v1.0 (5 Dec 2026). This design builds the
five-day demonstration slice the PRD proposes in §15, as the third tab of the OSINT module.

## Intent
Analysts need to answer a testable question such as "Was the reported account an official channel of
this unit on the report date?" The answer must be split per claim, tied to sources and times, show the
evidence against it and its limits, and be signed off by a second person. The demo proves this workflow
end to end on synthetic data, so the institution can decide the pilot (PRD §16) on something concrete.

## Goals
- A third tab **"OSINT Intelijen"** on `/dashboard/modules/osint` (also reachable with `?mode=intel`).
- Case inbox with filters (status, unit, conflict, deadline) and counts waiting for review.
- Case creation with scope: question, unit, event date, period, basis of assignment, classification,
  deadline, allowed sources.
- Indicators: username/URL with an explicit platform, email, phone. A normalization preview shows the
  masked value; ambiguous input is refused with a reason (HTTP 422).
- A fictitious official register, versioned, with a CSV import (admin) that never overwrites history.
- Source runs per case: local email check, local phone check, register match, a labelled simulation
  fixture connector, and YouTube Data API when a key is configured. Each source reports its own technical
  status, kept separate from claim status.
- Manual evidence: profile observation, authority confirmation, optional attachment with SHA-256 and size.
- Claim matrix with the six PRD statuses, rule-based suggestions that say what is still missing, and a
  timeline that compares the event date with observation dates and register periods.
- Review: author and reviewer must differ; return with reason; approval snapshots claims and evidence.
- Versioned printable report (browser "Save as PDF"); later evidence opens a revision linked to the old one.
- Every create, run, evidence, open, download, review and export goes to the existing audit log.
- Seeded demo: three PRD §15 cases plus one case of another unit to show refused access.

## Non-goals (this slice)
- Postgres/Supabase tables, RLS, object storage, a worker queue, `/api/v1` hardening for production
  (pilot work, PRD §9–§10).
- Six roles, SSO/MFA, unit hierarchy.
- P1/P2 items: active control check (OTP, OAuth/TikTok Login Kit), case graph (Cytoscape), leadership
  analytics, AI drafting.
- Server-side PDF rendering.
- Reusing the identity tab engines (Maigret, Sherlock, holehe, ignorant, user-scanner). The PRD rules out
  recovery-flow probing and assumes no universal account finder.

## Anti-goals (failure even if it "works")
- Any probability or score of identity or affiliation (PRD §8.6).
- Affiliation inferred from a logo, a similar name or handle, or a shared hotline.
- A negative conclusion produced because a source was unreachable, rate-limited or private.
- Full email/phone values in URLs, lists, logs or the general report.
- Real personal data in the demo.

## Constraints
- App roles are only `soc_analyst` and `admin`.
- `.env.local` has Supabase configured, so the user's app runs in live mode.
- No new npm dependencies: Next 15, zod, `libphonenumber-js` and `node:dns` are already there.
- Indonesian UI copy, existing dark theme.

## Approaches
**Scope** (chosen by the user): 1. Demo slice per PRD §15 ✅; 2. Full P0 F01–F09 (several sessions,
depends on PRD §16 decisions); 3. UI-only mock (fast, not usable for work).

**Storage within the demo** (my call):
- (a) **Local JSON store, chosen.** Writes to `.data/intel-demo.json` and `.data/intel-evidence/`. No
  migration on the live Supabase project, and synthetic demo data stays apart from real data, as §15 asks.
- (b) New Supabase tables now. This needs a migration applied to the user's project and PRD §16 decisions
  first.

## Design

### Roles and access (my call)
- `soc_analyst` acts as intake officer and analyst. `admin` acts as reviewer/supervisor and register owner.
- A case lists its members.
  - An analyst opens only cases they are a member of. Otherwise the API answers 404, and the attempt is
    audited as `intel.access_denied`.
  - An admin can open every case to review it.
- The author of a draft can never approve it: user IDs are compared.
- Assignment (`draf → ditugaskan`):
  - an analyst can take the case themselves;
  - an admin can assign it to an analyst by email. The email is looked up in `user_profiles` in live
    mode, or among the simulation users otherwise.
  - The assignee becomes a member.
- The same check guards attachment downloads and the report page. Nothing is served from a public path.

### Data (JSON store, subset of PRD §10)
| Entity | Fields |
|---|---|
| `cases` | `id`, number `KAS-YYYY-NNN`, `unit`, `question`, `basis`, `eventDate`, `period`, `classification`, `deadline`, `status`, `members[]`, `allowedSources[]`, `revision`, timestamps |
| `indicators` | `caseId`, `kind`, `platform?`, `origin`, `reason`, `display` (masked), `matchKey` (HMAC), normalized value (in the store only) |
| `accounts` | `caseId`, `platform`, `platformId?`, `handle`, `url`, `firstSeen`, `lastSeen`, `source` |
| `register` | `versions[{version, importedBy, importedAt, entries[]}]`; an entry holds `unit`, `channelType`, `platform`, `platformId?`, `url/handle?`, `contactMatchKey?`, `contactDisplay?`, `validFrom`, `validTo?`, `document` |
| `runs` | `caseId`, `idempotencyKey`, `sources[{id, status, startedAt, finishedAt, message, observationIds}]` |
| `observations` | `caseId`, `kind`, `fact`, `source`, `method`, `collector`, `observedAt` (UTC), `eventTime?`, `accountId?`, `attachment?{path, sha256, size, type}` |
| `claims` | `caseId`, `type`, `subject` (account/contact), `object`, `period`, `status`, `reason`, `supporting[]`, `refuting[]`, `rulesVersion`, `updatedBy` |
| `reviews`, `reports` | `decision`, `reason`, `reviewer`, `revision`; `number LAP-YYYY-NNNN`, `version`, `supersedes?`, `snapshot` |

- Writes are serialized (one promise chain) and atomic (temp file + rename).
- The store is blocked when `NODE_ENV=production`, like the existing simulation store.
- Contact matching uses HMAC-SHA256 with `INTEL_MATCH_KEY`. In dev, without the variable, a random key
  is created once in `.data/intel-demo.key`.
- Times are stored in UTC and shown with an explicit zone. The default is WIT (`Asia/Jayapura`), set by
  `INTEL_DISPLAY_TZ`.

### Indicators (F02)
- **Username/URL**
  - Needs an explicit platform: YouTube, Instagram, Facebook, X, TikTok or other.
  - A URL fixes the platform from its host.
  - The handle keeps its case for display; matching uses lowercase.
- **Email**
  - Syntax check.
  - The local part is kept as typed: no global removal of dots or `+tags`. The domain is lowercased.
  - Display: `la***@domain.go.id`.
- **Phone**
  - `libphonenumber-js` gives the E.164 form.
  - A local number (e.g. `0812…`) with no country is refused with 422, and the user is asked for a country.
  - Display: `+62 812-****-7890`.
- Every indicator records where the value came from and why it is checked.

### Sources and runs (F03, PRD §6)
- `POST runs` takes an `Idempotency-Key`. A resend with the same key returns the first run, so the work is
  never duplicated.
- The run executes in the background and the UI polls `GET runs/{id}`.
- One source failing never stops the others.

| Source | What it does | Technical statuses |
|---|---|---|
| Email (DNS) | MX lookup for the domain only. Distinguishes MX present, Null MX (RFC 7505), no MX but A/AAAA fallback, domain does not exist, and DNS timeout (retryable, no mailbox conclusion). | berhasil · tidak ditemukan · gangguan |
| Phone (local) | Parse, pattern validity, E.164, country, type. No external lookup. | berhasil |
| Official register | Exact match on HMAC contact key, platform ID or URL/handle, against the register version valid on the event date. | berhasil · tidak ditemukan |
| Fixture simulasi | Synthetic profiles for the demo handles. Returns platform ID, display name and the published contact field. Labelled "SIMULASI" everywhere. One handle returns HTTP 429 to show a limited source. | berhasil · tidak ditemukan · akses dibatasi · kuota habis |
| YouTube Data API | `channels.list?forHandle=` when `YOUTUBE_API_KEY` is set. Keeps channel ID, handle and time. | berhasil · tidak ditemukan · kuota habis · gangguan · belum dikonfigurasi |
| Instagram, Facebook, X, TikTok | Manual observation by the analyst (P0 manual). | — |

### Evidence (F06)
- **Profile observation:** URL, handle, platform ID if known, observed at, method, the relevant field
  snippet (for example the contact shown), and who collected it.
- **Authority confirmation:** official name and position, unit, account(s), period, affirm or deny, and
  the date of the statement.
- **Attachment** (optional): PNG, JPEG or PDF up to 2 MB.
  - The type is checked by magic bytes.
  - SHA-256 and size are stored.
  - The file goes under `.data/intel-evidence/<case>/` and is downloaded through an access-checked route.

### Claims (F04, F07; rules v1, PRD §3 and §8)
Each account in the case gets four claims: found, lists contact, contact matches register, officially
affiliated.

The rules suggest a status and list what is missing. The analyst sets the final status with a reason,
plus supporting and refuting evidence.

| Claim | Suggests "terkonfirmasi" when | Other outcomes |
|---|---|---|
| Account found | A successful connector or manual observation gives a URL and a time. | Only limited sources answered: "tidak dapat disimpulkan". Never "terbantahkan" because a source failed. |
| Profile lists contact | An observation's field snippet contains the contact. | — |
| Contact matches register | The contact key matches an entry valid on the event date. | No match: "bukti terbatas". A gap in the register is not a refutation. A shared hotline can match many accounts. |
| Officially affiliated | The register entry for this platform ID/URL is valid on the event date, or an authority confirmation names this account, unit and period. | "Terbantahkan": a specific denial naming the account, unit and period. "Konflik": two authoritative sources disagree on overlapping periods. "Bukti terbatas": only a listed hotline, logo or name. |

- Two accounts with the same handle on different platforms stay separate candidates.
- No merge and no transfer of claims between accounts.

### Workflow and review (F07, F08)
- States: `draf → ditugaskan → diperiksa → menunggu_telaah → disahkan → ditutup`.
- The reviewer can return a case to `diperiksa` with a reason.
- Approving or returning sends the revision the reviewer saw. A changed revision answers 409 and asks to
  reload.
- Approval needs a different user from the author. It writes, in one store write, the review, the report
  snapshot (claims, evidence, sources, limits, reviewer, reference time) and the report number/version.
- Evidence added after approval moves the case back to `diperiksa`. The next approval issues version N+1,
  which records `supersedes` and a correction note.

### Report (F08)
- Printable page `/dashboard/modules/osint/intel/report/<reportId>`, rendered on the server with an
  access check and print CSS.
- Contents:
  - number, version, classification, distribution note, approver and reference time with zone;
  - per claim: status, reason, supporting and refuting evidence IDs;
  - source coverage and limits;
  - correction history.
- Contacts are always masked.
- "Cetak / Simpan PDF" uses the browser print dialog.

### API (`/api/v1/intel`, my call: an `intel` prefix next to the app's other routes)
| Route | Behaviour |
|---|---|
| `GET` / `POST /cases` | `POST` answers 201 with the case ID. |
| `GET /cases/{id}` | Returns the case with its indicators, accounts, runs, observations, claims, reviews and reports. |
| `POST /cases/{id}/indicators` | 201 with the masked display, or 422 with a reason. |
| `POST /cases/{id}/runs` | 202 with the run ID. Honors `Idempotency-Key`. |
| `GET /cases/{id}/runs/{runId}` | Partial results per source. |
| `POST /cases/{id}/evidence` | Multipart. |
| `GET /cases/{id}/evidence/{eid}/file` | Access-checked download. |
| `POST /cases/{id}/claims` | Each evidence ID must belong to the case and fit the claim type. |
| `POST /cases/{id}/status` | Analyst transitions. |
| `POST /cases/{id}/reviews` | Return or approve. 409 when the revision is stale or the case is already decided. |
| `POST /cases/{id}/exports` | Audited. Returns the report URL. |
| `GET` / `POST /register` | `POST` is admin only; CSV import creates a new version. |

- Every route uses the existing session (`getCurrentAnalystSession`) and same-origin check.
- Contact values travel only in request bodies.

### UI (in `IntelWorkspace`)
- **Kotak masuk:** the case list with filters and a "Kasus baru" form.
- **Case page,** with sections in PRD §5 order:
  1. Lingkup.
  2. Indikator: input with preview.
  3. Meja verifikasi: runs per source, with status, time, platform ID and snippet.
  4. Bukti: the forms above.
  5. Matriks klaim & linimasa.
  6. Telaah & laporan.
- **Register:** the current version, earlier versions and a CSV import with a downloadable template.
- Every screen in the demo shows a "DATA SINTETIS / SIMULASI" banner.

### Seeded demo (synthetic, PRD §4 and §15)
1. **Official channel confirmed.** `@kanal_resmi_contoh` (fixture) appears in the register for "Unit
   Layanan Contoh".
2. **Hotline copied.** `@layanan_unit_contoh` (fixture, account A) lists the register hotline that belongs
   to account B. Hotline listing is confirmed; affiliation stays open until the seeded authority
   statement denies it for that period.
3. **Source unreachable.** The fixture answers 429. The account claim ends as "tidak dapat disimpulkan",
   not refuted.
4. **Another unit's case,** with no analyst membership, to show the refusal and its audit entry.

## Testing
- Unit tests:
  - normalization, masking and HMAC;
  - email DNS classification, with an injected resolver covering all five states;
  - phone parsing and 422;
  - register CSV parsing, versions and match by date;
  - rule suggestions;
  - workflow guards (self-approval, 409, revision after approval);
  - report snapshot;
  - idempotency.
- Route tests: refused access, 422, 409 and the attachment hash.
- PRD §14 UAT scenarios that fall inside this slice become tests where they can.
- Browser walk-through in Edge of the three demo cases, from case to printed report.

## Left to the builder
- Component split, exact layout and copy within the existing visual language.
- Fixture profile details, CSV column order (documented in the template).
