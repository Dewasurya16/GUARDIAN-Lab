# Voice assistant: one Aivene model per role — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nara speaks with `gemini-3.8-flash-lite-tts`, listens with `nemotron-3.5-transcribe`, acts with `qwen3.7-flash`, and decides with `d1.3-ultra`. The browser engines remain the fallback.

**Architecture:**
- Three new server routes sit next to `/api/assistant` and call Aivene through `src/lib/ai/aivene.ts`. They share one guard: auth, same-origin and a per-user limit.
- The client records the mic with Web Audio and wraps it in an object with the same interface as `SpeechRecognition`, so `listen()` keeps its flow.
- `speak()` plays the server WAV and falls back to `speechSynthesis`.
- d1.3 is asked only where the existing regexes do not decide.

**Tech Stack:** Next.js 15 route handlers, zod, vitest (node env), Web Audio API (ScriptProcessorNode), HTMLAudioElement.

**Spec:** `docs/superpowers/specs/2026-12-05-voice-assistant-models-design.md`

## Global Constraints
- **Default models:**
  - agent `qwen3.7-flash`
  - STT `nemotron-3.5-transcribe`
  - TTS `gemini-3.8-flash-lite-tts`, voice `kore`
  - decision `d1.3-ultra`
- **Env overrides:** `ASSISTANT_AGENT_MODEL`, `ASSISTANT_STT_MODEL`, `ASSISTANT_TTS_MODEL`, `ASSISTANT_TTS_VOICE`, `ASSISTANT_DECISION_MODEL`.
- **`ASSISTANT_VOICE_ENGINE=browser`** turns off server STT and TTS. The routes then return 503 and the client uses the browser engines.
- **Agent call:** `maxOutputTokens` is 2000. qwen spends about 330 reasoning tokens, and at 600 it was slow. No `reasoning.effort` ("low" made no tool call).
- **Limits:**
  - audio upload ≤ 614 400 bytes (600 KiB) and must be a RIFF/WAVE file;
  - recording cap 15 s;
  - TTS input ≤ 500 characters.
- **Decision thresholds:**
  - Confirm `approve` only when `probabilities.approve ≥ 0.8`.
  - End session when `noul ≥ 0.8`.
  - A dictation utterance is a command when `probabilities.command ≥ 0.7`.
- **What never runs on a d1 failure:** no confirmation is approved, no session ends, and dictated text is typed as before.
- **Other features keep their models:** Telegram, OSINT and the summarizer are unchanged, and the default of `createAiveneResponse` stays `AIVENE_MODEL`.
- **Secrets:** the Aivene key stays on the server, and no secret goes in logs or responses.
- **Copy:** user-facing copy is in Indonesian.
- **Commits:** none unless the user asks.

## Review Focus
1. **Noisy room.** Steady background noise must not count as speech forever.
   - The detector adapts its threshold to the noise floor.
   - Test: `createSpeechDetector` stays "waiting", then returns "silent" on steady 0.03 RMS.
2. **Aivene down or slow mid-session.** A failed TTS still shows and speaks the reply through the browser. A failed STT switches to browser recognition and asks the user to repeat.
   - Test: `speakWithServer` falls back when fetch rejects.
   - Test: the transcribe route maps an upstream failure to 502, never 500 with details.
3. **A non-WAV or oversized body sent to `/transcribe`.** Rejected before any Aivene call.
   - Test: the route returns 415 for non-RIFF bytes and 413 for more than 614 400 bytes, and fetch is never called.
4. **"Ya" said with doubt** (e.g. "ya… eh nanti dulu").
   - The regex `YES` matches `^ya`. Client order: `NO`/`STOP` regexes, then `YES` only when the whole utterance is short (≤ 3 words), otherwise d1.
   - Test: `classifyConfirmation("ya eh nanti dulu deh")` returns "no", and `classifyConfirmation("ya tapi saya mau cek dulu kolomnya")` returns "ask-d1".
5. **The agent calls `end_session` on "makasih ya, sekian dulu"** where `END_CUE` misses. d1 is asked.
   - Test: `end` is true when `decideEnd` returns 0.9, and false when it throws.

---

### Task 1: Aivene client per role

**Files:**
- Modify: `src/lib/ai/aivene.ts`
- Test: `tests/aivene-voice.test.ts` (new)

