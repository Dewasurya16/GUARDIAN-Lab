# Data Breach: leaked-data search and remediation report — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An analyst enters one of the institution's domains. GUARDIAN lists the leaked accounts from
OsintCat, masked and ranked by severity, with actions, and prints an A4 remediation report.

**Architecture:**
- Pure modules in `src/features/data-breach/` do the work: domain check, record normalization, masking,
  grouping and actions, and the report view.
- `src/lib/tools/osintcat-breach.ts` calls the two OsintCat endpoints.
- A route handler joins them, then audits.
- A static page `/dashboard/modules/data-breach` shows the results, and `/report/data-breach` prints
  them. The report data is handed over through `sessionStorage`, like `/report/identity`.

**Tech Stack:** Next.js 15 route handlers and app router, React 19, zod, vitest (node env, no DOM),
Playwright-core with Edge for the browser check.

**Spec:** `docs/superpowers/specs/2026-12-05-data-breach-design.md`

## Global Constraints
- **Allowed domains:** only domains in `BREACH_DOMAINS` (comma-separated) and their subdomains. An empty
  list refuses every real search.
- **OsintCat**
  - Base URL `https://www.osintcat.net/api`, header `X-API-KEY: <OSINTCAT_API_KEY>`.
  - Endpoints `GET /domain?query=<domain>` (fallback `GET /breach?query=<domain>` on 410) and
    `GET /database-search?query=<domain>&type=domain`.
  - Timeout 30 s per source.
- **Limits**
  - At most 5,000 records per source.
  - At most 1,000 rows in the printed findings list.
  - 3 real searches per analyst per 10 minutes (demo runs are not counted).
- **Masking**
  - No full plaintext password leaves `buildBreachReport`: not in a response, the report, a log, audit
    metadata or disk.
  - Address, date of birth, national ID, IP and unknown fields are shown by type only.
  - Phones keep the first 4 and last 3 digits.
- **Audit**
  - `dataClassification: "internal_sensitive"`.
  - Metadata never holds an account, a name or a password.
- **Tests:** they never call OsintCat; `fetch` is injected or mocked.
- **Nara:** results sit inside `data-assistant-private` and never enter `snapshotPage`.
- **Copy and dependencies:** UI copy in Indonesian; no new npm dependencies.
- **Commits:** none unless the user asks (standing instruction). The "Commit" steps below are skipped.
- **Demo:** domain `instansi.example`, labelled "DATA CONTOH" in the UI and on every printed page.

## Review Focus
1. **Mixed rows.** A breach or stealer response mixes in rows of other domains (combo lists do this).
   Only rows whose e-mail, login or URL host is under the searched domain are kept. Test in Task 2.
2. **Empty-looking passwords.** A record whose password is `""`, `null`, `"N/A"` or `"-"` must not count
   as a leaked password or raise the severity. Test in Task 2.
3. **Messy input.** `" HTTPS://Instansi.GO.ID./login "` normalizes to `instansi.go.id` and is allowed.
   `instansi.go.id.evil.com` and `evilinstansi.go.id` are refused. Test in Task 1.
4. **Non-JSON 200.** OsintCat answers 200 with HTML or bad JSON (maintenance page). The source is
   "gangguan", not "tidak ada hasil", and the conclusion says the result is incomplete. Test in Task 4.
5. **Oversized report.** 1,200 accounts do not break the report page: the list shows 1,000 with a note.
   When `sessionStorage` refuses the data, the analyst sees a clear message. Test in Task 8 (view
   builder); browser check in Task 9.

---

### Task 1: Domain allowlist

**Files:**
- Create: `src/features/data-breach/domain.ts`
- Test: `tests/data-breach.test.ts`

**Interfaces:**
- Produces:
  - `parseAllowedDomains(raw: string | undefined): string[]`: trimmed, lowercased, a trailing dot
    removed, empty entries dropped, unique.
  - `normalizeDomainInput(input: string): string | null`:
    - strips scheme, credentials, path, query, port and a trailing dot;
    - lowercases, then applies `domainToASCII` from `node:url`;
    - returns `null` for IPv4/IPv6, wildcards, anything with `@`, and hosts without a dot.
  - `isAllowedDomain(domain: string, allowed: string[]): boolean`: equal to an entry, or ends with
    `"." + entry`.

