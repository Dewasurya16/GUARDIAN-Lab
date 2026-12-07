# OSINT Identitas: Pemilih Tool & Percepatan Tahap — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Analysts pick which identity-OSINT tools run (presets Cepat/Standar/Lengkap or per-tool Kustom), see an estimated duration, and full searches finish sooner because account-based Apify actors overlap the contact pivot.

**Architecture:** One shared catalog (`src/features/identity-osint/tools.ts`, client-safe) defines tool IDs, presets, legacy mapping and the duration estimate. The request schema accepts `tools`; `runIdentityAnalysis` resolves one `Set<IdentityToolId>` and gates every stage with it (server kill switches still apply inside each stage). Apify runs split into an account wave (parallel with pivot) and a contact wave (after pivot) with shared per-source limits.

**Tech Stack:** Next.js route handlers, TypeScript, zod, React (client component), vitest (`environment: node`, `renderToStaticMarkup` for UI).

**Spec:** `docs/specs/2026-12-07-identity-tool-picker-spec.md`

## Global Constraints

- Tool IDs (exact, this order): `maigret, sherlock, user_scanner, contact_lookup, holehe, ignorant, profile_check, pivot, instagram_x, instagram_bot, google_maps, loc_tiktok, loc_youtube, loc_linkedin, loc_email_linkedin, loc_whatsapp, loc_telegram, ai`.
- Always on, not selectable: phone metadata (`libphonenumber-js`) and abuse reports (`checkAbuseReports`).
- A tool not selected adds no source entry and leaves its trust factor `null`; it is never reported as an empty result.
- Server kill switches (`USER_SCANNER_ENABLED`, `IDENTITY_REGISTRATION_CHECKS`, `APIFY_LOCATION_SOURCES`, `APIFY_LOCATION_PROFILING`, `INSTAGRAM_BOT_DETECTOR`, `GOOGLE_MAPS_LOOKUP`) win over the selection.
- Requests without `tools` (Telegram, MCP, old clients) behave exactly as today via `legacyTools`.
- Apify limits hold across both waves: `LOCATION_LIMITS.profiles` (3) per account source, `INSTAGRAM_BOT_LIMIT` (5).
- UI copy is Indonesian; the result line says "dipilih", never "dijalankan".
- Commits: only when the user asks (harness rule). Steps below end at "tests pass".

## Review Focus

1. Old reports from Riwayat (no `tools` field) open in dashboard and print view → no tool line, no crash. (Task 7 test)
2. Corrupt or stale `localStorage` value (invalid JSON, unknown IDs, duplicates) → unknown IDs dropped, invalid JSON falls back to Standar. (Task 7 test)
3. Kill switch on while the tool is selected (`USER_SCANNER_ENABLED=false` + `user_scanner`) → no user-scanner source, line still reads "dipilih". (Task 3 test)
4. "Perluas dari node ini" on a username node while Kustom has no username tool → 422 with the message "Pilih minimal satu tool pencarian username: Maigret, Sherlock, atau user-scanner." shown as the expand error. (Task 2 test pins the message)
5. Request with duplicate or unknown tool IDs → duplicates collapse, unknown ID → 422. (Task 2 test)

---

### Task 1: Tool catalog, presets and estimate

**Files:**
- Create: `src/features/identity-osint/tools.ts`
- Test: `tests/identity-tools.test.ts`