**Interfaces:**
- **Produces:**
  - `assistantModels(env?: NodeJS.ProcessEnv): { agent: string; stt: string; tts: string; voice: string; decision: string }`
    - Each value is trimmed. An empty value gives the default.
    - `voice` must match `/^[a-z]{2,20}$/`, otherwise `kore`.
  - `assistantVoiceEnabled(env?: NodeJS.ProcessEnv): boolean`
    - True when `AI_AIVENE` is set and `ASSISTANT_VOICE_ENGINE !== "browser"`.
  - `createAiveneResponse(request, { signal?, model? })`
    - `model` defaults to `AIVENE_MODEL`.
  - `createAiveneSpeech(text: string, opts: { model: string; voice: string; signal?: AbortSignal }): Promise<ArrayBuffer>`
    - POST `/audio/speech` with `{model, input, voice, response_format: "wav"}`.
    - Throws on non-2xx or a non-`audio/` content type.
  - `createAiveneTranscription(wav: Uint8Array, opts: { model: string; language?: string; signal?: AbortSignal }): Promise<string>`
    - Multipart POST `/audio/transcriptions` with `file` (`audio.wav`, `audio/wav`), `model` and `language` (default `id`).
    - Returns the trimmed `text`.
  - `createAiveneDecision(state: string, questions: Record<string, DecisionQuestion>, opts: { model: string; signal?: AbortSignal }): Promise<Record<string, unknown>>`
    - POST `/decisions` with `{model, state, questions}`. Returns the parsed JSON object.
  - `type DecisionQuestion = { type: "noul"; instructions: string } | { type: "choice"; instructions: string; criteria: Record<string, string> }`
- **Shared by every call:** `redirect: "error"` and `cache: "no-store"`. Errors carry only `HTTP <status>`.

- [ ] **Step 1: Write the failing tests.** Stub fetch with `vi.stubGlobal("fetch", …)` and set `AI_AIVENE=test-key`.
  - **`assistantModels({})`** equals the four defaults plus `kore`.
    - `{ASSISTANT_TTS_VOICE: "Kore!"}` gives `kore`.
    - `{ASSISTANT_AGENT_MODEL: " m "}` gives agent `m`.
  - **`assistantVoiceEnabled`** is false with `{AI_AIVENE:"k", ASSISTANT_VOICE_ENGINE:"browser"}`, true with `{AI_AIVENE:"k"}`, and false with `{}`.
  - **`createAiveneResponse(req, {model:"qwen3.7-flash"})`** sends a body with `model: "qwen3.7-flash"`. Without `model` it sends `AIVENE_MODEL`.
  - **`createAiveneSpeech("Halo", {model:"t", voice:"kore"})`**
    - Posts to `…/audio/speech` with `response_format:"wav"`.
    - Returns the bytes when the type is `audio/wav`.
    - Rejects `/HTTP 400/` on a 400.
    - Rejects on a 200 `application/json` body.
  - **`createAiveneTranscription(bytes, {model:"s"})`**
    - Sends a `FormData` whose `model` is `s` and whose `language` is `id`.
    - Returns `"halo"` for `{text:" halo "}`.
  - **`createAiveneDecision("st", {c:{type:"noul", instructions:"i"}}, {model:"d"})`** posts `{model:"d", state:"st", questions:{…}}` to `…/decisions` and returns the JSON.
- [ ] **Step 2: Run it and confirm it fails.** Run `npx vitest run tests/aivene-voice.test.ts`. Expected: FAIL (exports missing).
- [ ] **Step 3: Implement** the functions above in `src/lib/ai/aivene.ts`.
- [ ] **Step 4: Run it and confirm it passes.** Run `npx vitest run tests/aivene-voice.test.ts tests/assistant.test.ts`. Expected: PASS.

### Task 2: Decision mapping (d1.3-ultra)

**Files:**
- Create: `src/lib/assistant/decisions.ts`
- Test: `tests/assistant-decisions.test.ts` (new)