- [ ] **Step 1: Write the failing tests** (`describe("data breach domain")`)
  - `parseAllowedDomains(" Instansi.GO.id., ,contoh.go.id,instansi.go.id ")` →
    `["instansi.go.id", "contoh.go.id"]`.
  - `normalizeDomainInput(" HTTPS://Instansi.GO.ID./login?x=1 ")` → `"instansi.go.id"`.
  - `normalizeDomainInput("mail.instansi.go.id:8443")` → `"mail.instansi.go.id"`.
  - `normalizeDomainInput(value)` is `null` for each of:
    - `"10.0.0.1"`;
    - `"[::1]"`;
    - `"*.instansi.go.id"`;
    - `"admin@instansi.go.id"`;
    - `"localhost"`;
    - `""`.
  - `isAllowedDomain` with `allowed = ["instansi.go.id"]`:
    - true for `"instansi.go.id"` and `"mail.instansi.go.id"`;
    - false for `"instansi.go.id.evil.com"` and `"evilinstansi.go.id"`;
    - false for anything when `allowed` is `[]`.
- [ ] **Step 2:** Run `npx vitest run tests/data-breach.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement `domain.ts`. Parse with `new URL(hasScheme ? input : "https://" + input)`.
  Return `null` on a throw, or when `url.username || url.password` is set.
- [ ] **Step 4:** Run the same command. Expected: PASS.

### Task 2: Types, record normalization and masking

**Files:**
- Create: `src/features/data-breach/types.ts`
- Create: `src/features/data-breach/normalize.ts`
- Test: `tests/data-breach.test.ts` (append)

**Interfaces:**
- Produces (`types.ts`):
  ```ts
  export type Severity = "kritis" | "tinggi" | "sedang" | "rendah";
  export type SourceId = "breach_db" | "stealer_logs";
  export type SourceStatus = "berhasil" | "tidak_ada_hasil" | "akses_ditolak" | "kuota_habis" | "gangguan" | "belum_dikonfigurasi";
  export interface SourceResult { id: SourceId; status: SourceStatus; message: string; records: number }
  export type DataType = "email" | "username" | "kata_sandi" | "hash" | "nama" | "telepon" | "alamat" | "tanggal_lahir" | "ip" | "nik" | "lainnya";
  export type HashType = "bcrypt" | "md5" | "sha1" | "sha256" | "lainnya";
  /** Server-only. Holds the plaintext password; never serialized to a client. */
  export interface LeakRecord { source: SourceId; account: string; name?: string; password?: string; hashType?: HashType;
    phone?: string; dataTypes: DataType[]; system?: string; origin?: string; date?: string }
  export interface BreachFinding { account: string; name?: string; severity: Severity; dataTypes: DataType[];
    password?: { masked: string; length: number; sharedWith: number }; hashTypes: HashType[]; phoneMasked?: string;
    systems: string[]; sources: string[]; lastSeen?: string; actions: string[] }
  export interface BreachReport { id: string; domain: string; demo: boolean; searchedAt: string; sources: SourceResult[];
    findings: BreachFinding[]; counts: Record<Severity, number>; conclusion: string; complete: boolean;
    generalActions: string[]; capped: boolean }
  export const BREACH_REPORT_STORAGE_KEY = "guardian:data-breach-report";
  export const DATA_TYPE_LABEL: Record<DataType, string>; // Indonesian labels, e.g. kata_sandi → "kata sandi"
  ```
- Produces (`normalize.ts`):
  - `belongsTo(domain: string, value: string): boolean`: the e-mail domain, or the URL/host, is
    `domain` or under it.
  - `normalizeBreachRows(rows: unknown[], domain: string): LeakRecord[]`.
  - `normalizeStealerRows(rows: unknown[], domain: string): LeakRecord[]`.
  - `maskPassword(pw: string): { masked: string; length: number }`.
  - `maskPhone(phone: string): string`.
  - `detectHashType(value: string): HashType`.
  - `cleanUrl(raw: string): string | null`: scheme, host and path only; http/https only.
  - `isUsablePassword(value: unknown): value is string`: a non-empty string after trim, and not one of
    `n/a`, `na`, `null`, `none`, `-`, `?` (case-insensitive).

- [ ] **Step 1: Write the failing tests** (`describe("data breach normalize")`)
  - `maskPassword("hunter22")` → `{ masked: "h••••••2", length: 8 }`;
    `maskPassword("abc12")` → `{ masked: "•••••", length: 5 }`.
  - `maskPhone("+62 812-3456-7890")` → `"+628••••••890"`. Rule: keep the first 4 and last 3 digits,
    keep a leading `+`, bullets in between.
  - `detectHashType` mapping:

    | Input | Result |
    |---|---|
    | `"$2b$10$..."` | `"bcrypt"` |
    | 32 hex | `"md5"` |
    | 40 hex | `"sha1"` |
    | 64 hex | `"sha256"` |
    | `"abc"` | `"lainnya"` |

  - `cleanUrl("https://mail.instansi.go.id/login?token=x#a")` → `"https://mail.instansi.go.id/login"`.
    `cleanUrl("javascript:alert(1)")` → `null`.
  - `normalizeBreachRows` reads aliases case-insensitively. Input:
    ```ts
    [{ Email: "Budi@Instansi.go.id", Password: "rahasia123", Name: "Budi", Phone: "081234567890",
       Address: "Jl. X", DOB: "1990-01-01", source_db: "ExampleLeak 2023", date: "2023-04-01" }]
    ```
    The result has:
    - `account` `"budi@instansi.go.id"`, `password` `"rahasia123"`, `name` `"Budi"`, `origin`
      `"ExampleLeak 2023"`;
    - `dataTypes` containing `email`, `kata_sandi`, `nama`, `telepon`, `alamat` and `tanggal_lahir`.
  - An unknown field `{ email: "a@instansi.go.id", favourite_color: "blue" }` adds `"lainnya"`, and the
    record never contains the value `"blue"` (`JSON.stringify`).
  - Rows with hashes: `{ email, hash: <32 hex> }` → `hashType "md5"`, `dataTypes` containing `"hash"`,
    no `password`.
  - Relevance (Review Focus 1): a row with `email: "x@gmail.com"` and no URL under the domain is
    dropped.
  - Empty-looking passwords (Review Focus 2): `password` of `""`, `null`, `"N/A"` or `"-"` → no
    `password` and no `kata_sandi` type.
  - Stealer rows, both shapes:
    - `{ url: "https://mail.instansi.go.id/login?sid=1", login: "andi@instansi.go.id", password: "P@ss:word1", date: "2025-11-02" }`;
    - the string `"https://mail.instansi.go.id/login:andi@instansi.go.id:Pass1234"`.

    Each gives `source "stealer_logs"`, `system` `"https://mail.instansi.go.id/login"` and the right
    password. For the object shape the password is `"P@ss:word1"`.
  - A stealer row whose login is `andi@gmail.com` but whose URL host is `sso.instansi.go.id` is kept;
    the URL makes it relevant.
- [ ] **Step 2:** Run `npx vitest run tests/data-breach.test.ts`. Expected: FAIL on the new tests.
- [ ] **Step 3:** Implement `types.ts` and `normalize.ts`.
  - Keys are lowercased once per row.
  - Field aliases are those in the spec's "Normalizing records".
  - A string stealer row is split from the right:
    ```ts
    const b = line.lastIndexOf(":"), a = line.lastIndexOf(":", b - 1);
    // url = line.slice(0, a), login = line.slice(a + 1, b), password = line.slice(b + 1)
    ```
    Reject the line when `a <= "https://".length`.
  - The account is the e-mail lowercased, else the username or login as given.
- [ ] **Step 4:** Run the tests. Expected: PASS.

### Task 3: Findings, severity, actions, conclusion, demo data

**Files:**
- Create: `src/features/data-breach/actions.ts`
- Create: `src/features/data-breach/report.ts`
- Create: `src/features/data-breach/demo.ts`
- Test: `tests/data-breach.test.ts` (append)

**Interfaces:**
- Consumes: `LeakRecord`, `SourceResult`, `BreachFinding`, `BreachReport` and `maskPassword`/`maskPhone`
  from Task 2.
- Produces:
  - `accountActions(f: Pick<BreachFinding, "severity" | "hashTypes" | "systems">): string[]`: the
    spec's per-severity actions. `sedang` with a weak hash (md5, sha1, lainnya) forces a reset.
  - `generalActions(input: { findings: BreachFinding[]; records: LeakRecord[]; domain: string }): string[]`:
    - an internal-system leak adds the UU PDP 27/2022 Pasal 46 notice (3×24 hours) and the takedown step;
    - a third-party leak adds the policy reminder;
    - a password with `sharedWith + 1 >= 3` adds the default-password check;
    - always adds "Aktifkan MFA untuk semua akun yang terdampak" when any finding has a password.
  - `isInternalOrigin(record: LeakRecord, domain: string): boolean`: `record.source === "breach_db"`
    and either `record.system` belongs to the domain, or `record.origin` (lowercased) contains the
    domain's first label.
  - `conclusionFor(sources: SourceResult[], accounts: number): { text: string; complete: boolean }`:
    - complete only when every source is `berhasil` or `tidak_ada_hasil`;
    - text when complete: `"Ditemukan N akun terdampak."` or `"Tidak ditemukan kebocoran untuk domain ini."`;
    - text otherwise: `"Hasil belum lengkap: <label sumber> <label status>[, …]. Jangan simpulkan aman."`.
  - `buildBreachReport(input: { domain: string; demo: boolean; sources: SourceResult[]; records: LeakRecord[]; capped: boolean; now?: Date }): BreachReport`.
    - Groups records by account, case-insensitively.
    - Severity rules:

      | Severity | When |
      |---|---|
      | kritis | Any stealer record with a password |
      | tinggi | A breach record with a password |
      | sedang | A hash only |
      | rendah | Otherwise |

    - `password` comes from the most recent record with one.
    - `sharedWith` counts the other accounts with the same password, compared by HMAC-SHA256 under
      `crypto.randomBytes(32)` created inside the call.
    - `systems` are unique cleaned URLs; `sources` are unique `origin` values or the source label.
    - `lastSeen` is the max date.
    - Sorted by severity, then `lastSeen` descending.
    - `id` is `DB-YYYYMMDD-HHMM-XXXX` (4 random hex characters, upper case) in local time.
  - `SOURCE_LABEL: Record<SourceId, string>` (`breach_db` → "Database kebocoran", `stealer_logs` →
    "Log infostealer") and `STATUS_LABEL: Record<SourceStatus, string>`.
  - `DEMO_DOMAIN = "instansi.example"`.
  - `demoRows(): { breach: unknown[]; stealer: unknown[] }`: about 12 fictitious accounts in raw
    OsintCat shapes, covering:
    - every severity;
    - one password shared by 3 accounts;
    - an MD5 hash;
    - a string-shaped stealer line;
    - one origin `"Portal Instansi Example 2024"` (internal);
    - one unrelated `@gmail.com` row that must be filtered out.

- [ ] **Step 1: Write the failing tests** (`describe("data breach report")`)
  - From the demo rows, normalized and built with both sources `berhasil`:
    - every severity has at least one account;
    - the `@gmail.com` row is absent;
    - `JSON.stringify(report)` contains none of the demo plaintext passwords and no full phone number.
      This test reads the raw values from `demoRows()`.
  - Severity:
    - a stealer record with a password beats a breach record with a password for the same account
      (`kritis`);
    - hash-only gives `sedang`;
    - personal data only gives `rendah`.
  - The account sharing a password with 2 others has `password.sharedWith === 2`, and
    `generalActions` contains the default-password check.
  - The internal origin gives an action containing `"3×24 jam"` and `"UU No. 27 Tahun 2022"`.
  - `conclusionFor`:
    - `[berhasil, gangguan]` with 0 accounts → `complete: false`, and the text contains
      `"Hasil belum lengkap"`, not `"Tidak ditemukan"`;
    - `[tidak_ada_hasil, tidak_ada_hasil]` → `"Tidak ditemukan kebocoran untuk domain ini."`.
  - `report.id` matches `/^DB-\d{8}-\d{4}-[0-9A-F]{4}$/`.
  - `report.counts` sums to `findings.length`.
- [ ] **Step 2:** Run `npx vitest run tests/data-breach.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the three files.
- [ ] **Step 4:** Run the tests. Expected: PASS.