**Interfaces:**
- Produces:
  - `IDENTITY_TOOL_IDS` (readonly tuple, order above); `type IdentityToolId`
  - `type IdentityToolPreset = "fast" | "standard" | "full" | "custom"`
  - `interface IdentityToolInfo { id: IdentityToolId; label: string; group: "username" | "contact" | "profile" | "paid" | "ai"; inputs: readonly IdentityKind[]; stage: "lookup" | "profile" | "pivot" | "final" | "ai"; seconds: number; secondsByInput?: Partial<Record<IdentityKind, number>>; paid: boolean; note: string }`
  - `IDENTITY_TOOLS: readonly IdentityToolInfo[]`, `ALWAYS_ON_TOOLS: readonly { label: string; note: string }[]`
  - `TOOL_PRESETS: Readonly<Record<"fast" | "standard" | "full", readonly IdentityToolId[]>>`
  - `USERNAME_SEARCH_TOOLS: readonly IdentityToolId[]` = `["maigret","sherlock","user_scanner"]`
  - `presetOf(selected: Iterable<IdentityToolId>): IdentityToolPreset`
  - `legacyTools(flags: { includeAi: boolean; includeSocialProviders?: boolean; includeRegistrations: boolean }): IdentityToolId[]`
  - `estimateSeconds(selected: Iterable<IdentityToolId>, inputs: { username: boolean; email: boolean; phone: boolean }): number`
  - `formatEstimate(seconds: number): string`
  - `toolSelectionText(selection: { selected: IdentityToolId[]; preset: IdentityToolPreset }): string`
- No server imports in this file (it is bundled into the client).

Catalog values (`stage`, `seconds`, `inputs`, `paid`):

| id | stage | seconds | inputs | paid |
|---|---|---|---|---|
| maigret, sherlock | lookup | 35 | username | no |
| user_scanner | lookup | `secondsByInput` username 85, email 50 | username, email | no |
| contact_lookup | lookup | 5 | email | no |
| holehe | lookup | 40 | email | no |
| ignorant | lookup | 30 | phone | no |
| profile_check | profile | 15 | username | no |
| instagram_x | profile | 55 | username | yes |
| pivot | pivot | 10 | all | no |
| instagram_bot | pivot | 45 | all | yes |
| loc_tiktok | pivot | 60 | all | yes |
| loc_youtube, loc_linkedin | pivot | 30 | all | yes |
| loc_email_linkedin, loc_whatsapp | final | 30 | all | yes |
| loc_telegram | final | 60 | all | yes |
| google_maps | final | 20 | all | yes |
| ai | ai | 20 | all | no |

Presets: `fast` = maigret, sherlock, contact_lookup, profile_check, pivot. `standard` = fast + user_scanner, holehe, ignorant, ai. `full` = all IDs.

`estimateSeconds` algorithm: sum over stages of the longest selected tool in that stage.
- lookup: only tools whose `inputs` include a provided input. For `user_scanner`, take the max of `secondsByInput` over the provided inputs.
- profile: counted only when `username` is provided.
- pivot: if `pivot` is selected, the stage also includes 50 when `user_scanner` is selected (background email scan) and 40 when `holehe` is selected.
- final: always includes 5 (abuse reports).
- ai: as is.

`formatEstimate`: below 90 → `±N dtk` with N rounded to 5; otherwise `±M mnt` with M rounded to 0.5 and a decimal comma (`4,5`).

`toolSelectionText`: `Preset Standar · dipilih: Maigret, Sherlock, … · tidak dipilih: …` in catalog order. The "tidak dipilih" part is omitted when empty. Preset names: Cepat, Standar, Lengkap, Kustom.

- [ ] **Step 1: Write the failing tests** in `tests/identity-tools.test.ts`:
  - `presets` — `TOOL_PRESETS.full` equals `IDENTITY_TOOL_IDS`; `standard` contains every `fast` ID plus `user_scanner, holehe, ignorant, ai`.
  - `presetOf` — each preset in any order → its name; `fast` + `ai` → `"custom"`; duplicates ignored.
  - `legacyTools` — all flags true → `presetOf(...) === "full"`; `{includeAi:true, includeSocialProviders:false, includeRegistrations:true}` → `"standard"`; Telegram flags `{includeAi:false, includeSocialProviders:false, includeRegistrations:true}` → exactly `maigret, sherlock, user_scanner, contact_lookup, holehe, ignorant, profile_check, pivot`; `includeSocialProviders` undefined follows `includeAi`.
  - `estimateSeconds` (username only): fast → 65, standard → 175, full → 280. Email only, fast → 20. Username + email, standard: lookup = 85.
  - `formatEstimate`: 65 → `"±65 dtk"`, 175 → `"±3 mnt"`, 280 → `"±4,5 mnt"`.
  - `toolSelectionText` for `{ selected: TOOL_PRESETS.fast, preset: "fast" }` starts with `"Preset Cepat · dipilih: Maigret, Sherlock"` and contains `"tidak dipilih:"`. For full, it has no `"tidak dipilih"`.