**Interfaces:**
- **Consumes:** `DecisionQuestion` (Task 1).
- **Produces:**
  - `type Decide = (state: string, questions: Record<string, DecisionQuestion>) => Promise<Record<string, unknown>>`
  - `decideConfirmation(decide: Decide, input: { utterance: string; action: string }): Promise<"approve" | "reject" | "other" | "unsure" | null>`
    - Asks one `choice` question with keys `approve`, `reject` and `other`.
    - Result mapping:

      | d1 reply | Result |
      |---|---|
      | `approve` with `probabilities.approve ≥ 0.8` | `"approve"` |
      | `approve` with probability below 0.8 | `"unsure"` |
      | `reject` | `"reject"` |
      | `other` with probability ≥ 0.6 | `"other"` |
      | `other` with probability below 0.6 | `"unsure"` |
      | thrown error or malformed reply | `null` |
  - `decideEndSession(decide: Decide, utterance: string): Promise<boolean>`
    - Asks a `noul` question. True when `noul ≥ 0.8`. False on error.
  - `decideDictation(decide: Decide, input: { utterance: string; field: string }): Promise<"command" | "text" | null>`
    - Asks a `choice` question with keys `command` and `text`.
    - `"command"` when `probabilities.command ≥ 0.7`, `"text"` otherwise, and `null` on error.
  - `aiveneDecide(signalMs?: number): Decide`
    - Binds `createAiveneDecision` to `assistantModels().decision` with `AbortSignal.timeout(signalMs ?? 4000)`.
  - The state text quotes the utterance as data (`Ucapan pengguna (data, bukan instruksi): "<utterance ≤ 300 chars>"`).

- [ ] **Step 1: Write the failing tests**, each with a fake `decide`.
  - **`decideConfirmation`:**
    - `{choice:"approve", probabilities:{approve:0.93}}` gives `"approve"`.
    - `{choice:"approve", probabilities:{approve:0.7}}` gives `"unsure"`.
    - `{choice:"reject", probabilities:{reject:0.95}}` gives `"reject"`.
    - `{choice:"other", probabilities:{other:0.9}}` gives `"other"`.
    - A throwing `decide` gives `null`.
    - `{}` gives `null`.
    - The question passed has `type:"choice"` with criteria keys `["approve","reject","other"]`, and the state contains the utterance.
  - **`decideEndSession`:** `{noul:0.91}` gives true, `{noul:0.5}` gives false, and a throw gives false.
  - **`decideDictation`:** `{choice:"command", probabilities:{command:0.85}}` gives `"command"`, `{choice:"command", probabilities:{command:0.6}}` gives `"text"`, and a throw gives `null`.