### Task 4: OsintCat client

**Files:**
- Create: `src/lib/tools/osintcat-breach.ts`
- Test: `tests/osintcat-breach.test.ts`

**Interfaces:**
- Consumes: `SourceId`, `SourceResult` from Task 2.
- Produces:
  - `fetchDomainLeaks(domain: string, opts: { apiKey?: string; fetchImpl?: typeof fetch; timeoutMs?: number; maxRecords?: number }): Promise<{ sources: SourceResult[]; breachRows: unknown[]; stealerRows: unknown[]; capped: boolean }>`.
    - Defaults: `timeoutMs` 30 000, `maxRecords` 5 000.
    - Both sources are fetched in parallel with `Promise.allSettled`.
    - Without `apiKey`, both sources are `belum_dikonfigurasi` and no fetch is made.
  - `sourceFromResponse(id: SourceId, status: number, body: unknown, records: number): SourceResult`:

    | Status | Result |
    |---|---|
    | 200 with records | `berhasil` |
    | 200 with 0 records, or 404 | `tidak_ada_hasil` |
    | 401, or 403 | `akses_ditolak`. The message names `UPGRADE_REQUIRED` ("Paket OsintCat tanpa akses API"), `insufficient_scope` ("Kunci API tidak punya izin osint:read") or an invalid key. |
    | 402, or 429 | `kuota_habis` |
    | 424, 5xx or anything else | `gangguan` |

