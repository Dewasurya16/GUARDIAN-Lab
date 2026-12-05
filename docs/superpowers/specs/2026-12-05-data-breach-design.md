# Data Breach: leaked-data search and remediation report (design)

## Intent
SOC analysts must close leaked data as soon as they find it. The analyst enters one of the
institution's domains. GUARDIAN finds leaked records tied to that domain (personal data, usernames,
passwords) and produces a printable PDF report. The report drives the remediation: which accounts to
reset, which devices to clean, who to notify.

## Goals
- A new module page **Data Breach** at `/dashboard/modules/data-breach`, listed in the sidebar with the
  other modules (tag `LEAK`).
- Input: one domain. Only domains in `BREACH_DOMAINS` and their subdomains are accepted (user's choice).
- Two OsintCat sources per search:
  - breach databases (`/api/domain`): e-mail, username, password or hash, name, phone, IP, breach name;
  - infostealer logs and combo lists (`/api/database-search?type=domain`): login URL, login, password,
    date collected.
- Findings grouped per account, each with:
  - a severity;
  - the types of data leaked;
  - sources and dates;
  - the systems affected;
  - a recommended action.
- A printable A4 report ("Cetak / Simpan PDF") with:
  - a summary;
  - an action checklist;
  - all findings;
  - sources and limits;
  - sign-off lines.
- An audit-log entry for every search, every refused search and every report export.
- Nara can open the page, fill the domain and run the search after a spoken "ya". She never sees the
  results.
- A "Coba data contoh" run on synthetic data, for training and demos.

## Non-goals
- Remediation tracking on the server (a status or assignee per finding). The printed checklist carries
  this for now.
- Scheduled monitoring and alerts.
- Other providers:
  - HIBP domain search needs a paid subscription plus domain verification, and gives no passwords;
  - Hudson Rock's free tier gives counts, not accounts.
- Telegram bot and MCP access to this feature.
- AI summaries.
- Search by e-mail, username or phone. The identity OSINT tab covers people.
- Creating an incident automatically.

## Anti-goals (failure even if it "works")
- A full plaintext password reaching any of these:
  - the browser;
  - the report;
  - the logs;
  - audit metadata;
  - disk.
- A search on a domain the institution does not own.
- Leaked data sent to an AI provider, for example through Nara's page snapshot to Aivene.
- "Tidak ditemukan kebocoran" shown when a source failed, was refused or was limited.
- A live (possibly paid) OsintCat call from the tests.

## Constraints
- **OsintCat API**
  - Base `https://www.osintcat.net/api`, header `X-API-KEY`; the key needs the `osint:read` scope.
  - Plans:
    - Free and Starter have no API access and answer 403 `UPGRADE_REQUIRED`.
    - Researcher allows 300 lookups a day.
    - After the daily allowance, lookups may be charged to the account balance.
  - Rate limit: 3 requests per second per account.
- **The user's key**
  - It is set in `.env.local` and lacks `account:read`, so the plan could not be checked.
  - The `/api/domain` page is missing from the docs index, but the official SDK v2.1.0 still has the
    endpoint.
- **Data stores**
  - `.env.local` has Supabase configured, so audit entries go to the live `audit_logs` table.
  - `dataClassification` is `internal_sensitive`.
- **Dependencies:** no new npm packages. OsintCat is called with `fetch`, like the other providers.
- **Look:** Indonesian UI copy in the existing dark theme. The report uses the light print style of the
  identity profile report.

## Approaches
**Data source**
- (a) **OsintCat, chosen.** The key is already configured. One provider covers both breach databases
  (Snusbase, LeakCheck, IntelX) and infostealer logs, per domain, with passwords.
- (b) HIBP domain search needs paid domain verification and returns only e-mails and breach names.
- (c) Hudson Rock free returns infection counts and sample URLs, with no account list to act on.

**Domain scope** (chosen by the user): only institution domains listed in `BREACH_DOMAINS`. Any other
domain is refused.

**Amendment (user, after the final review):** an Admin SOC may type any domain without editing
`.env.local`. The SOC Analyst stays held to `BREACH_DOMAINS`. For every role, the domain must be an
organisation's domain, not a bare public suffix such as `go.id` or `co.id` (422). The executed-search
audit carries `listed: true|false`. `OSINTCAT_API_KEY` stays in the environment, because it is a secret.

**Placement** (my call): its own module page rather than a tab inside OSINT. It is a different workflow
with its own report.

**Report** (my call): a browser print page, like the identity profile report. Data is handed over
through `sessionStorage`, and nothing is stored on the server. The alternatives were rejected:
- server-side PDF rendering needs a new library;
- stored reports would keep leaked data on disk.

## Design

### Configuration
- `BREACH_DOMAINS` is a comma-separated list of the institution's domains, trimmed and lowercased.
  - When it is empty, the page says "Belum ada domain instansi yang diizinkan. Minta Admin SOC mengisi
    `BREACH_DOMAINS`."
  - The API refuses every real search (fail closed).
- `OSINTCAT_API_KEY` already exists. Without it, both sources report "belum dikonfigurasi".
- `.env.example` documents both variables. It also notes that each search uses two OsintCat lookups,
  which may be charged once the allowance is used.

### Domain check (`src/features/data-breach/domain.ts`)
- Normalization:
  - trim and lowercase;
  - strip scheme, path, port and a trailing dot;
  - convert IDN to ASCII (`url.domainToASCII`).
- Refused input:
  - IPs, credentials (`user@host`), wildcards and anything that is not a hostname;
  - all of these answer 422.
- Allowed when the input equals an allowed domain or ends with `"." + allowed`.
  - `instansi.go.id.evil.com` is refused.
  - `evilinstansi.go.id` is refused.
- The query sent to OsintCat is the normalized input.
- A domain outside the list answers 403 `DOMAIN_NOT_ALLOWED`, with the message "Domain ini tidak terdaftar
  sebagai domain instansi." It is audited as `data_breach_search_refused`.

### API
**Form data:** the page (a server component) reads the allowed domains and whether the feature is
configured, then passes both to the form. `configured` is true when the key is set and the list is not
empty. No separate GET route is needed.

**`POST /api/modules/data-breach`**
- Both roles (`soc_analyst` and `admin`) may search.
- Request:
  - session required: 401 or 403, as in the other module routes;
  - `isSameOrigin` required, otherwise 403;
  - body `{ domain: string, demo?: boolean }`, validated with zod.
- Rate limit: 3 real searches per analyst per 10 minutes, then 429 with `Retry-After`. This protects
  the OsintCat allowance.
- `demo: true` returns the synthetic report for `instansi.example`. It ignores `domain`, makes no
  OsintCat call and is labelled `demo`.
- The two sources run in parallel, each with a 30 s timeout. One failing never stops the other.
- Response: the masked `BreachReport` (below), with `Cache-Control: no-store`.
- Audit `data_breach_search_executed` records only:
  - the domain;
  - account counts per severity;
  - source statuses;
  - the demo flag.
  It records no e-mails and no passwords.

**`POST /api/modules/data-breach/export`**
- Body `{ reportId, domain, counts, demo }`.
- Audits `data_breach_report_exported` and answers 204.
- Same session and same-origin checks as above.

### Source statuses
| Status | When |
|---|---|
| `berhasil` | 200 with records |
| `tidak ada hasil` | 404 or zero records |
| `akses ditolak` | 401 or 403. The message names the cause: invalid key, missing scope, or `UPGRADE_REQUIRED` (plan without API access). |
| `kuota habis` | 429 `LIMIT_REACHED`, 402 `INSUFFICIENT_BALANCE`, or 429 rate limit |
| `gangguan` | 424, 5xx, timeout or network error |
| `belum dikonfigurasi` | No key |

- When `/api/domain` answers 410 `ENDPOINT_RETIRED`, the breach source retries once with
  `/api/breach?query=<domain>`, which returns `breach_data[]`.
- The conclusion "Tidak ditemukan kebocoran" appears only when both sources are `berhasil` or
  `tidak ada hasil`. Any other mix reads "Hasil belum lengkap: <sumber> <status>".

### Normalizing records (`src/features/data-breach/normalize.ts`)
**Breach-database records**
- `/api/domain` returns a JSON array of records. The `/api/breach` fallback returns them in
  `breach_data[]`.
- Fields differ per breach, so they are matched case-insensitively:

  | Kind | Fields |
  |---|---|
  | Account | `email`; `username`, `user` or `login` |
  | Secret | `password` (plaintext); `hash` or `password_hash` (with `salt`) |
  | Name | `name`, `full_name`, or `first_name` with `last_name` |
  | Phone | `phone` |
  | Address | `address`, `city`, `zip` |
  | Date of birth | `dob`, `birthdate` |
  | IP | `ip`, `lastip` |
  | National ID | `nik`, `ssn`, `national_id` |
  | Origin | `source_db`, `database`, `source` or `breach`; `date` or `breach_date` |

- Any other field becomes the type "lainnya": its field name is kept and its value is dropped.

**Infostealer records**
- An object `{url, login, password, date}`.
- Or a string `url:login:password`, split on the last two colons, because the URL contains colons.

**Relevance filter:** a record is kept only when its e-mail domain, login domain or URL host is the
searched domain or one of its subdomains.

**Size cap:** at most 5,000 records per source. Above that, the report states that it was capped.

### Masking (on the server, before anything leaves the route)
| Data | Shown as |
|---|---|
| Plaintext password | First and last character plus the length: `a••••••3 (8 karakter)`. Below 6 characters, only bullets and the length. |
| Password hash | Its type only: bcrypt, MD5, SHA-1, SHA-256 or other. |
| Phone | First 4 and last 3 digits. |
| Address, date of birth, national ID, IP, other fields | Their type only, never the value. |
| Login URL | Scheme, host and path. Query and fragment are dropped because they can carry tokens. |
| E-mail, username, name | In full. They are the institution's own staff, and these are needed to reset and notify. |

**Shared passwords**
- The server flags a password used by several accounts.
- It compares HMAC values made with a random key created per request and then discarded.
- The report shows "Kata sandi sama dengan N akun lain". No fingerprint is ever returned.

### Severity per account
The highest level among the account's records applies.

| Level | When |
|---|---|
| Kritis | Password from an infostealer log (taken from an infected device) |
| Tinggi | Plaintext password in a breach database |
| Sedang | Password hash only |
| Rendah | Personal data only, no password |

Accounts are sorted by severity, then by the most recent date.

### Recommended actions (rules, `src/features/data-breach/actions.ts`)
**Per account**
- **Kritis:**
  - reset the password and end all sessions now;
  - isolate and scan the device the login came from;
  - review login logs of the affected URL since the collection date;
  - enable MFA.
- **Tinggi:**
  - force a password reset;
  - check whether the password is reused on internal systems;
  - enable MFA.
- **Sedang:**
  - for weak hashes (MD5, SHA-1, unsalted), force a reset;
  - otherwise, ask the user to change the password.
- **Rendah:**
  - notify the person;
  - watch for phishing that uses the leaked data.

**For the whole report**
- **Leak from an internal system.** This applies when a breach-database record's URL host is under the
  domain, or its breach name contains the domain's first label. Actions:
  - close or take down the exposed copy;
  - notify the data subjects and the authority in writing within 3×24 hours (UU No. 27/2022 tentang
    Pelindungan Data Pribadi, Pasal 46).
- **Leak from a third-party service.** This applies when staff used their work e-mail on an outside
  service. Action: a policy reminder not to reuse work e-mails or passwords outside.
- **Same password on 3 or more accounts.** Action: check the default-password policy.

### Types (`src/features/data-breach/types.ts`)
```ts
type Severity = "kritis" | "tinggi" | "sedang" | "rendah";
type SourceId = "breach_db" | "stealer_logs";
interface BreachFinding {
  account: string;
  name?: string;
  severity: Severity;
  dataTypes: string[];
  password?: { masked: string; length: number; sharedWith: number };
  hashTypes: string[];
  phoneMasked?: string;
  systems: string[];
  sources: string[];
  lastSeen?: string;
  actions: string[];
}
interface BreachReport {
  id: string;
  domain: string;
  demo: boolean;
  searchedAt: string;
  sources: { id: SourceId; status: string; message: string; records: number }[];
  findings: BreachFinding[];
  counts: Record<Severity, number>;
  conclusion: string;
  generalActions: string[];
  capped: boolean;
}
```

### UI (`DataBreachWorkspace`, static route `src/app/dashboard/modules/data-breach/page.tsx`)
**Form**
- A domain input with a `datalist` of the allowed domains.
- **Cari kebocoran**, a run button with `data-assistant-action="run"`.
- **Coba data contoh.**
- A note that each search uses two OsintCat lookups.

**Results**
- Summary cards:
  - the number of accounts per severity;
  - source statuses;
  - the conclusion.
- A findings table with these columns:
  - account;
  - severity badge, as glyph plus text;
  - data types;
  - masked password;
  - systems;
  - sources;
  - last seen;
  - actions.
- The table has a severity filter, a search on the account, and 50 rows per page.
- Demo results show a "DATA CONTOH" banner.

**Hidden from Nara**
- The results container carries a new marker, `data-assistant-private`.
- `snapshotPage` in `page-awareness.ts` leaves out text, fields and controls inside it, so findings
  never reach Aivene.
- The existing `data-assistant="off"` areas keep their current behaviour.

**Report button:** **Buat laporan PDF**
- saves the report in `sessionStorage`;
- posts the export audit;
- opens `/report/data-breach` in a new tab.

**Sidebar**
- New item "Data Breach", tag `LEAK`.
- The group heading "4 Modul Sensor" already lists five items. It becomes "Modul Sensor".

### Report (`/report/data-breach`)
**Page**
- It lives outside `/dashboard`, so the SOC shell is not printed.
- It checks the session like `/report/identity`.
- Its data comes from `sessionStorage`. Without data it says "Buka laporan dari halaman Data Breach."

**A4 print layout, in this order**
1. **Header:**
   - title "Laporan Temuan Kebocoran Data";
   - number `DB-YYYYMMDD-HHMM-XXXX`;
   - domain;
   - time with its zone;
   - analyst;
   - classification "RAHASIA — penggunaan internal".
2. **Ringkasan:**
   - accounts per severity;
   - source coverage;
   - the conclusion.
3. **Rencana tindakan:**
   - the general actions, then actions grouped by severity;
   - each with a checkbox, "PIC" and "Tenggat" columns left blank.
4. **Daftar temuan:**
   - every account, masked;
   - at most 1,000 rows, with a note if more.
5. **Sumber & keterbatasan:**
   - status per source;
   - the cap;
   - "masked by design".
6. **Pengesahan:**
   - Disusun oleh / Diperiksa oleh / Disetujui oleh, with blank name, date and signature lines.

**Behaviour**
- A **Cetak / Simpan PDF** button calls `window.print()` and is hidden in print.
- Demo reports carry "DATA CONTOH" on every page.
- The report content is built by a pure function (`buildBreachReportView`) so it can be tested.

### Nara
- **Catalog:** feature `data-breach` with field `domain` of kind `domain_ip_url`.
  - This existing kind is already picked out of speech by the fallback. The page and the API still
    refuse IPs and domains outside the list.
  - Keywords: kebocoran, bocor, data bocor, breach, leak, kredensial, kata sandi bocor, data pribadi.
- **Prefill:** `?assistant=1&domain=…`.
- **Running:** a search runs only after "ya", because it uses a run button.
- **Results:** they never enter her snapshot (see above).
- **Docs:** README and `docs/specs/ai-assistant.md` mention the feature.

### Synthetic demo (`src/features/data-breach/demo.ts`)
- Domain `instansi.example` (reserved TLD, RFC 2606).
- About 12 fictitious accounts covering every severity:
  - an infostealer login on `https://mail.instansi.example/login`;
  - a plaintext password shared by 3 accounts;
  - an MD5 hash;
  - personal-data-only rows;
  - one record from an "internal system" breach.
- The fixture goes through the same normalize, mask, severity and action code as live data.

## Testing
**Unit**
- Domain:
  - subdomain allowed;
  - look-alikes refused;
  - IP and credentials refused;
  - an empty list refuses everything.
- Normalization:
  - both record shapes;
  - stealer strings with `https://`;
  - the relevance filter;
  - the cap.
- Masking: the serialized report never contains any fixture plaintext password, address, national ID or
  full phone number.
- Shared-password detection, severity and actions.
- Status mapping:
  - 403 `UPGRADE_REQUIRED`, 429, 402, 424, timeout;
  - 404 maps to "tidak ada hasil";
  - 410 falls back to the breach source.
- The "no leak" conclusion appears only with full coverage.
- `buildBreachReportView`.

**Routes**
- 401, cross-origin 403, domain not allowed (403 plus audit), 422, 429.
- A demo run calls no fetch.
- Audit metadata contains no account or password values.
- The `no-store` header is set.
- The export audit.
- `fetch` is always mocked. No test calls OsintCat.

**Snapshot privacy:** text inside `data-assistant-private` is left out of `snapshotPage`. Tested if the
setup allows a DOM, otherwise checked in the browser run.

**Browser** (Edge, isolated test server):
1. demo search;
2. table and filter;
3. report;
4. `page.pdf()`;
5. check that the PDF text has no fixture plaintext password.

**Live smoke:** one real search, only after the user fills `BREACH_DOMAINS` and agrees. It costs two
lookups.

## Left to the builder
- Component split, exact copy and colours within the existing theme.
- Extra OsintCat field aliases. They are confirmed on the first live call.
