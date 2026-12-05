# Nara: better listening and spoken service choices — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nara hears whole sentences, fixes known mishearings, asks with numbered service choices when a request
is vague (answered by number or name, read without AI), and speaks Indonesian throughout.

**Architecture:**
- Pure, unit-tested modules hold every decision:
  - `src/features/assistant/heard.ts`: corrections and the dangling-sentence continuation.
  - `src/features/assistant/choices.ts`: picking an option and the reply text.
  - `engine.ts`: `ask_choice`, the menu, fallback choices, `chooseTarget`, the English guard.
- `ai-assistant.tsx` only wires them to the microphone, the panel and navigation.
- The server still builds every action from the catalog and the user's own words.

**Tech Stack:** Next.js 15, React 19, TypeScript, zod, vitest. Playwright-core with Edge and a fake microphone for
the browser check. Aivene for transcription, agent and TTS, in live checks only.

**Spec:** `docs/superpowers/specs/2026-12-05-nara-listening-choices-design.md`

## Global Constraints
- **Language:**
  - Everything Nara says or shows is Indonesian.
  - Code, comments and docs are in English, except the user-facing docs that are already Indonesian
    (`docs/specs/ai-assistant.md`).
- **Tests:** they never call Aivene, OsintCat or Apify.
  - Live Aivene calls happen only in Task 1 (about 20) and Task 9 (about 25).
  - The scripts read `.env.local` without ever printing a value.
- **Constants:**

  | Name | Value |
  |---|---|
  | `silenceMs` | 1200 |
  | `keepRatio` | 0.6 |
  | Continuation wait | 5000 ms |
  | Pieces per sentence | at most 3, i.e. 2 joins |
  | Joined text | at most 800 characters |
  | Options from `ask_choice` | 2–4 |
  | Options in the menu | 7 |

- **Safety rules unchanged:**
  - Choices hold catalog ids only.
  - Filled values pass `validateField` and `mentioned` against the user's own words.
  - Runs still need a spoken "ya".
  - Dictated text is never corrected.
- **Commits:** none unless the user asks (standing instruction). The work stays uncommitted on branch rickiagung.
- **Browser and live checks:** they use the isolated server on port 3120, never the user's :3000 server or
  Telegram poller.
  - Start command:
    `NEXT_DIST_DIR=.next-osint-test NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_SUPABASE_URL=https://placeholder.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=placeholder ASSISTANT_VOICE_CACHE_DIR=<scratchpad>/listen/voice-cache node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port 3120`
  - Cleanup afterwards:
    1. Stop the server.
    2. Run `git checkout -- tsconfig.json`, after `git diff` shows only the dev-server include.
    3. Delete `.next-osint-test` and `.data/sim-store.json`.

## Review Focus
1. **A clear request never gets choices.** "buka log audit", "periksa contoh titik com di web security" and
   "cek kebocoran data domain instansi titik go titik id" act as today. Tests in Task 6.
2. **Corrections never change a value.**
   - "cek fishing titik com" stays `fishing.com`, and "cek username fishing" keeps `fishing`.
   - Dictated text is raw.
   - Tests in Task 2; the browser check in Task 9.