- [ ] **Step 1: Write the failing tests.** Every test injects `fetchImpl` and records the calls.
  - The request goes to `https://www.osintcat.net/api/domain?query=instansi.go.id` and
    `https://www.osintcat.net/api/database-search?query=instansi.go.id&type=domain`, with header
    `X-API-KEY`.
  - An array body on `/domain` gives `breachRows` of the same length.
  - `{ results: [...], results_count }` on `/database-search` gives `stealerRows`.
  - 410 `{ code: "ENDPOINT_RETIRED" }` on `/domain` retries `/breach?query=instansi.go.id` and reads
    `breach_data`.
  - 403 `{ error: "UPGRADE_REQUIRED" }` → `akses_ditolak`, with a message containing "tanpa akses API".
  - 429 `{ error: "LIMIT_REACHED" }` → `kuota_habis`.
  - 404 → `tidak_ada_hasil`.
  - A 200 with an HTML body (`"<html>maintenance"`) → `gangguan` (Review Focus 4).
  - A fetch that rejects with `AbortError` → `gangguan`.
  - One source failing does not change the other's `berhasil`.
  - 6,000 rows → 5,000 kept and `capped: true`.
  - No API key → no fetch call; both statuses are `belum_dikonfigurasi`.
  - No message or result contains the API key string.