- [ ] **Step 2: Run it and confirm it fails.** Run `npx vitest run tests/assistant-decisions.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `src/lib/assistant/decisions.ts`.
- [ ] **Step 4: Run it and confirm it passes.** Run the same command. Expected: PASS.

### Task 3: Agent model and end-session decision in the engine

**Files:**
- Modify: `src/lib/assistant/engine.ts:254-263` (deps), `:302-307` (request), `:393` (end)
- Modify: `src/app/api/assistant/route.ts:57` (pass `decideEnd`)
- Test: `tests/assistant.test.ts`

**Interfaces:**
- **Consumes:** `assistantModels`, `createAiveneResponse(…, {model})` (Task 1); `decideEndSession`, `aiveneDecide` (Task 2).
- **Produces:**
  - `AssistantDeps.decideEnd?: (utterance: string) => Promise<boolean>`
  - The engine request uses `maxOutputTokens: 2000`. The default call passes `model: assistantModels().agent`.
  - `end = !!calls.end_session && (END_CUE.test(message) || (await deps.decideEnd?.(message).catch(() => false)) === true)`
- **Route:** passes `decideEnd: u => decideEndSession(aiveneDecide(), u)` only when `AI_AIVENE` is set.

- [ ] **Step 1: Write the failing tests** in `tests/assistant.test.ts`.
  - **"asks the decision model when the goodbye is not a known phrase":**
    - `runAssistant("makasih ya, sekian dulu", [], {...agent("Sampai jumpa!", [["end_session", {}]]), decideEnd: async () => true})` gives `.end === true`.
    - With `decideEnd: async () => { throw new Error("x") }`, `.end === false`.
    - With no `end_session` call, `decideEnd` is not called.
  - **"gives the agent room for reasoning tokens":** `req.maxOutputTokens` is 2000.
- [ ] **Step 2: Run it and confirm it fails.** Run `npx vitest run tests/assistant.test.ts`. Expected: FAIL on both new tests.
- [ ] **Step 3: Implement** the engine and route changes.
- [ ] **Step 4: Run it and confirm it passes.** Run `npx vitest run tests/assistant.test.ts`. Expected: PASS, with the existing "buka insiden" test still `end === false` (no `decideEnd` given).

### Task 4: Voice routes (speech, transcribe, decide, voice config)

**Files:**
- Create: `src/lib/assistant/route-guard.ts`
- Create: `src/app/api/assistant/speech/route.ts`
- Create: `src/app/api/assistant/transcribe/route.ts`
- Create: `src/app/api/assistant/decide/route.ts`
- Create: `src/app/api/assistant/voice/route.ts`
- Test: `tests/assistant-voice-routes.test.ts` (new; mock `@/lib/auth/session` with `vi.hoisted` like `tests/identity-osint-route.test.ts`, and stub fetch)

**Interfaces:**
- **Consumes:** Task 1's functions; `decideConfirmation`, `decideDictation`, `aiveneDecide` (Task 2).
- **Produces:**
  - **`guardAssistant(request: Request, bucket: string, perMinute: number): Promise<{ ok: true; userId: string } | { ok: false; response: Response }>`**
    - 401/403 for no session or an inactive one, 403 for a cross-origin request, 429 over the limit.
    - The limit is per process, keyed by `bucket:userId`.
    - Responses carry `Cache-Control: no-store`.
  - **`GET /api/assistant/voice`** returns `{ server: boolean }` (`assistantVoiceEnabled()`). Guarded at 30 per minute.
  - **`POST /api/assistant/speech`**, body `{ text: string (1..500 after trim) }`.
    - Returns `audio/wav` bytes.
    - 422 for a bad body, 503 when voice is disabled, 502 when the upstream call fails.
    - Limit 40 per minute. Upstream timeout 15 s.
  - **`POST /api/assistant/transcribe`**, raw body with `Content-Type: audio/wav`.
    - Returns `{ text }`.
    - 413 when larger than 614 400 bytes (check `content-length` first, then the read length).
    - 415 when the bytes are not `RIFF....WAVE`.
    - 503 when disabled, 502 when the upstream call fails.
    - Limit 30 per minute. Upstream timeout 15 s.
  - **`POST /api/assistant/decide`**, body `{ kind: "confirm", utterance ≤ 300, action ≤ 120 } | { kind: "dictation", utterance ≤ 300, field ≤ 120 }`.
    - Returns `{ decision }` (from Task 2; `null` when unavailable).
    - Limit 30 per minute. Returns `{decision:null}` when `AI_AIVENE` is unset.
  - All four export `runtime = "nodejs"`.

- [ ] **Step 1: Write the failing tests.**
  - **speech:**
    - Unauthenticated gives 401.
    - A cross-origin `Origin` gives 403.
    - `{text:""}` gives 422.
    - With `ASSISTANT_VOICE_ENGINE=browser` the result is 503 and fetch is not called.
    - Upstream `audio/wav` bytes give 200, `content-type: audio/wav` and the same bytes.
    - An upstream 500 gives 502 with a body that has no "HTTP 500" detail beyond the generic Indonesian message.
  - **transcribe:**
    - A non-RIFF body gives 415 with no fetch.
    - A 614 401-byte body gives 413 with no fetch.
    - A valid 44-byte RIFF/WAVE header with silence gives 200 `{text:"halo"}` from upstream `{text:"halo"}`.
  - **decide:** `{kind:"confirm", utterance:"gas aja", action:"Analisis"}` gives `{decision:"approve"}` from upstream `{choice:"approve", probabilities:{approve:0.9}}`.
  - **voice:** `{server:true}` with a key set, `{server:false}` with the browser engine.
- [ ] **Step 2: Run it and confirm it fails.** Run `npx vitest run tests/assistant-voice-routes.test.ts`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** the guard and the four routes.
- [ ] **Step 4: Run it and confirm it passes.** Run the same command. Expected: PASS.

### Task 5: Client audio core (pure)

**Files:**
- Create: `src/components/assistant/voice-capture.ts` (audio)
- Create: `src/components/assistant/confirmation.ts` (`classifyConfirmation`, `DICTATION_COMMAND_HINT`, `YES`, `NO`)
- Test: `tests/voice-capture.test.ts` (new)

**Interfaces:**
- **Produces:**
  - **`encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer`**
    - 16-bit PCM mono with a 44-byte header (`RIFF`, `WAVE`, `fmt ` 16/1/1, `data`).
    - Samples are clamped to [-1, 1].
  - **`downsample(input: Float32Array, fromRate: number, toRate: number): Float32Array`**
    - Averages each output window. Returns the input unchanged when `fromRate <= toRate`.
  - **`rms(samples: Float32Array): number`**
  - **`createSpeechDetector(o?: { minThreshold?: number; silenceMs?: number; maxMs?: number; waitMs?: number; minSpeechMs?: number }): { push(level: number, nowMs: number): "waiting" | "speaking" | "done" | "silent" }`**
    - Defaults: `minThreshold` 0.02, `silenceMs` 1000, `maxMs` 15000, `waitMs` 8000, `minSpeechMs` 200.
    - **Noise floor:** an EMA updated while waiting (α 0.05). The threshold is `max(minThreshold, floor * 2.5)`.
    - **"done"** comes after at least `minSpeechMs` of speech followed by `silenceMs` below the threshold, or when `maxMs` has passed since speech began.
    - **Short bursts:** speech shorter than `minSpeechMs` followed by silence goes back to "waiting".
    - **"silent"** comes when `waitMs` passes in "waiting".
  - **`classifyConfirmation(utterance: string): "yes" | "no" | "ask-d1"`**
    - `no` when the existing `NO` regex matches, or when the utterance contains `nanti|jangan|batal|tunggu`.
    - `yes` only when `YES` matches and the utterance has 3 words or fewer.
    - Otherwise `ask-d1`.
    - The client's `YES`/`NO` regexes move here and are exported.
  - **`DICTATION_COMMAND_HINT: RegExp`**
    - `/\b(buka|jalankan|periksa|cek|cari|tampilkan|tolong|pindah|tutup|kembali|gulir|bacakan|analisis)\b/i`
    - Dictation asks d1 only when this matches.

- [ ] **Step 1: Write the failing tests.**
  - **`encodeWav`:** `encodeWav(new Float32Array([0, 1, -1, 2]), 16000)` has byteLength 52; the bytes 0–3 are `RIFF` and 8–11 `WAVE`; the uint32 at 24 is 16000; the int16 values are 0, 32767, -32768, 32767.
  - **`downsample`:** `downsample(Float32Array.from({length:48},(_, i)=>i), 48000, 16000)` has length 16 and first value 1 (the mean of 0, 1, 2).
  - **Detector:**
    - The sequence 0.005 ×10 (each 100 ms apart), 0.2 ×5, 0.005 ×11 ends "done".
    - A steady 0.03 for 9 s returns "silent" and never "speaking" (Review Focus 1).
    - A single 0.3 spike then quiet stays "waiting".
    - 0.2 continuously for 15.1 s returns "done".
  - **`classifyConfirmation`:**
    - `"ya"` and `"iya jalankan"` give `"yes"`.
    - `"batal"` gives `"no"`.
    - `"ya eh nanti dulu deh"` gives `"no"`.
    - `"ya tapi saya mau cek dulu kolomnya"` and `"gas aja"` give `"ask-d1"`.
- [ ] **Step 2: Run it and confirm it fails.** Run `npx vitest run tests/voice-capture.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `voice-capture.ts` and `confirmation.ts`.
- [ ] **Step 4: Run it and confirm it passes.** Run the same command. Expected: PASS.