3. **The English guard leaves Indonesian alone.** An Indonesian reply full of technical terms ("Saya buka web
   security scan untuk domain contoh.com") is not replaced. Test in Task 6.
4. **A dangling sentence followed by silence is handled as it is**, not lost. Pure step test in Task 2; browser
   check in Task 9.
5. **A pending choice never traps the user.** Two misses drop the choice and the utterance becomes a new command;
   "batal" cancels. Test in Task 5.

---

### Task 1: Measure the vocabulary hint and real mishearings (live, no repo code)

**Files:**
- Create in the scratchpad `listen/`:
  - `make-clips.mjs`
  - `stt-hint.mjs`
  - `clips/*.wav`
  - `stt-hint.log`

**Interfaces:**
- Produces:
  - a decision, recorded in the ledger: `Task 1: Ruling: vocabulary hint ON|OFF — <errors with/without>, echo on silence yes/no`;
  - the list of mishearings seen, used to extend `CORRECTIONS` in Task 2.

- [ ] **Step 1: Make 4 clips with Aivene TTS** (`gemini-3.8-flash-lite-tts`, voice `puck`, `language: "id"`):
  - "cek phishing di email kantor";
  - "periksa malware dari lampiran";
  - "cari kebocoran data domain instansi titik go titik id";
  - "buka web security lalu periksa contoh titik com".

  Also write `silent.wav`: 2 s of 16 kHz noise at amplitude 0.003. Reuse `lang/utt-0.wav`, `utt-2.wav`,
  `utt-5.wav` and `utt-6.wav`.
- [ ] **Step 2: Transcribe all 9 clips with `gemini-3.5-transcribe`, `language=id`**, with and without `prompt`.
  - The prompt is:
    > "GUARDIAN Lab, Nara, OSINT, phishing, malware, data breach, web security, hardening, domain, IP, URL, email,
    > username, hash, insiden, log audit, persetujuan, titik com, titik co titik id, et, jalankan, batal, ya."
  - Log the file, the variant, HTTP status, ms and the text only.

  Expected: 18 lines with HTTP 200.
- [ ] **Step 3: Decide.**
  - Count the word errors per variant against the intended text.
  - Turn the hint ON only if the errors with the hint are ≤ the errors without it, and `silent.wav` with the hint
    does not return any word of the prompt.
  - Ledger the ruling and the mishearings.

### Task 2: `heard.ts` — corrections and continuation

**Files:**
- Create: `src/features/assistant/heard.ts`
- Test: `tests/assistant-heard.test.ts`

**Interfaces:**
- Produces:
  - `correctHeard(text: string): string`
  - `isDangling(text: string): boolean`
  - `continuation(kept: { text: string; pieces: number } | null, utterance: string, blocked: boolean): { kind: "keep"; text: string; pieces: number } | { kind: "handle"; text: string }`
  - `CONTINUE_WAIT_MS = 5000`
  - `CORRECTIONS: [RegExp, string][]`

- [ ] **Step 1: Write the failing tests**

```ts
expect(correctHeard("cek fishing di email kantor")).toBe("cek phishing di email kantor");
expect(correctHeard("periksa malwer dari lampiran")).toBe("periksa malware dari lampiran");
expect(correctHeard("cari data bris domain kantor")).toBe("cari data breach domain kantor");
expect(correctHeard("Jalan, kan?")).toBe("jalankan?");
expect(correctHeard("cek fishing titik com")).toBe("cek fishing titik com");      // part of a spoken value
expect(correctHeard("cek username fishing")).toBe("cek username fishing");        // a named value
expect(correctHeard("buka fishing.com")).toBe("buka fishing.com");
expect(correctHeard("phishingnya")).toBe("phishingnya");                          // no change inside words
const once = correctHeard("cek fishing lalu malwer"); expect(correctHeard(once)).toBe(once);
for (const t of ["periksa domain", "cek", "buka halaman OSINT lalu", "email john et", "contoh titik", "periksa domain."]) expect(isDangling(t), t).toBe(true);
for (const t of ["buka log audit", "jalankan", "periksa contoh titik com", "ya", "batal", "dua"]) expect(isDangling(t), t).toBe(false);
expect(continuation(null, "periksa domain", false)).toEqual({ kind: "keep", text: "periksa domain", pieces: 1 });
expect(continuation({ text: "periksa domain", pieces: 1 }, "contoh titik com", false)).toEqual({ kind: "handle", text: "periksa domain contoh titik com" });
expect(continuation({ text: "periksa domain contoh titik", pieces: 2 }, "dan", false)).toEqual({ kind: "handle", text: "periksa domain contoh titik dan" });
expect(continuation(null, "periksa domain", true)).toEqual({ kind: "handle", text: "periksa domain" }); // confirmation/choice pending
expect(continuation(null, "x ".repeat(500) + "dan", false).kind).toBe("handle");                  // over 800 characters
```

- [ ] **Step 2: Run `npx vitest run tests/assistant-heard.test.ts`.** Expected: FAIL, module not found.
- [ ] **Step 3: Implement `heard.ts`.**
  - **`correctHeard`**
    - Whole-word, case-insensitive replacements.
    - A match is skipped when:
      - the character before or after it is `[\p{L}\p{N}.@/_-]`;
      - the next word is one of the spoken-symbol words `titik dot et at garis strip underscore slash`;
      - the previous word is one of `username akun user pengguna email domain situs`.
    - "Jalan, kan" and "jalan kan" become "jalankan".
    - Initial table: the design's list, plus the Task 1 mishearings.
  - **`isDangling`**
    - Strip trailing `[.,!?…]`, then test the last word against the design's three lists.
  - **`continuation`**
    - `text` = the trimmed join of `kept?.text` and the utterance.
    - Keep only if all of these hold:
      - not blocked;
      - `isDangling(text)`;
      - `(kept?.pieces ?? 0) + 1 < 3`;
      - `text.length <= 800`.
    - Otherwise return `handle` with the text cut to 800 characters.
- [ ] **Step 4: Run the same command.** Expected: PASS.

### Task 3: Speech detector keeps soft word endings; 1.2 s pause

**Files:**
- Modify: `src/components/assistant/voice-capture.ts`, in `createSpeechDetector`
- Modify: `src/components/assistant/server-voice.ts`, in `createServerRecognition`
- Test: `tests/voice-capture.test.ts`

**Interfaces:**
- Produces:
  - `DetectorOptions.keepRatio?: number` (default 0.6) and `silenceMs` default 1200;
  - `createServerRecognition(options?: DetectorOptions)`, which passes the options to the detector.

- [ ] **Step 1: Change the existing 0.8 s test and add the new ones** (feed is 100 ms per frame).

```ts
// "ends a turn after speech and 1.2 s of quiet": after 5 loud frames, 11 quiet frames → still "speaking"; the 12th → "done".
// "keeps a turn alive through a soft word ending": 5×0.2 (threshold 0.02), then 15×0.015 (0.75 × threshold) → no "done";
//   then 12×0.005 → "done".
// "a 1.0 s pause between words keeps listening": 5×0.2, 10×0.005, 5×0.2 → no "done" in the states.
// "honours a shorter wait": createSpeechDetector({ waitMs: 5000 }) fed 51×0.005 → last "silent".
```

- [ ] **Step 2: Run `npx vitest run tests/voice-capture.test.ts`.** Expected: the new tests FAIL. The pause tests end
  at 0.8 s; the soft-ending test reaches "done".
- [ ] **Step 3: Implement.**
  - While speaking, `level >= keepRatio * threshold` refreshes `lastLoud`.
  - Change the defaults.
  - In `createServerRecognition(options)`, call `createSpeechDetector(options)`.
  - Update the one comment that says 0.8 s.
- [ ] **Step 4: Run the same command.** Expected: PASS. Then run `npx vitest run tests/server-voice.test.ts`:
  PASS.

### Task 4: Vocabulary hint for transcription (only if Task 1 ruled ON)

**Files:**
- Modify: `src/lib/ai/aivene.ts` (`createAiveneTranscription`)
- Modify: `src/app/api/assistant/transcribe/route.ts`
- Modify: `.env.example`
- Test: `tests/assistant-voice-routes.test.ts`

**Interfaces:**
- Produces:
  - `createAiveneTranscription(wav, { model, language?, prompt?, signal? })`, which appends `prompt` only when it is
    given;
  - `STT_PROMPT` (the Task 1 text) exported from the route module;
  - `ASSISTANT_STT_PROMPT=false` turns it off.

- [ ] **Step 1: Failing tests** in `POST /api/assistant/transcribe`:
  - the form has `prompt` equal to `STT_PROMPT`;
  - with `vi.stubEnv("ASSISTANT_STT_PROMPT", "false")` the form has no `prompt` (`get("prompt")` is null).
- [ ] **Step 2: Run `npx vitest run tests/assistant-voice-routes.test.ts`.** Expected: FAIL; `prompt` is null.
- [ ] **Step 3: Implement.**
  - Add the env line to `.env.example`, with the Task 1 result in its comment.
- [ ] **Step 4: Run the same command.** Expected: PASS.
- **If Task 1 ruled OFF:** skip Steps 1–4.
  - Ledger `Task 4: Ruling: skipped — hint did not help (<numbers>)`.
  - Put the numbers in the README in Task 9.

### Task 5: Spoken names and `choices.ts`

**Files:**
- Modify: `src/features/assistant/catalog.ts`:
  - `spoken` on features, required;
  - `spoken` on pages, optional;
  - `spokenName(t)` returns `t.spoken ?? t.title`.
- Create: `src/features/assistant/choices.ts`
- Test: `tests/assistant-choices.test.ts`

**Interfaces:**
- Produces:
  - `interface ChoiceOption { id: string; title: string; spoken: string }`
  - `NUMBER_WORDS = ["satu","dua","tiga","empat","lima","enam","tujuh"]`
  - `choiceReply(options: ChoiceOption[], lead = "Mau yang mana?"): string` returns
    `` `${lead} Satu, ${spoken}. Dua, ${spoken}. … Sebutkan nomornya.` `` (each number word capitalised).
  - `pickChoice(utterance: string, options: ChoiceOption[]): number | "cancel" | null` (0-based index)
  - `choiceStep(utterance, options, misses): { kind: "pick"; index: number } | { kind: "cancel" } | { kind: "again"; reply: string } | { kind: "drop" }`
    - "again" when `misses === 0`; its reply is
      `` `Maaf, sebutkan nomornya saja, satu sampai ${NUMBER_WORDS[n-1]}.` ``
    - "drop" otherwise.
  - The spoken names are the design's table, plus `network-anomaly`: "anomali jaringan".

- [ ] **Step 1: Failing tests**

```ts
const opts = [o("phishing","Phishing & Email","pemeriksaan phishing"), o("data-breach","Data Breach: Kebocoran Data Domain","pencarian kebocoran data"), o("web-security","Web Security Scan","pemeriksaan keamanan situs")];
for (const [said, i] of [["dua",1],["2",1],["nomor tiga",2],["yang pertama",0],["kedua",1],["pilihan satu ya",0],["phishing",0],["yang kebocoran data",1],["keamanan situs",2]] as const) expect(pickChoice(said, opts), said).toBe(i);
for (const said of ["batal","nggak jadi","tidak"]) expect(pickChoice(said, opts)).toBe("cancel");
for (const said of ["lima","satu atau dua","pemeriksaan","cuaca hari ini"]) expect(pickChoice(said, opts), said).toBeNull();
expect(choiceReply(opts.slice(0, 2))).toBe("Mau yang mana? Satu, pemeriksaan phishing. Dua, pencarian kebocoran data. Sebutkan nomornya.");
expect(choiceStep("cuaca", opts, 0)).toEqual({ kind: "again", reply: "Maaf, sebutkan nomornya saja, satu sampai tiga." });
expect(choiceStep("cuaca", opts, 1)).toEqual({ kind: "drop" });
expect(choiceStep("dua", opts, 1)).toEqual({ kind: "pick", index: 1 });
expect(ASSISTANT_FEATURES.every(f => f.spoken && !/scan|audit$|security/i.test(f.spoken))).toBe(true); // Indonesian names
```

- [ ] **Step 2: Run `npx vitest run tests/assistant-choices.test.ts`.** Expected: FAIL, module not found.
- [ ] **Step 3: Implement.**
  - **Numbers:** number words, digits 1–7 and ordinals (pertama, kesatu, kedua … ketujuh), only within the options'
    range.
    - Two different numbers give null.
    - An out-of-range number gives null.
  - **Cancel:** the utterance starts with batal / tidak / nggak / enggak / gak / ga / jangan.
  - **Names:**
    - Take the content words of the utterance: 4 or more letters, minus the filler words yang, itu, saja, aja,
      pilih, pilihan, nomor, mau, dong, deh.
    - Match each word against the words of each option's `title` and `spoken`.
    - Return the option only when exactly one option matches.
- [ ] **Step 4: Run the same command.** Expected: PASS.

### Task 6: Engine — `ask_choice`, menu, fallback choices, `chooseTarget`, Indonesian speech, English guard

**Files:**
- Modify: `src/lib/assistant/engine.ts`
- Modify: `src/lib/assistant/voice-cache.ts` (FIXED_TEXTS)
- Test: `tests/assistant.test.ts` (new describe "spoken choices and Indonesian replies"), `tests/assistant-voice-routes.test.ts` (shared phrases)

**Interfaces:**
- Consumes: Tasks 2 and 5.
- Produces:
  - `AssistantResponse.choices?: { options: ChoiceOption[] } | null`
  - `AssistantResponse.arrive?: { say: string; field?: string } | null`, set whenever `action` is set
  - `menuCommand(message: string): AssistantResponse | null`
  - `chooseTarget(id: string, message: string): AssistantResponse | null`
  - `looksEnglish(text: string): boolean`
  - `MENU_REPLY: string`, equal to `choiceReply(all 7 features, "Ini layanan yang bisa saya bantu.")`
  - `NOT_UNDERSTOOD = "Maaf, bisa diulangi? Atau ucapkan menu untuk melihat pilihan layanan."`
  - A new tool `ask_choice` with `{ options: string[] }` (enum targetIds); `ASSISTANT_TOOLS` grows to 11.

- [ ] **Step 1: Failing tests**

```ts
// ask_choice
const ask = await runAssistant("ada yang aneh dengan email kantor", [], agent("Hmm.", [["ask_choice", { options: ["phishing", "osint-identity", "nope", "phishing"] }], ["navigate", { target: "incidents" }]]));
expect(ask.choices!.options.map(o => o.id)).toEqual(["phishing", "osint-identity"]);
expect(ask.action).toBeNull();
expect(ask.reply).toBe("Mau yang mana? Satu, pemeriksaan phishing. Dua, pencarian akun dan email. Sebutkan nomornya.");
expect((await runAssistant("cek email", [], agent("Ok.", [["ask_choice", { options: ["phishing"] }]]))).choices ?? null).toBeNull(); // fewer than 2: ignored
expect((await runAssistant("x", [], agent("", [["ask_choice", { options: ["phishing","malware-scan","web-security","data-breach","os-hardening"] }]]))).choices!.options).toHaveLength(4);
// a clear request (instant command) never asks
const deps = agent(""); expect((await runAssistant("buka log audit", [], deps)).choices ?? null).toBeNull(); expect(deps.respond).not.toHaveBeenCalled();
// menu: no model call, 7 options
const menu = agent(""); const m = await runAssistant("layanan apa saja", [], menu);
expect(m.choices!.options).toHaveLength(7); expect(m.reply).toBe(MENU_REPLY); expect(menu.respond).not.toHaveBeenCalled();
for (const t of ["menu", "pilihan layanan", "saya bingung", "bisa bantu apa saja"]) expect(menuCommand(t), t).not.toBeNull();
expect(menuCommand("bantu saya cek email kantor")).toBeNull();
// fallback (no AI): an ambiguous request asks; a clear page does not
expect(fallbackRoute("cek email").choices!.options.map(o => o.id).sort()).toEqual(["osint-identity", "phishing"]);
expect(fallbackRoute("cari log audit").choices ?? null).toBeNull();
// chooseTarget
expect(chooseTarget("web-security", "menu")).toMatchObject({ action: { type: "open", href: "/dashboard/modules/web-security" }, arrive: { say: "Halaman pemeriksaan keamanan situs terbuka. Sebutkan url situs.", field: "URL situs" } });
expect(chooseTarget("osint-domain", "periksa contoh titik com")).toMatchObject({ action: { type: "fill", href: "/dashboard/modules/osint?assistant=1&target=contoh.com" } });
expect(chooseTarget("osint-identity", "menu")!.arrive).toEqual({ say: "Halaman pencarian akun dan email terbuka. Sebutkan yang ingin diperiksa." });
expect(chooseTarget("phishing", "ada yang aneh")!.action!.fields).toEqual([]);   // nothing invented
expect(chooseTarget("https://evil.example", "x")).toBeNull();
// Indonesian speech
expect((await runAssistant("buka web security", [], agent("", [["navigate", { target: "web-security" }]]))).reply).toBe("Saya buka pemeriksaan keamanan situs.");
expect(looksEnglish("Sure, I will open the web security page for you.")).toBe(true);
expect(looksEnglish("Saya buka web security scan untuk domain contoh.com dan cek header.")).toBe(false);
expect((await runAssistant("buka web security", [], agent("Sure, I will open it for you.", [["navigate", { target: "web-security" }]]))).reply).toBe("Saya buka pemeriksaan keamanan situs.");
expect((await runAssistant("hmm apa ya", [], agent("Sorry, I did not understand that.", []))).reply).toBe(NOT_UNDERSTOOD);
// corrections reach the model and values stay
expect(normalizeSpoken("cek fishing di email")).toBe("cek phishing di email");
expect(normalizeSpoken("cek fishing titik com")).toBe("cek fishing.com");
// shared audio (in assistant-voice-routes.test.ts)
for (const part of splitSentences(MENU_REPLY)) expect(isSharedPhrase(part)).toBe(true);
expect(isSharedPhrase("Halaman pemeriksaan keamanan situs terbuka.")).toBe(true);
```

  Also update the two existing assertions that pin the tool list: names plus `"ask_choice"`, and `tools.length` 11.
  Ledger the change.
- [ ] **Step 2: Run `npx vitest run tests/assistant.test.ts tests/assistant-voice-routes.test.ts`.** Expected: the new
  tests FAIL (missing exports, no `choices`); the old ones PASS.
- [ ] **Step 3: Implement** in `engine.ts`.
  - **`normalizeSpoken`:** becomes `correctHeard(spokenToSymbols(sanitizeUserText(raw)))`. Symbols first, so a
    value written as `fishing.com` is protected by the adjacent-character rule.
  - **`ask_choice` in `interpretOutput`:**
    - Placed right after the server-tool block.
    - Keep known ids, deduplicate, cap at 4.
    - With 2 or more, return only `{ reply: choiceReply(...), results: [], action: null, choices, ai: true }`.
  - **`acted()`:** counts `choices`.
  - **`menuCommand`:**
    - Uses `plain(message)` against anchored phrases: menu, pilihan, pilihan layanan, daftar layanan, layanan apa
      saja, fitur apa saja, bisa apa saja, bisa bantu apa saja, kamu bisa apa, saya bingung, bantu saya.
    - Optional leading tolong/nara; optional trailing dong/ya/nara.
    - Runs before `instantCommand`.
  - **`fallbackRoute`:**
    - Extract the value scan into `valuesIn(text): Map<kind, value>`, shared with `chooseTarget`.
    - When no value fills a feature: if the top `localSearch` score is ≥3 and is shared by 2 or more features and by
      no page, return choices (at most 4).
    - Expose the score: an internal `scoredSearch` keeps `localSearch`'s output unchanged.
  - **`chooseTarget(id, message)`:**
    - Unknown id → null.
    - For a feature, fill each field from `valuesIn(normalizeSpoken(message))`, with the `validateField` +
      `mentioned` logic of `fallbackRoute`.
    - With values: `type: "fill"` and `arrive.say` = `Halaman ${spoken} terbuka dan kolom sudah terisi. Ucapkan jalankan untuk memulai.`
    - Without values:
      - One field: `Halaman ${spoken} terbuka. Sebutkan ${label.toLowerCase()}.` with `field: label`.
      - Several fields: `Halaman ${spoken} terbuka. Sebutkan yang ingin diperiksa.`
      - A page: `Halaman ${spoken} terbuka.`
    - `reply`: `Saya buka ${spoken}.`
  - **`arrive` for other actions:**
    - `interpretOutput` and `instantCommand` set `arrive` to the "fill" or "open" sentence above, with no `field`.
    - `spokenSummary` and `instantCommand` replies use `spokenName`, looked up by title.
  - **`looksEnglish(text)`:**
    - English words: the is are i i'm i'll you your will can this that with for and to of please sure here it let
      me sorry did not understand.
    - Indonesian words: yang dan saya anda untuk di ke ini itu sudah akan bisa dengan tidak baik silakan mau apa
      halaman buka kolom ada dari.
    - True when there are at least 3 English words and more than twice as many as Indonesian ones.
  - **The reply:**
    - Use the model text when it passes the check and does not `looksEnglish`.
    - Otherwise use `spokenSummary(partial)` when something was done.
    - Otherwise `NOT_UNDERSTOOD` (when the text was English) or "Baik.".
  - **`instructions()`:**
    - Add the three lines from the design: sound-alike words, when to call and not call `ask_choice`, use spoken
      names.
    - Add `spoken` to the page and feature JSON.
  - **`voice-cache.ts` FIXED_TEXTS:**
    - The spoken-name variants of the 5 title phrases.
    - Every `chooseTarget` arrival sentence.
    - `MENU_REPLY`, `NOT_UNDERSTOOD`.
    - The "Maaf, sebutkan nomornya saja, satu sampai X." for X = dua … tujuh.
- [ ] **Step 4: Run the same command.** Expected: PASS.
- [ ] **Step 5: Run the full `npx vitest run` and `npx tsc --noEmit`.** Expected: all pass; exit 0.

### Task 7: `/api/assistant` event `choose`

**Files:**
- Modify: `src/app/api/assistant/route.ts`
- Test: `tests/assistant.test.ts` (describe "/api/assistant")

**Interfaces:**
- Consumes: `chooseTarget`.
- Produces: `POST /api/assistant` with `{ event: "choose", choice: string (≤60), message: string (≤800, may be empty) }`.
  - 200: the `chooseTarget` response.
  - 422: an unknown id, or a missing `choice`.
  - No model call and no MCP connect.

- [ ] **Step 1: Failing tests**
  - A signed-in, same-origin request `{ event: "choose", choice: "data-breach", message: "menu" }` → 200 with
    `action.href` `/dashboard/modules/data-breach` and `arrive.field` "Domain instansi".
  - `choice: "nope"` → 422.
  - `{ event: "choose" }` → 422.
- [ ] **Step 2: Run `npx vitest run tests/assistant.test.ts -t "/api/assistant"`.** Expected: FAIL (422 for every
  case).
- [ ] **Step 3: Implement.**
  - Add `"choose"` to the event enum and `choice` to the schema.
  - Refine: `choose` requires `choice`.
  - Handle it before the MCP connect.
- [ ] **Step 4: Run the same command.** Expected: PASS.

### Task 8: Browser wiring in `ai-assistant.tsx`

**Files:**
- Modify: `src/components/assistant/ai-assistant.tsx`

**Interfaces:**
- Consumes: `correctHeard`, `continuation`, `CONTINUE_WAIT_MS`, `choiceStep`, `ChoiceOption`, the response's
  `choices` and `arrive`, the event `choose`, and `createServerRecognition(options)`.

- [ ] **Step 1: Corrections.**
  - In `handle(raw)`, compute `said = correctHeard(raw)` and use it for STOP, REPEAT, confirmation, choices, local
    commands and the agent message. `setHeard(said)`.
  - Dictation (`dictate(raw, field)`) keeps `raw`.
- [ ] **Step 2: Continuation.**
  - Keep `keptRef: { text; pieces } | null`.
  - At the top of `handle`, unless called with `{ final: true }`, compute
    `continuation(keptRef.current, raw, !!pendingRef.current || !!choicesRef.current)`.
    - On `keep`:
      1. Store it.
      2. `setHeard(text)`.
      3. `setNotice("Silakan lanjutkan…")`.
      4. `listen({ waitMs: CONTINUE_WAIT_MS })` (no speech).
      5. Return.
    - On `handle`: clear the kept text and go on with `text`.
  - In `r.onerror` "no-speech" and in `r.onend` without speech: when `keptRef.current` is set, handle it with
    `{ final: true }` instead of retrying.
  - `listen(options?)` passes `waitMs` to `makeRecognition` → `createServerRecognition({ waitMs })`.
  - Clear `keptRef` on stop and on navigation.
- [ ] **Step 3: Choices.**
  - **State:** `choices` / `choicesRef: { options: ChoiceOption[]; message: string; misses: number } | null`.
  - **When a reply has `choices`:** store it with `message` = the utterance and `misses: 0`, then speak the reply.
  - **In `handle`:** after the confirmation block and before local commands, if `choicesRef.current`, apply
    `choiceStep(said, options, misses)`:
    - `pick` → `choose(index)`;
    - `cancel` → clear and say "Baik, dibatalkan.";
    - `again` → set `misses: 1` and say the reply;
    - `drop` → clear and continue as a normal command.
  - **`choose(index)`:**
    1. POST `{ event: "choose", choice: id, message }`.
    2. Clear the choices.
    3. Show the gesture cue.
    4. `navigate(action.href, arrive.say)`.
    5. Write `arrive.field` to sessionStorage key `guardian-voice-arrive-field`.
    6. If the target is the current page, speak `arrive.say` and listen.
  - **Arrival:** for any action, use `body.arrive?.say` when present, else today's text.
  - **Resume after navigation:** read and clear the arrive-field key. After the greeting is decided, call
    `findField(label)`, retrying 3 times 300 ms apart for late-rendered forms. The found field becomes the dictation
    target.
  - **Panel:** while choices are pending, show an ordered list of buttons, "1. Pemeriksaan phishing" and so on.
    Clicking one calls `choose(index)`.
  - **Clearing:** pending choices are cleared on stop, on a path change and on a new reply without choices.
- [ ] **Step 4: Run `npx tsc --noEmit` and `npx eslint src/components/assistant src/features/assistant src/lib/assistant src/app/api/assistant`.**
  Expected: exit 0 for both.

### Task 9: Live checks, browser check, docs

**Files:**
- Scratchpad `listen/`:
  - `agent-choices.mjs`
  - `voice-e2e.mjs`, from `nara/nara-e2e.mjs`'s fake-microphone pattern
  - the clips
- Modify:
  - `README.md` (Nara section)
  - `docs/specs/ai-assistant.md` (Indonesian)
  - `.env.example` (only if Task 4 ran)

- [ ] **Step 1: Agent check.** Start the isolated server. Log in by simulation as `soc_analyst`, then POST 10 messages
  to `/api/assistant`.
  - **Vague:** "ada yang aneh dengan email kantor", "saya mau cek keamanan", "tolong periksa sesuatu yang
    mencurigakan", "saya curiga akun kantor dibobol", "bantu cek link aman atau tidak".
  - **Clear:** "buka log audit", "periksa contoh titik com di web security", "cek kebocoran data domain instansi
    titik go titik id", "buka halaman insiden", "cek phishing url contoh titik com".
  - Log the reply, `choices`, `action` and `tool` names.
  - Expected: at least 4/5 vague get `choices`, 0/5 clear do, and every reply is Indonesian.
  - If it falls short: one instruction change, re-run, and ledger it.
- [ ] **Step 2: Browser check (Edge, fake microphone, isolated server).** The clips are made with TTS; one clip is
  "buka halaman" + 1.0 s of silence + "log audit", joined with the earlier pad script. Flows, each in a fresh
  context:
  - **(A)** "menu" → the panel shows 7 numbered options → "lima" → `/dashboard/modules/web-security`, and the panel
    shows "Dikte ke: URL situs". Then "fishing titik com" → the field value is `fishing.com`.
  - **(B)** The paused clip → `/dashboard/audit-logs`, and the panel shows "Anda: buka halaman log audit".
  - **(C)** "periksa domain", then "contoh titik com" → the URL contains `/dashboard/modules/osint?` and
    `target=contoh.com`.
  - **(D)** "periksa domain", then silence → within 12 s the panel shows "Anda: periksa domain" and a reply.
  - **(E)** "menu" → click option 6 → `/dashboard/modules/data-breach`.

  Save one screenshot of the panel with choices. Expected: every check prints PASS.
- [ ] **Step 3: Docs.**
  - README Nara section:
    - whole sentences (1.2 s pause, the continuation);
    - corrections;
    - the hint result with its numbers;
    - choices and the menu, with an example;
    - Indonesian names;
    - the measured agent check.
  - `docs/specs/ai-assistant.md`: the same in Indonesian, plus the new tool `ask_choice` in the table and the event
    `choose`.
- [ ] **Step 4: Full verification.**
  - `npx vitest run` → all pass.
  - `npx tsc --noEmit` → exit 0.
  - eslint on the changed folders → exit 0.
  - Clean up the isolated server as in Global Constraints.