- [ ] **Step 2:** Run `npx vitest run tests/osintcat-breach.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the client.
  - Read bodies with `res.text()` then `JSON.parse` in a try block.
  - Use `AbortSignal.timeout(timeoutMs)`.
- [ ] **Step 4:** Run the tests. Expected: PASS.

### Task 5: API routes (search and export audit)

**Files:**
- Create: `src/app/api/modules/data-breach/route.ts`
- Create: `src/app/api/modules/data-breach/export/route.ts`
- Test: `tests/data-breach-route.test.ts`

**Interfaces:**
- Consumes:
  - Tasks 1–4;
  - `getCurrentAnalystSession`;
  - `isSameOrigin`;
  - `getSocWorkspaceRepository().appendAuditLog`.
- Produces:
  - `POST /api/modules/data-breach`
    - body `{ domain: string (1..253), demo?: boolean }`;
    - responds `{ requestId, data: BreachReport }` with `Cache-Control: no-store`.
  - `POST /api/modules/data-breach/export`
    - body `{ reportId: /^DB-\d{8}-\d{4}-[0-9A-F]{4}$/, domain, demo: boolean, counts: Record<Severity, number> }`;
    - responds 204.
  - Error body as the other routes: `{ error: { code, message, requestId } }`.
  - Audit actions:
    - `data_breach_search_executed`;
    - `data_breach_search_refused`;
    - `data_breach_report_exported`.

    All use `resourceType: "breach_domain"`, `resourceId: domain` and
    `dataClassification: "internal_sensitive"`. Metadata holds counts, source statuses, `demo` and
    `actorRole` only.

- [ ] **Step 1: Write the failing tests.** Mock the session, repository and `@/lib/tools/osintcat-breach`
  as in `tests/identity-osint-route.test.ts`. Set `process.env.BREACH_DOMAINS = "instansi.go.id"` and
  `OSINTCAT_API_KEY = "test-key"` in `beforeEach`.
  - Unauthenticated → 401; inactive → 403. No lookup and no audit.
  - `Origin: https://evil.test` → 403 and no lookup.
  - Malformed JSON → 422. `{ domain: "10.0.0.1" }` → 422.
  - `{ domain: "other.go.id" }` → 403 `DOMAIN_NOT_ALLOWED`, with an audit entry
    `data_breach_search_refused` and no lookup.
  - `BREACH_DOMAINS` empty → 403 `DOMAIN_NOT_ALLOWED` for `instansi.go.id`.
  - An allowed search:
    - 200, `no-store`, and `data.domain === "instansi.go.id"`;
    - the lookup was called with `("instansi.go.id", { apiKey: "test-key" })`;
    - the audit metadata JSON contains no account e-mail from the mocked rows and no password.
  - The 4th real search within 10 minutes by the same user → 429 with `Retry-After`. Demo runs are
    not counted.
  - `{ demo: true, domain: "anything" }` → 200 with `data.demo === true` and
    `data.domain === "instansi.example"`. No lookup, even with `BREACH_DOMAINS` empty.
  - Export:
    - a valid body → 204 and audit `data_breach_report_exported`;
    - a bad `reportId` → 422;
    - unauthenticated → 401;
    - cross-origin → 403.
