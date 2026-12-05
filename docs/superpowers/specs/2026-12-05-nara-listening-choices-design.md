# Nara: better listening and spoken service choices (design)

## Intent
Analysts talk to Nara by voice. Two things go wrong today (user, 2026-12-05):
- **Sentences get cut off.** A turn ends after 0.8 s of quiet, so a pause in the middle of a sentence
  ("periksa domain … contoh titik com") sends half a command.
- **Words are misheard** ("fishing", "data bris", "jalan kan"), and Nara then acts on the wrong words or guesses.

The user wants Nara to speak Indonesian throughout, hear whole sentences, and, when a request is unclear,
ask with a short list of numbered service choices that are easy to answer and easy to understand:
"Mau yang mana? Satu, pemeriksaan phishing. Dua, pencarian kebocoran data." The answer ("dua",
"yang kedua", "phishing") is read without AI, so it cannot be misread.

## Goals
1. **Whole sentences**
   - The speech detector keeps a turn alive through soft word endings (a lower "keep talking" level once speech
     has started).
   - The end-of-turn pause goes from 0.8 s to 1.2 s.
   - A transcript that ends on a dangling word ("… lalu", "periksa domain", "contoh titik") is not acted on:
     Nara keeps listening and joins the next piece to it.
2. **Fewer wrong words**
   - A correction list turns known mishearings into the app's terms before anything else reads the words.
   - The transcription model gets a vocabulary hint (`prompt`), only if a live measurement shows it helps
     (see Constraints).
   - The agent is told that the text comes from speech recognition and may hold sound-alike words.
3. **Spoken choices**
   - The agent gets a new tool `ask_choice`: when a request fits 2–4 services and the user named none, Nara asks
     with numbered options instead of guessing.
   - Saying "menu", "pilihan layanan", "layanan apa saja", "bisa bantu apa saja" or "saya bingung" reads every
     service as a numbered list, without the model.
   - When the agent is unavailable and the user's words match two or more services, the local fallback asks the
     same way.
   - The answer is read locally (number, ordinal or name). After a pick, the service opens.
     - Values the user already said in the first request are filled in, checked on the server as they are today.
     - A service with one input field gets that field ready for dictation.
   - The options also appear in Nara's panel as a numbered list; clicking one picks it.
4. **Indonesian throughout**
   - Every service has a spoken Indonesian name, used in choices and in what Nara says when she opens it:
     "pemeriksaan keamanan situs", not "Web Security Scan".
   - A reply from the agent that is in English is replaced by an Indonesian one.

## Non-goals
- A wake word, streaming transcription, or a different voice.
- Reading a menu at the start of every session (approach 3, not chosen).
- Changing the screen titles of the pages. Only what Nara says changes.

## Anti-goals (a failure even if it works)
- Nara asks "mau yang mana?" when the request was clear ("buka log audit", "periksa contoh.com di web security").
  Instant commands and clear requests behave exactly as today.
- A correction changes a value the user dictated, for example a username that really is "fishing".
  **Dictated text keeps the raw transcript.**
- Choices open anything outside the catalog, or fill a value the user never said.
- Turns get noticeably slower. The only added wait is the longer pause (+0.4 s). A dangling sentence costs one more
  listening round, and only when it dangles.

## Constraints
- The existing safety rules stay:
  - Choices hold catalog ids only.
  - The chosen target and any values are built on the server from the catalog and the user's own words
    (`validateField` + `mentioned`).
  - Confirmation for runs is unchanged.
- **Vocabulary hint:** gemini-3.5-transcribe's response to `prompt` is untested (only nemotron was tried, with no
  effect).
  - **Measure first:** 10 Indonesian commands made with Aivene TTS in two voices, each transcribed with and without
    the hint, plus a 2 s near-silent clip with the hint.
  - **Adopt it only if** it makes fewer errors and never echoes the hint on the silent clip.
  - **Cost:** roughly 25 Aivene calls. The key and the results' audio are never printed.
- No paid OSINT providers are called. Tests never call Aivene.
- Language rules:
  - Replies and messages are in Indonesian.
  - Code and specs are in English, like the rest of the repo.
- Testing uses the isolated test server on port 3120, never the user's :3000 server.

## Approaches (considered; the user chose 2)
1. **Fixed rules only.** Detector, pause and dangling-word changes, a correction list, and choices only when the
   user's words match more than one service. Fast and predictable, but vague requests ("ada yang aneh dengan
   email kantor") never trigger a question.