- [ ] **Step 2: Run** `pnpm exec vitest run tests/identity-tools.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `src/features/identity-osint/tools.ts` per the interfaces and table. Labels and notes are Indonesian and short, e.g. `user_scanner`: label "user-scanner", note "±1.200 situs (username), ±190 situs (email)".
- [ ] **Step 4: Run** the same command. Expected: PASS.

### Task 2: Request schema, tool resolution, report field

**Files:**
- Modify: `src/lib/tools/identity-osint.ts:12-46` (schema, new `resolveIdentityTools`)
- Modify: `src/features/identity-osint/types.ts:77` (`IdentityReport.tools`)
- Test: `tests/identity-tools.test.ts` (new `describe`)

**Interfaces:**
- Consumes: `IDENTITY_TOOL_IDS`, `USERNAME_SEARCH_TOOLS`, `legacyTools` (Task 1)
- Produces:
  - `IdentityRequestSchema` field `tools?: IdentityToolId[]` (deduplicated, max 40 entries)
  - `resolveIdentityTools(parsed: z.output<typeof IdentityRequestSchema>): ReadonlySet<IdentityToolId>`: `parsed.tools` when present, else `legacyTools(parsed)`
  - `IdentityReport.tools?: { selected: IdentityToolId[]; preset: IdentityToolPreset }`

- [ ] **Step 1: Write the failing tests:**
  - `tools` with duplicates `["maigret","maigret"]` parses to `["maigret"]`.
  - Unknown ID `["nmap"]` fails.
  - Username target with `tools: ["holehe"]` fails with message exactly `"Pilih minimal satu tool pencarian username: Maigret, Sherlock, atau user-scanner."` on path `["tools"]`.
  - Email target with `tools: []` parses.
  - `resolveIdentityTools` without `tools` and default flags → set equal to `TOOL_PRESETS.full`.
  - `resolveIdentityTools` with `tools: ["sherlock"]` and `includeAi: true` → set with only `sherlock` (booleans ignored).
- [ ] **Step 2: Run** `pnpm exec vitest run tests/identity-tools.test.ts`. Expected: new cases FAIL.
- [ ] **Step 3: Implement.** Add the field with `z.array(z.enum(IDENTITY_TOOL_IDS)).max(40).optional().transform(unique)`. Add the username rule inside the existing `superRefine` (only when `tools` is present and the resolved kind is `username`). Add `resolveIdentityTools` and the `IdentityReport.tools` type (`import type` from `@/features/identity-osint/tools`).
- [ ] **Step 4: Run** the test file plus `pnpm exec vitest run tests/identity-osint-route.test.ts tests/telegram-identity.test.ts`. Expected: PASS.

### Task 3: Lookup-stage gating (Maigret, Sherlock, contact lookup, holehe, ignorant, user-scanner)

**Files:**
- Modify: `src/lib/tools/identity-osint.ts:48-149` (`LookupOptions.tools`, `lookupIdentity`, `lookupSingle`)
- Modify: `src/lib/tools/registration-check.ts:24,62-64` (`RegistrationOptions.email/phone`)
- Test: `tests/identity-tool-gating.test.ts` (create)

**Interfaces:**
- Consumes: `IdentityToolId` (Task 1)
- Produces:
  - `LookupOptions.tools?: ReadonlySet<IdentityToolId>`. When undefined, every tool runs (existing callers and tests are unchanged).
  - `RegistrationOptions` gains `email?: boolean; phone?: boolean` (default `true`). `checkRegistrations` returns before touching `report.registrations` when its contact kind is `false`.

Gating rules inside `lookupIdentity`/`lookupSingle`:
- Maigret runs only with `maigret`; Sherlock only with `sherlock`. Only the reports of engines that ran are merged.
- `expandEmail` (target email and extra email) runs only with `contact_lookup`. Otherwise the expansion is `{ sources: [], searches: [] }`.
- user-scanner and registrations keep using their `enabled` options. Task 6 builds those options from the set.

- [ ] **Step 1: Write the failing tests** with injected runners (`run`, `runSherlock`, `registrations.run`, `userScanner.run`, `fetchImpl`, `resolveMx`, all `vi.fn`):
  - `tools: {sherlock}`, username `jane`: Maigret runner not called, Sherlock called once, no source named `"Maigret"`.
  - `tools: {user_scanner}`, username: neither engine called. The report keeps the target node and has the user-scanner source.
  - Email `a@example.com`, `tools: {holehe}`: `fetchImpl` and `resolveMx` not called, no `"DNS MX"` source.
  - `registrations: { enabled: true, email: false, phone: true, run }` for an email target: `run` not called and `report.registrations` is `undefined`. For a phone target, `run` is called once.
  - Review Focus 3: `vi.stubEnv("USER_SCANNER_ENABLED","false")` with `userScanner.enabled: true` → `userScanner.run` not called and no `user-scanner` source.
- [ ] **Step 2: Run** `pnpm exec vitest run tests/identity-tool-gating.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the gating above.
- [ ] **Step 4: Run** the new file plus `pnpm exec vitest run tests/identity-combined.test.ts tests/registration-check.test.ts tests/identity-merge.test.ts tests/user-scanner.test.ts`. Expected: PASS.