- [ ] **Step 2:** Run `npx vitest run tests/data-breach-route.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement both routes.
  - `export const runtime = "nodejs"`.
  - The per-user limit is an in-memory `Map`, as in `src/app/api/modules/osint/route.ts`. Prune it at
    1,024 entries.
  - An audit failure does not fail the search. It adds a limitation line to the report's `conclusion`,
    as the OSINT route does.
- [ ] **Step 4:** Run the tests. Expected: PASS.

### Task 6: Keep results out of Nara's page snapshot

**Files:**
- Modify: `src/components/assistant/page-awareness.ts` (`visible`, `snapshotPage`)
- Test: `tests/page-awareness-private.test.ts`

**Interfaces:**
- Produces:
  - `PRIVATE_SELECTOR = "[data-assistant-private]"`.
  - `stripPrivateText(body: string, privateTexts: string[]): string`: removes every non-empty trimmed
    private text from `body`. It returns `""` (fail closed) when any of them is not found verbatim.

- [ ] **Step 1: Write the failing tests** (pure function, node env)
  - `stripPrivateText("Data Breach\nbudi@instansi.go.id kritis\nCari", ["budi@instansi.go.id kritis"])`
    → a string without `"budi@"`, still containing `"Data Breach"` and `"Cari"`.
  - When a private text is not found verbatim → `""`.
  - `[]` or `["  "]` → the body unchanged.
- [ ] **Step 2:** Run `npx vitest run tests/page-awareness-private.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
  - `visible(el)` also returns false for `el.closest(PRIVATE_SELECTOR)`. This covers fields, headings,
    run buttons and controls.
  - `snapshotPage` computes the body text as `stripPrivateText(main.innerText.replace(panelText, ""), privateEls.map(e => e.innerText))`.
- [ ] **Step 4:** Run the test file and `npx vitest run tests/assistant.test.ts`. Expected: PASS.

### Task 7: Workspace page, sidebar and Nara catalog

**Files:**
- Create: `src/app/dashboard/modules/data-breach/page.tsx` (server component)
- Create: `src/app/dashboard/modules/data-breach/data-breach-workspace.tsx` (client)
- Modify: `src/components/layout/soc-shell.tsx` (nav item, heading "Modul Sensor")
- Modify: `src/features/assistant/catalog.ts` (feature `data-breach`)
- Test: `tests/assistant.test.ts` (append one test)

**Interfaces:**
- Consumes:
  - `parseAllowedDomains`, `BREACH_REPORT_STORAGE_KEY`, `BreachReport`, `DATA_TYPE_LABEL`,
    `SOURCE_LABEL`, `STATUS_LABEL`;
  - `useAssistantPrefill`, `PrefillNotice`.
- Produces:
  - `DataBreachWorkspace({ domains: string[]; configured: boolean })`.
  - Catalog entry:
    - id `data-breach`, title `"Data Breach: Kebocoran Data Domain"`, href
      `/dashboard/modules/data-breach`;
    - description `"Cari data bocor (akun, kata sandi, data pribadi) untuk domain instansi dan buat laporan PDF tindakan."`;
    - keywords `["kebocoran", "bocor", "data bocor", "breach", "leak", "kredensial", "kata sandi bocor", "data pribadi"]`;
    - fields `[{ name: "domain", label: "Domain instansi", kind: "domain_ip_url" }]`.