2. **Fixed rules plus AI help (chosen).** Everything in 1, plus the transcription vocabulary hint (if measured
   useful), the agent's `ask_choice` tool for vague requests, a "menu" command, Indonesian spoken names, and the
   English-reply guard. The AI only decides *when* to ask; the answer is always read locally. Cost: +0.4 s per turn.
3. **Full menu mode.** Every session opens with a numbered menu and the user always picks by number. The most
   predictable, but about 10 s more per session and slow for analysts who know the commands.

## How it works

### Listening (browser, `voice-capture.ts`, `server-voice.ts`, `ai-assistant.tsx`)
- **`createSpeechDetector`**
  - Default `silenceMs` becomes 1200.
  - Once speaking, a level at or above `keepRatio` (0.6) × the start threshold still counts as speech.
  - The start threshold is unchanged.
- **New pure module `src/features/assistant/heard.ts`** (browser and server):
  - `correctHeard(text)`: whole-word, case-insensitive replacements from a list. Initial list, extended with what
    the live measurement actually mishears:

    | Heard | Becomes |
    |---|---|
    | fishing / pishing / fising | phishing |
    | malwer / mal wer / malwar | malware |
    | data bris / data bridge / data breech / data brich | data breach |
    | jalan kan | jalankan |
    | web sekuriti | web security |
    | hardning / har dening | hardening |
    | e-mail | email |

  - `isDangling(text)`: after trailing punctuation is stripped, the last word is one of:
    - a connector: dan, lalu, kemudian, terus, atau, serta, dengan, untuk, ke, di, dari, yang, pada, buat;
    - a value marker: titik, et, garis, tanda, domain, email, alamat, nomor, username, akun, url, situs, hash, ip;
    - a verb that needs an object: periksa, cek, cari, buka, isi, scan, pindai, telusuri, analisis, tolong.
- **Continuation, in `ai-assistant.tsx`:**
  - **When it applies:** a final transcript that `isDangling`, outside a pending confirmation or a pending choice.
  - **What happens:**
    - It is kept, not handled.
    - The panel shows "Silakan lanjutkan…", without speaking.
    - Nara listens again, with a 5 s wait.
  - **The next piece:** the transcripts are joined with a space, at most 2 joins and 800 characters.
  - **If nothing more is said:** the kept piece is handled as it is.
- **Order inside `handle`:**
  1. `correctHeard` for commands, confirmations and choices. The panel's "Anda: …" shows the corrected text.
  2. Dictation receives the **raw** transcript.
  3. The server's `normalizeSpoken` also applies `correctHeard`. This is safe because applying it twice gives the
     same text.

### Vocabulary hint (server, `aivene.ts`, `transcribe/route.ts`)
- `createAiveneTranscription` gains an optional `prompt`.
- The route passes a fixed hint built from the catalog's terms plus "titik", "et", "jalankan", "batal", "ya".
- It is turned on only after the measurement above. `ASSISTANT_STT_PROMPT=false` turns it off.
- If the measurement shows no gain, the code stays out. The README records the result either way.

### Choices (server, `engine.ts`, `catalog.ts`, `/api/assistant`)
- **Catalog:** every page and feature gains `spoken` (Indonesian, short, works after "Satu," and after "Saya buka").

  | Feature id | Spoken name |
  |---|---|
  | osint-domain | pemeriksaan domain dan IP |
  | osint-identity | pencarian akun dan email |
  | phishing | pemeriksaan phishing |
  | malware-scan | pemeriksaan malware |
  | web-security | pemeriksaan keamanan situs |
  | data-breach | pencarian kebocoran data |
  | os-hardening | audit keamanan server |

  - Pages default to their title. `network-anomaly` gets "anomali jaringan".
- **Response:** `AssistantResponse` gains `choices?: { options: { id, title, spoken }[] } | null`, with 2–7 options.
  The reply is built by the server:
  > "Mau yang mana? Satu, X. Dua, Y. Sebutkan nomornya."

  The model's own text is not used for a choice turn.
- **Agent tool `ask_choice`:**
  - **Argument:** `options: targetId[]`, enum from the catalog.
  - **Description:** use it when the request fits 2–4 services or pages and the user named none; never when the
    request is clear.
  - **Validation:** unknown ids are dropped, duplicates removed, at most 4 kept.
  - **When it counts:** with fewer than 2 valid ids the call is ignored. A valid choice returns only the choices; any
    navigation, fill, run, press or result list in the same answer is dropped. The model asked because it was
    unsure.
- **`menuCommand(message)`:** runs before the model, like `instantCommand`. It answers the menu phrases with all 7
  features.