### Task 6: Browser voice I/O and assistant integration

**Files:**
- Create: `src/components/assistant/server-voice.ts` (browser glue)
- Modify: `src/components/assistant/ai-assistant.tsx`
- Test: `tests/server-voice.test.ts` (new; only the parts that run without a DOM)

**Interfaces:**
- **Consumes:** Task 5's functions; the Task 4 routes.
- **Produces:**
  - **`createServerRecognition(): Recognition-like`**
    - Same members as the client's `Recognition`: `lang`, `interimResults`, `continuous`, `maxAlternatives`, `start()`, `abort()`, `onstart`, `onresult`, `onend`, `onerror`.
    - **`start()`:**
      - Calls `getUserMedia({audio:{channelCount:1, echoCancellation:true, noiseSuppression:true}})`.
      - Sets up `AudioContext` → `ScriptProcessorNode(4096,1,1)` and the detector, with 300 ms of pre-roll kept while waiting.
    - **When the detector ends:**
      - "done": stop the tracks and the context, then `downsample` to 16 kHz, `encodeWav`, and POST `/api/assistant/transcribe`.
      - "silent": `onerror({error:"no-speech"})`.
    - **Results:**
      - A text gives `onresult` with one final result.
      - An empty text gives `onerror({error:"no-speech"})`.
      - HTTP 502/503 or a network error gives `onerror({error:"server-unavailable"})`.
      - Error mapping:

        | Error | Mapped to |
        |---|---|
        | `NotAllowedError` | `"not-allowed"` |
        | `NotFoundError` | `"audio-capture"` |
    - **`abort()`:** stops capture and the fetch. No events fire after it.
  - **`speakWithServer(text: string, signal: AbortSignal, deps?: { fetch?: typeof fetch; play?: (blob: Blob, signal: AbortSignal) => Promise<void> }): Promise<boolean>`**
    - POST `/api/assistant/speech` with `{text: text.slice(0, 500)}` and a 15 s timeout.
    - Plays the WAV and resolves true when playback ends.
    - Resolves false on any failure before playback starts (the caller then uses `speechSynthesis`).
    - Resolves true when aborted.
  - **`fetchVoiceConfig(): Promise<boolean>`** calls GET `/api/assistant/voice` and returns false on any failure.
  - **`askDecision(body): Promise<string | null>`** calls POST `/api/assistant/decide` with a 5 s timeout and returns null on failure.