### Task 4: Enrichment and pivot gating

**Files:**
- Modify: `src/lib/tools/account-activity.ts:8,116-135` (`Options.inspectPages`)
- Modify: `src/lib/tools/identity-pivot.ts:13,103-105` (`PivotOptions.lookupContacts`)
- Test: `tests/account-activity.test.ts`, `tests/identity-expansion.test.ts` (add cases)

**Interfaces:**
- Produces:
  - `enrichAccountActivity(report, { ...options, inspectPages?: boolean })`, default `true`. When `false`, only Instagram/X profiles (and the provider-handle candidates) are queued. Other profiles keep `availability` undefined and are not counted in `filtering.checkedProfiles`.
  - `PivotOptions.lookupContacts?: boolean`, default `true`. When `false`, `expandEmail` is skipped for pivot emails. Registration checks, user-scanner and `expandPhone` (offline) still follow their own options.
  - `attachPublishedContacts` (existing) is what Task 6 calls when `pivot` is not selected.

- [ ] **Step 1: Write the failing tests:**
  - account-activity: a GitHub profile plus `instagram.com/jane`, `inspectPages: false`, `includeSocialProviders: false`. The injected `request` is never called and the GitHub node's `availability` is `undefined`.
  - identity-expansion: a profile publishing `x@example.com`, `lookupContacts: false`. The injected `fetchImpl` is not called, the registration runner is called once, and the email node exists in the graph.
- [ ] **Step 2: Run** `pnpm exec vitest run tests/account-activity.test.ts tests/identity-expansion.test.ts`. Expected: new cases FAIL.
- [ ] **Step 3: Implement** both options.
- [ ] **Step 4: Run** the same command. Expected: PASS.

### Task 5: Apify waves (source subset and already-handled accounts)

**Files:**
- Modify: `src/lib/tools/apify-location.ts:35-49,381-406`
- Modify: `src/lib/tools/instagram-bot-detector.ts:31,60-64`
- Test: `tests/apify-location.test.ts`, `tests/instagram-bot-detector.test.ts` (add cases)

**Interfaces:**
- Produces:
  - `export type LocationSourceKey = "tiktok" | "youtube" | "linkedin" | "email-linkedin" | "whatsapp" | "telegram"` (from `SOURCE_KEYS`)
  - `ApifyLocationOptions.sources?: readonly LocationSourceKey[]`, intersected with `APIFY_LOCATION_SOURCES`. Undefined means the env set.
  - `ApifyLocationOptions.skipAccounts?: ReadonlySet<string>` and `InstagramBotOptions.skipAccounts?: ReadonlySet<string>`: profile node IDs an earlier wave already considered. They are not looked up again, and they count toward the limit.