- **Fallback:** when there is no AI and no value was found, a request whose words match two or more features gets
  choices (top 4) instead of the result list.
- **`/api/assistant` event `choose`:**
  - **Request:** `{ event: "choose", choice: <target id>, message: <the user's first request> }`.
  - **Handling:** `chooseTarget(id, message)` runs with no model call.
    - It opens the target.
    - For a feature it fills any values from `message` that pass `validateField` + `mentioned` for that feature's
      fields, giving a "fill" action.
    - Otherwise it gives an "open" action.
  - **Errors:** an unknown id → 422.
  - **Limits:** it counts against the same 20-per-minute limit.
- **Indonesian names in speech:** `spokenSummary`, `instantCommand` replies and `action.title` use `spoken`. The
  agent instructions list the spoken names and say to use them.
- **English guard:**
  - `looksEnglish(text)`: at least 3 common English function words and more than twice as many English as
    Indonesian ones.
  - Such a reply is replaced by `spokenSummary(...)`.
  - When there was no action either, it is replaced by "Maaf, bisa diulangi? Atau ucapkan menu untuk melihat
    pilihan layanan."

### Choices (browser, `ai-assistant.tsx`, new pure `src/features/assistant/choices.ts`)
- **`pickChoice(utterance, options)`** returns an index, "cancel" or null:

  | What the user says | Result |
  |---|---|
  | A number word (satu … tujuh) or digit, with or without "nomor", "pilihan", "yang" | That index |
  | An ordinal (pertama, kesatu, kedua … ketujuh) | That index |
  | Words that match exactly one option's spoken name, title or keywords | That index |
  | "batal", "tidak", "nggak", "enggak" | "cancel" |
  | Two different numbers | null |

- **While choices are pending:**
  - **A pick** sends `choose`; the action is then applied like any other.
  - **"cancel"** gives "Baik, dibatalkan."
  - **The first miss** gives "Maaf, sebutkan nomornya saja, satu sampai N."
  - **The second miss** clears the choices and handles the utterance as a new command.
  - **"Ulangi" and stop phrases** keep working as today.
  - **Navigation, stop and a new choice list** clear the pending choices.
- **The panel** lists the options numbered, as buttons. Clicking one equals saying its number.
- **Arrival after a pick:**
  - The `choose` response carries `arrive: { say: string; field?: string }`, built on the server from the catalog
    (builder's call).
  - A feature with exactly one input field opens with "Halaman X terbuka. Sebutkan <label field>." That field
    becomes the dictation target, found by its label with `findField`.
  - A feature with several fields says "Halaman X terbuka. Sebutkan yang ingin diperiksa."
  - A "fill" action keeps today's "kolom sudah terisi. Ucapkan jalankan untuk memulai."
- **The browser's own recognizer:** when Nara falls back to the browser's own recognizer (Web Speech), it decides
  the end of speech itself, so the detector changes do not apply there. Corrections, continuation and choices
  still do.

## Verification
- **Unit tests (vitest):**
  - Detector: a dip to 0.7 × threshold for 1 s does not end the turn; 1.2 s below the keep level does; 1.0 s
    of silence does not.
  - `isDangling`: positive and negative cases.
  - `correctHeard`: each entry; no change inside longer words; idempotent; "phishing" unchanged.
  - `pickChoice`: the table above, including a miss and two numbers.
  - `ask_choice`: unknown ids dropped; fewer than 2 ignored; more than 4 capped; other actions dropped.
  - `menuCommand`.
  - `chooseTarget`: fill only with spoken values; open otherwise; unknown id rejected.
  - `looksEnglish` and the replacement.
  - Fallback choices.
  - Route: `choose` accepted and rejected cases.
- **Live (Aivene, a few cents):**
  - The vocabulary-hint measurement.
  - The agent on 5 vague and 5 clear requests: vague ones should get `ask_choice`; clear ones must not.
- **Browser (Edge on the isolated server):**
  - "menu" → "dua" → the page opens, and the field is ready for dictation.
  - A clicked option works the same way.
  - A transcript with a mid-sentence pause, fed through a fake microphone file, reaches the agent as one sentence.
    If the fake microphone cannot be driven reliably, the detector unit test and a manual check stand in for it,
    and the report says so.

## Left to the builder
- The exact word lists for corrections, dangling words, English and Indonesian function words, and the menu phrases.
  Start from the lists above and extend them from measured mishearings.
- Thresholds, if the browser check shows 0.6 / 1.2 s are wrong. Any change is recorded.
- The panel styling of the option list, matching the existing panel.