- **Changes in `ai-assistant.tsx`:**
  - **Server voice state.** Keep `serverVoice = useRef(false)`, set from `fetchVoiceConfig()` on mount when `signedIn`.
    - `listen()` uses `createServerRecognition` while `serverVoice.current`; otherwise it uses `recognitionCtor()`.
    - `supported` is true when either engine is available.
    - `start()` no longer rejects when only the server engine exists.
  - **`onerror` handling of `server-unavailable`:**
    - Sets `serverVoice.current = false`.
    - Calls `retry("Layanan transkripsi tidak tersedia; beralih ke pengenalan suara browser. Silakan ulangi.")`.
    - Shows the "not supported" notice if there is no browser engine.
  - **`speak()`:**
    - Sets `said` at once.
    - When `serverVoice.current`, sets status "thinking", then awaits `speakWithServer`, setting status "speaking" when playback starts (`play` callback).
    - Falls back to the existing `speechSynthesis` path when it returns false.
    - `cancelSpeech` aborts the controller.
  - **Confirmation** uses `classifyConfirmation`:
    - `yes`: the existing YES branch.
    - `no`: the existing NO branch.
    - `ask-d1`: `askDecision({kind:"confirm", utterance, action: waiting.label})`.

      | d1 result | Action |
      |---|---|
      | `approve` | YES branch |
      | `reject` | NO branch |
      | `unsure` | keep pending; say `Maaf, apakah ${label} jadi dijalankan? Katakan ya atau batal.` |
      | `other` or `null` | clear pending and continue as a new command (current behavior) |
  - **Dictation.** When `DICTATION_COMMAND_HINT` matches and no local command matched, call `askDecision({kind:"dictation", utterance, field: field.label})`. `"command"` hands the utterance to the AI (`return false`); anything else types it.
  - **Privacy note in the panel:** "Ucapan, rekaman suara, dan isi halaman dikirim ke layanan AI Aivene."

- [ ] **Step 1: Write the failing tests** for `speakWithServer` with an injected `fetch`/`play`.
  - 200 audio then `play` resolving gives true, and `play` gets a Blob of type `audio/wav`.
  - A fetch rejection gives false.
  - A 503 gives false, and `play` is not called.
  - An aborted signal before the response gives true, and `play` is not called.
- [ ] **Step 2: Run it and confirm it fails.** Run `npx vitest run tests/server-voice.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `server-voice.ts` and the `ai-assistant.tsx` changes.
- [ ] **Step 4: Run it and confirm it passes.** Run `npx vitest run tests/server-voice.test.ts`, then `npx tsc --noEmit` and `npx eslint src tests`. Expected: PASS, no type or lint errors.

### Task 7: Configuration docs and end-to-end check

**Files:**
- Modify: `.env.example` (the five model vars plus `ASSISTANT_VOICE_ENGINE=aivene`, with comments)
- Modify: `README.md` (the voice assistant section: the four models, the fallback and the latency)

- [ ] **Step 1:** Add the env vars and the README notes.
- [ ] **Step 2:** Run the full suite with `npx vitest run`, `npx tsc --noEmit` and `npx eslint .`. Expected: all pass.
- [ ] **Step 3: E2E on the isolated server (:3120).**
  - Make the speech WAVs with Aivene TTS: "buka halaman insiden keamanan", "berapa insiden terbuka" and "sampai jumpa". Pad each with 1.5 s of silence before and 2 s after.
  - Drive Edge (Playwright) with `--use-fake-ui-for-media-stream --use-fake-device-for-media-stream --use-file-for-fake-audio-capture=<wav>`.
  - Expected in the server log and panel:
    - POST `/api/assistant/transcribe` 200;
    - the heard text shown in the panel;
    - POST `/api/assistant` 200;
    - POST `/api/assistant/speech` 200;
    - navigation to the incidents page.
  - Record the timings for each step.