- [ ] **Step 1: Write the failing test** in `tests/assistant.test.ts`. `fallbackRoute("cek kebocoran data domain instansi.go.id")`
  returns a `fill` action whose `href` starts with `/dashboard/modules/data-breach?assistant=1` and
  contains `domain=instansi.go.id`.
- [ ] **Step 2:** Run `npx vitest run tests/assistant.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement the catalog entry, the page and the workspace.**
  - **Page:** checks the session like the other dashboard pages (the middleware already guards
    `/dashboard`). It passes `domains = parseAllowedDomains(process.env.BREACH_DOMAINS)` and
    `configured = domains.length > 0 && !!process.env.OSINTCAT_API_KEY`.
  - **Form**
    - Domain `input` with `list` → `datalist` of domains; label "Domain instansi"; prefill from
      `domain`.
    - "Cari kebocoran" button with `data-assistant-action="run"`.
    - "Coba data contoh" button.
    - Hint "Setiap pencarian memakai 2 lookup OsintCat."
    - When not configured, a notice that names `BREACH_DOMAINS` or `OSINTCAT_API_KEY`. The demo button
      still works.
  - **Results**, inside `<section data-assistant-private aria-label="Hasil Data Breach">`:
    - a "DATA CONTOH" banner for demo results;
    - the conclusion, with a warning tone when `!complete`;
    - severity count cards (glyph plus text, never colour alone);
    - source status chips;
    - the general actions list;
    - the findings table with a severity filter (`select`), an account search, and 50 rows per page
      with Prev/Next.
  - **"Buat laporan PDF" button**
    - `sessionStorage.setItem(BREACH_REPORT_STORAGE_KEY, JSON.stringify(report))`. On a throw, show
      "Laporan terlalu besar untuk disiapkan di browser ini."
    - Then `fetch("/api/modules/data-breach/export", …)`, fire and forget.
    - Then `window.open("/report/data-breach", "_blank")`. When it returns `null`, show the pop-up
      message as in `profile-panel.tsx`.
  - **Sidebar:** `{ href: "/dashboard/modules/data-breach", label: "Data Breach", tag: "LEAK" }`, and the
    heading "Modul Sensor".
- [ ] **Step 4:** Run `npx vitest run tests/assistant.test.ts` and `npx tsc --noEmit`. Expected: PASS
  and no errors.

### Task 8: Printable report

**Files:**
- Create: `src/features/data-breach/report-view.ts`
- Create: `src/app/report/data-breach/page.tsx`
- Create: `src/app/report/data-breach/report-client.tsx`
- Create: `src/app/report/data-breach/breach-report.css`
- Test: `tests/data-breach.test.ts` (append)

**Interfaces:**
- Consumes: `BreachReport`, the labels, `BREACH_REPORT_STORAGE_KEY`.
- Produces:
  - `MAX_PRINTED_FINDINGS = 1000`.
  - `isBreachReport(value: unknown): value is BreachReport`: a structural check of `id`, `domain`,
    `findings[]`, `sources[]` and `counts`.
  - `buildBreachReportView(report: BreachReport, analyst: string, now?: Date): BreachReportView`, where:
    ```ts
    interface BreachReportView {
      header: { title: string; number: string; domain: string; printedAt: string; analyst: string; classification: string; demo: boolean };
      summary: { severity: Severity; label: string; count: number }[];
      conclusion: string;
      complete: boolean;
      actionPlan: { group: string; items: string[] }[];
      findings: BreachFinding[];
      omitted: number;
      sources: { label: string; status: string; message: string; records: number }[];
      limits: string[];
    }
    ```
    - `title` is "Laporan Temuan Kebocoran Data".
    - `classification` is "RAHASIA — penggunaan internal".
    - `printedAt` uses `toLocaleString("id-ID", { dateStyle: "long", timeStyle: "short", timeZoneName: "short" })`.
    - `actionPlan` has a "Tindakan umum" group, then one group per severity present, each with unique
      actions.
    - `limits` always contains the masking note. It adds the cap note when `capped`, and the
      incomplete-result note when `!complete`.

- [ ] **Step 1: Write the failing tests**
  - A demo report gives:
    - `header.demo === true`;
    - `summary` with 4 entries in the order kritis, tinggi, sedang, rendah;
    - `actionPlan[0].group === "Tindakan umum"`.
  - A report with 1,200 findings → `findings.length === 1000` and `omitted === 200` (Review Focus 5).
  - `isBreachReport({})` is false; a built report is true.
- [ ] **Step 2:** Run `npx vitest run tests/data-breach.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement the view and the page.**
  - **Page:** session check as `src/app/report/identity/page.tsx`, with
    `robots: { index: false, follow: false }`.
  - **Client data:** read `sessionStorage`, with the `window.opener` fallback of the identity report.
    Without data, show "Buka laporan dari halaman Data Breach."
  - **Styles:** import `../identity/report.css` and reuse the `pr-*` classes (screen, toolbar, paper,
    cover). `breach-report.css` adds only:
    - the findings table;
    - checkbox cells;
    - the sign-off grid;
    - a repeated "DATA CONTOH" mark in print (`position: fixed` in `@media print`);
    - `@page { size: A4; margin: 12mm }`.
  - **Sections, in order:**
    1. cover/header;
    2. Ringkasan;
    3. Rencana tindakan (table: ☐, Tindakan, PIC, Tenggat);
    4. Daftar temuan;
    5. Sumber & keterbatasan;
    6. Pengesahan (Disusun oleh / Diperiksa oleh / Disetujui oleh; name, date and signature lines).
  - **Print button:** "Cetak / Simpan PDF" calls `window.print()`; the toolbar is hidden in print.