Per-source rule (TikTok, YouTube, LinkedIn, and the Instagram bot detector with `INSTAGRAM_BOT_LIMIT`):
- `done = min(LIMIT, eligible accounts whose id is in skipAccounts)`
- look up the first `LIMIT − done` eligible accounts not in `skipAccounts`, in the existing rank order
- with nothing to look up, return without adding a source (same as today's "no jobs")

- [ ] **Step 1: Write the failing tests:**
  - location `sources: ["tiktok"]` with TikTok, YouTube and phone nodes present: only `TIKTOK_ACTOR` starts.
  - `APIFY_LOCATION_SOURCES: "youtube"` with `sources: ["tiktok"]`: no actor starts.
  - TikTok `tk1, tk2` in `skipAccounts`, new `tk3, tk4, tk5`: one TikTok run whose input handles are exactly `["tk3"]`.
  - Every TikTok account in `skipAccounts`: no TikTok run and no TikTok source added.
  - bot detector: `ig1..ig4` in `skipAccounts`, new `ig5, ig6`: the run input `usernames` is exactly `["ig5"]`. All in `skipAccounts`: `fetchImpl` not called.
- [ ] **Step 2: Run** `pnpm exec vitest run tests/apify-location.test.ts tests/instagram-bot-detector.test.ts`. Expected: new cases FAIL.
- [ ] **Step 3: Implement** the options and the rule.
- [ ] **Step 4: Run** the same command. Expected: PASS.

### Task 6: Pipeline orchestration, report field, audit

**Files:**
- Modify: `src/lib/tools/identity-analysis.ts:29-59`
- Modify: `src/app/api/modules/osint/identity/route.ts:61` (audit metadata)
- Test: `tests/identity-analysis-tools.test.ts` (create), `tests/identity-analysis-location.test.ts` (update the call count), `tests/identity-osint-route.test.ts` (audit assertion)

**Interfaces:**
- Consumes: `resolveIdentityTools` (Task 2), `LookupOptions.tools` and `RegistrationOptions.email/phone` (Task 3), `inspectPages`, `lookupContacts`, `attachPublishedContacts` (Task 4), `sources`, `skipAccounts`, `LocationSourceKey` (Task 5), `presetOf` (Task 1)
- Produces: `data.tools = { selected: IDENTITY_TOOL_IDS.filter(id => tools.has(id)), preset: presetOf(tools) }`. Audit metadata gains `tools: data.tools?.selected ?? null, toolPreset: data.tools?.preset ?? null` (IDs only).

Order inside `runIdentityAnalysis`. The final signal stays `options.signal`; the gathering signal is unchanged.
1. `tools = resolveIdentityTools(parsed)`. Registrations: `{ enabled: holehe || ignorant, email: holehe, phone: ignorant, signal }`. userScanner: `{ enabled: user_scanner, … }`. Then `lookupIdentity(parsed, { …, tools })`.
2. If `profile_check || instagram_x`: `enrichAccountActivity(data, { signal, internalDomains, includeSocialProviders: instagram_x, inspectPages: profile_check })`.
3. `skipAccounts` = IDs of all profile nodes now in the graph. Start the account wave without awaiting it:
   - `instagram_bot` → `detectInstagramBots(data, { signal: final })`
   - location with `sources` = selected among `tiktok, youtube, linkedin` (map `loc_*` → key) → `profileLocationsWithApify(data, { signal: final, internalDomains, sources })`
4. `pivot` → `pivotPublishedContacts(…, lookupContacts: contact_lookup)`; otherwise `attachPublishedContacts(data, { internalDomains })`. Then await the account wave.
5. `linkPlatformsToProfiles`, `mergeSources`, registrations notice, `attachBotAssessments` (unchanged).
6. Contact wave, run together:
   - `checkAbuseReports`
   - `instagram_bot` → detector with `skipAccounts`
   - `google_maps` → `lookupMapsPlaces`
   - location with `sources` = all selected `loc_*` keys, and `skipAccounts`
7. `markCombinedCorroboration`, trust, then `data.tools`. Run AI only when `ai` is selected.

- [ ] **Step 1: Write the failing tests** in `tests/identity-analysis-tools.test.ts`, mocking every stage module the way `identity-analysis-location.test.ts` does. The mocks for `identity-pivot` export both `pivotPublishedContacts` and `attachPublishedContacts`. Each mock pushes an event into `seen.events`.
  - Overlap: `tools: TOOL_PRESETS.full`. The pivot mock waits 50 ms and pushes `"pivot:end"`. The location mock pushes `"loc:" + sources.join(",")`. Expected events: `"loc:tiktok,youtube,linkedin"` before `"pivot:end"`, and a later `"loc:tiktok,youtube,linkedin,email-linkedin,whatsapp,telegram"` whose `skipAccounts` is a `Set`.
  - `tools: TOOL_PRESETS.fast`: bot, maps, location and AI mocks not called; `attachPublishedContacts` not called; `pivotPublishedContacts` called with `lookupContacts: true`; `data.tools` equals `{ selected: [...TOOL_PRESETS.fast], preset: "fast" }`.
  - `tools: ["maigret"]`: enrichment not called, `attachPublishedContacts` called, abuse reports called.
  - `tools: ["maigret","instagram_x"]`: enrichment called with `inspectPages: false, includeSocialProviders: true`.
  - Legacy request (no `tools`, all defaults): `data.tools.preset === "full"`.
  - Update `identity-analysis-location.test.ts`: the opt-in case now expects 2 location calls, both with the caller's signal and internal domains. The paid-off case still expects 0.
  - Route test: audit `metadata.tools` equals the selected IDs and contains no target value.
- [ ] **Step 2: Run** `pnpm exec vitest run tests/identity-analysis-tools.test.ts tests/identity-analysis-location.test.ts tests/identity-analysis-budget.test.ts tests/identity-osint-route.test.ts`. Expected: new cases FAIL.
- [ ] **Step 3: Implement** the order above. Keep the `LOCATION_SOURCE_OF: Record<"loc_tiktok" | …, LocationSourceKey>` map in `identity-analysis.ts`.
- [ ] **Step 4: Run** the same command. Expected: PASS.

### Task 7: Tool picker UI, result line, print line

**Files:**
- Create: `src/app/dashboard/modules/[module]/identity-tool-picker.tsx`
- Modify: `src/app/dashboard/modules/[module]/identity-workspace.tsx:460-562,681-733,764-778,817` (state, request body, form, loading text, sources section)
- Modify: `src/app/report/identity/report-client.tsx:384` (line under "Sumber data")
- Test: `tests/identity-tool-picker.test.ts` (create)

**Interfaces:**
- Consumes: Task 1 exports. The server accepts `tools` (Task 2) and returns `IdentityReport.tools` (Task 6).
- Produces:
  - `IdentityToolPicker(props: { selected: readonly IdentityToolId[]; onChange: (next: IdentityToolId[]) => void; inputs: { username: boolean; email: boolean; phone: boolean }; disabled?: boolean })`
  - `loadToolSelection(raw: string | null): IdentityToolId[]`: drops unknown IDs and duplicates; `null` or invalid JSON or a non-array → `[...TOOL_PRESETS.standard]`
  - `TOOL_STORAGE_KEY = "guardian.identity.tools.v1"`

Picker layout:
- Four preset buttons with `aria-pressed`: Cepat, Standar, Lengkap, Kustom. Kustom is pressed when `presetOf(selected) === "custom"`; clicking it opens the panel.
- A `<details>` "Pilih tool (Kustom)" with groups in order:
  - "Pencarian username"
  - "Email & nomor"
  - "Profil & perluasan"
  - "Berbayar (Apify / TwitterAPI)"
  - "AI"
  - "Selalu aktif" (`ALWAYS_ON_TOOLS`, no checkbox)
- Each tool row shows a checkbox, the label, the note, `±N dtk` and, when paid, a "berbayar" badge.
- Summary line: `Perkiraan ${formatEstimate(estimateSeconds(selected, inputs))}`.
- When any paid tool is selected: a warning "Memakai kredit Apify/TwitterAPI."
- When `inputs.username` is set and no `USERNAME_SEARCH_TOOLS` is selected: the Task 2 message.
- When `inputs.phone` is set and `ignorant` is not selected: the note "Registrasi nomor (ignorant) tidak dipilih; untuk nomor, hanya metadata offline yang berjalan kecuali tool Apify nomor dipilih."

Workspace changes:
- `tools` state replaces the three checkbox states. Initialize from `TOOL_PRESETS.standard`; in `useEffect`, load with `loadToolSelection(localStorage.getItem(TOOL_STORAGE_KEY))`; save on change.
- The request body sends `tools`, with `ai` removed when `includeAi` is false (expand). It no longer sends `includeSocialProviders`/`includeRegistrations`.
- The submit button is disabled while the username-rule warning shows.
- Loading text: `"Perkiraan " + formatEstimate(...)` replaces "hingga 5 menit". The AI phrase follows `tools.includes("ai")`.
- In "Sumber dan cakupan" and in the print report "Sumber data": show `toolSelectionText(result.tools)` as a paragraph when `result.tools` exists.

- [ ] **Step 1: Write the failing tests:**
  - Picker with `TOOL_PRESETS.standard` and username input: the markup contains `aria-pressed="true"` on "Standar", `"±3 mnt"`, and no `"kredit"`.
  - With `[...standard, "google_maps"]`: contains `"Memakai kredit Apify/TwitterAPI."` and Kustom is pressed.
  - With `["holehe"]` and username input: contains the username-rule message.
  - With `TOOL_PRESETS.fast` and phone input: contains `"Registrasi nomor (ignorant) tidak dipilih"`. With standard: does not.
  - `loadToolSelection`:
    - `null` → standard
    - `"{"` → standard
    - `'["maigret","nmap","maigret"]'` → `["maigret"]`
    - `"[]"` → `[]`
  - `ProfilePanel`-style render of the print report component with a report lacking `tools`: no `"dipilih:"`. With `tools`: contains `"Preset Cepat"`. If the print component is hard to render, test `toolSelectionText` presence through the dashboard `ResultDetails` section instead.
- [ ] **Step 2: Run** `pnpm exec vitest run tests/identity-tool-picker.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the picker and the workspace and report edits.
- [ ] **Step 4: Run** the test file plus `pnpm exec vitest run tests/profile-panel.test.ts tests/identity-report.test.ts`. Expected: PASS.

### Task 8: Docs and full verification

**Files:**
- Modify: `docs/specs/identity-osint.md` (new section "Pemilih tool & preset" after "Jenis input": tool table, presets with estimates, legacy mapping, waves, "dipilih" line, kill-switch precedence)
- Modify: `docs/specs/2026-12-07-identity-tool-picker-spec.md` (Status → "diimplementasikan")

- [ ] **Step 1: Write the docs** as listed.
- [ ] **Step 2: Run** `pnpm run typecheck`. Expected: exit 0.
- [ ] **Step 3: Run** `pnpm run lint`. Expected: exit 0.
- [ ] **Step 4: Run** `pnpm exec vitest run`. Expected: all pass. Compare failures against a baseline run taken before Task 1; any failure not in the baseline must be fixed.
- [ ] **Step 5: Manual check** with `pnpm dev` and the identity module page:
  - preset buttons switch the checkboxes and the estimate
  - the Cepat preset on a username returns within about 1–2 minutes
  - the result shows the "Preset Cepat · dipilih: …" line
  - a reload keeps the preset

  Paid tools are not exercised (Apify credits).