- [ ] **Step 4:** Run the tests and `npx tsc --noEmit`. Expected: PASS and no errors.

### Task 9: Docs, configuration and browser check

**Files:**
- Modify: `.env.example` (after `OSINTCAT_API_KEY`)
- Modify: `README.md` (Core Capabilities item 7)
- Modify: `docs/specs/ai-assistant.md` (privacy marker line under "Pengaman lain")
- Scratch: `…/scratchpad/breach/e2e.mjs`

- [ ] **Step 1: Docs**
  - `.env.example`: `BREACH_DOMAINS=` with a comment. The comment says:
    - these are the institution's own domains, comma-separated;
    - an empty list blocks real searches;
    - each search uses 2 OsintCat lookups, which may be charged after the allowance;
    - Free and Starter plans have no API access.

    The `OSINTCAT_API_KEY` comment is updated: used by Data Breach, needs scope `osint:read`.
  - README item 7, "Data Breach (`/dashboard/modules/data-breach`)": sources, allowlist, masking,
    severities, report, demo data, Nara privacy.
  - `docs/specs/ai-assistant.md`: content inside `data-assistant-private` (Data Breach results) is never
    read or sent to Aivene.
- [ ] **Step 2: Full checks**
  - Run `npx vitest run`, `npx tsc --noEmit` and
    `npx eslint src tests --ext .ts,.tsx` (repo-wide lint is noisy from `.data/apt-build`).
  - Expected: all tests pass, tsc clean, no lint errors in the changed files.
  - Restore `tsconfig.json` if `next dev` touched it.
- [ ] **Step 3: Browser check (Edge, isolated server)**
  - **Setup:** the isolated server on port 3120 (`NEXT_DIST_DIR=.next-osint-test`, placeholder Supabase,
    simulation login `soc_analyst`).
  - **Workspace:**
    1. open `/dashboard/modules/data-breach`;
    2. click "Coba data contoh";
    3. expect the conclusion, the 4 severity cards and the table;
    4. filter on "Kritis";
    5. take a screenshot.
  - **Report:**
    1. click "Buat laporan PDF";
    2. on the new tab, expect the 6 sections and "DATA CONTOH";
    3. run `page.pdf({ format: "A4" })` to the scratchpad;
    4. take a screenshot.
  - **Masking:** assert that the network JSON and the report `innerText` contain none of the
    `demoRows()` plaintext passwords.
  - **Nara:** assert that `document.querySelector("[data-assistant-private]")` wraps the table.
  - **Cleanup:** stop the server; delete `.next-osint-test` and `.data/sim-store.json`; restore
    `tsconfig.json`.
- [ ] **Step 4: Live smoke (only with the user's go-ahead)**
  - Preconditions: `BREACH_DOMAINS` is filled and the user agrees.
  - Run one real search; it costs 2 lookups.
  - Report the source statuses and any unmapped field names. Never report values.
