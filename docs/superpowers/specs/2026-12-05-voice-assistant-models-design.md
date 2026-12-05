# Voice assistant (Nara): one Aivene model per role (short design)

## Intent
The user wants the website's voice assistant to run on four Aivene models, one per role:

| Role | Model |
|---|---|
| Speaking | `gemini-3.8-flash-lite-tts` |
| Listening | `nemotron-3.5-transcribe` |
| Agentic web operation | `qwen3.7-flash` |
| Decisions | `d1.3-ultra` |

Approved in conversation on 2026-12-05 ("lanjut").

## Measured on Aivene (2026-12-05)
- **`qwen3.7-flash`.** `POST /responses` with function tools returns a correct `function_call` in 2.2–2.8 s. Its output also contains `reasoning` items.
- **`nemotron-3.5-transcribe`.** `POST /audio/transcriptions` (multipart: `file` WAV, `model`, `language=id`) returns the right Indonesian text in 1.6–2.4 s.
- **`gemini-3.8-flash-lite-tts`.** `POST /audio/speech` with `{model, input, voice, response_format}` returns `audio/wav`, about 200 KB per sentence, in 3–4.5 s.
  - `voice` is required and must be one of 30 lowercase names, e.g. `kore`.
  - The model has no tool use, so it cannot be the agent.
- **`d1.3-ultra`.** Not available on `/responses` or `/chat/completions`. It answers on `POST /decisions` in about 0.9 s, given `{model, state, questions: {<key>: …}}`.
  - Question type `noul` takes `{type, instructions}` and returns `{noul: p}`.
  - Question type `choice` takes `{type, instructions, criteria: {<option>: <description>}}` and returns `{choice, confidence, probabilities}`.
  - Example: for "hmm nanti dulu deh" it gave `reject` at 0.95.

## Goals
- **Listening.**
  - The browser records the mic with Web Audio and detects speech by energy level.
  - Recording stops about 1 s after the user goes quiet; the cap is 15 s.
  - The audio is encoded as 16 kHz mono WAV and sent to `POST /api/assistant/transcribe`, which calls Nemotron.
- **Agent.** The assistant's Responses calls use `qwen3.7-flash`. Other features keep their models.
- **Speaking.**
  - `POST /api/assistant/speech` calls Gemini TTS with voice `kore`.
  - The client plays the WAV.
  - The reply text still appears in the panel at once.
- **Decisions (`d1.3-ultra`).**
  1. The user's answer to a pending confirmation (a run, a control press, a paid tool): `approve` / `reject` / `other`. The action runs only when the answer is `approve` with probability ≥ 0.8. Below that, the assistant asks again.
  2. Whether the user wants to end the session.
  3. In dictation mode, whether the utterance is a command or text to type.
  - Exact local phrases ("ya", "batal", "sampai jumpa") are still decided instantly by the existing regexes. d1.3 is asked only when they do not match.
- **Fallback.** If any Aivene call fails or times out, the assistant falls back to the browser's own engines:
  - recognition falls back to `SpeechRecognition`;
  - speech falls back to `speechSynthesis`;
  - decisions fall back to the regexes, which means "not approved".
- **Configuration.**
  - Model names live in `.env.local`: `ASSISTANT_AGENT_MODEL`, `ASSISTANT_STT_MODEL`, `ASSISTANT_TTS_MODEL`, `ASSISTANT_TTS_VOICE` and `ASSISTANT_DECISION_MODEL`.
  - The defaults are the four models above.

## Non-goals
- Streaming TTS or streaming STT.
- Changing other features' models (OSINT, Telegram, summarizer).
- AI deciding HITL approvals, which stay human-only.

## Constraints
- All four routes need a signed-in analyst and a same-origin request, and have per-user rate limits.
- The Aivene key stays on the server.
- Audio upload is capped at 15 s and about 600 KB of WAV. TTS input is capped at 500 characters.
- The client already notes that speech and page content go to Aivene. That note now also covers recorded audio.

## Approaches
1. **Chosen:** route per role through the existing Aivene client, keeping the browser engines as fallback. This reuses auth, limits and the current turn logic.
2. Streaming realtime audio API: lower latency, but none of these models offer it on Aivene.
3. Swapping only the agent model: does not meet the request.

## Consequences
- A turn takes about 10–20 s from the end of speech to the start of the spoken reply, against about 3–5 s before. The estimate in this design was 8–10 s.
- Recorded audio goes to Aivene instead of the browser vendor's recognizer.

## Implementation notes (measured during the build, 2026-12-05)
- **qwen3.7-flash and reasoning.**
  - The default effort spends 100–1300 reasoning tokens per turn (2–16 s). Greetings sometimes used all 2000 tokens and ended `incomplete`.
  - Effort `none` answers in 1–2 s but often skips tool calls.
  - Decisions (replaced by "Faster again" below: commands now run with `none`):
    - Greetings use `none`.
    - Commands use the default effort with a 1500-token cap.
    - A failed first call (incomplete, timeout or error) is retried once with `none`.
- **qwen sometimes says "saya buka …" without calling `navigate`.**
  - The engine opens the page when all of these hold:
    - the user clearly asked to open something;
    - there was no tool call;
    - the reply names exactly one page that the user's words also match.
  - It does the same for the shortened title ("Web Security" for "Web Security Scan").
- **TTS playback** needs `media-src 'self' blob:` in the CSP.
- **Voice config.** The client's lookup never blocks a turn. A failed lookup is retried at the next turn, and the server voice takes over once enabled.
- **End-of-speech detector:** minimum speech is 80 ms, not 200 ms, so a short "ya" over two 85 ms audio chunks still counts.
- **Nemotron accuracy.** It is accurate on clear sentences, but mishears some colloquial or short phrases:

  | Said | Heard |
  |---|---|
  | "jalankan" | "Sangkan" |
  | "sekian dulu" | "si kehendak Lu" |
  | "titik com" | "dot com" |

  The same errors occur when the original WAV files are sent directly, so the recording pipeline is not the cause.

## Follow-up: Indonesian throughout and faster actions (2026-12-05)

Request: "setting bahasa asistant ai dengan bahasa indonesia. percepat dalam melakukan tindakan."

### Language

- TTS requests send `language: "id"`. Gemini TTS then pronounces Indonesian words the Indonesian way.
- Transcription already sent `language=id`. It accepts ISO-639-1 only (`id-ID` gives HTTP 400).
- The agent instructions say to always answer in everyday Indonesian, even when the user mixes in English words. Technical terms (domain, URL, hash) may stay.
- The local confirmation reader counts "nggak", "ngga", "enggak", "gak" and "ga" as a refusal. "gak apa-apa, jalankan" still goes to d1.

### Speed

- **Instant commands** (`instantCommand` in `engine.ts`):
  - A plain "buka/pindah ke/tampilkan <halaman>" or "buka tab <label>" is answered without the agent model.
  - It needs one unambiguous catalog target or `kind=ui` control.
  - It skips anything with a value, a second step ("lalu"), a question, or another action verb.
  - A tab on the current page wins over a page with the same word, unless "halaman" was said.
- **Fill rescue:** the model sometimes says "saya isi …" without calling `fill_fields`.
  - When the user asked to fill or check and said exactly one value, that value is filled.
  - It must fit exactly one field on the page, by input type or label words.
  - It is validated like a model fill.
- **Act first:** the client navigates as soon as the reply arrives. The reply stays on screen, and the arrival message is spoken on the new page. Its audio is requested while the page loads. The arrival delay is 400 ms (was 700 ms).
- **Speech by sentence:**
  - At most three parts. A tiny opener rides with the next sentence, and a domain is never split.
  - The first part is requested alone; the rest are requested once it arrives.
  - Measured on Aivene: three parallel TTS calls took 2–13 s, and one alone took 2–5 s.
  - Whatever the server voice cannot say goes to the browser voice.
- **Caches:**
  - The client caches 30 sentences.
  - The server caches 40 sentences of up to 160 characters each, shares in-flight requests, and keys every entry per analyst so timing cannot reveal another analyst's text.
  - Failures are never cached.
- **Shorter turns:**
  - Replies are one short sentence.
  - The first agent call times out after 12 s, then retries quickly without reasoning.
  - End of speech is 0.8 s of quiet (was 1 s).

### Measured end to end (Edge, isolated dev server, fake microphone with TTS-made Indonesian commands)

- "buka halaman log audit": `/api/assistant` answered in 245 ms with no model call. The page changed about 1 s after the transcription. The arrival message played 2.6 s later.
- "Enggak, batal dulu" cancelled the pending run locally, with no server call.
- "Makasih ya, sekian dulu" ended the session through d1.
- **Transcription quality is now the main limit.** Direct API calls on the same five WAVs:

  | Model | Correct | Time |
  |---|---|---|
  | nemotron-3.5-transcribe | 0/5 | 0.7–3 s |
  | gemini-3.5-transcribe | 5/5 | 0.8–1.1 s, once 5.6 s |
  | gpt-4o-transcribe | 4/5 | 0.7–1.9 s |

  With Nemotron, "buka halaman log audit" became "Buka halaman log out it". The instant command was then missed, and the slow model path answered wrongly. The default stays Nemotron, as requested; `ASSISTANT_STT_MODEL=gemini-3.5-transcribe` switches.

**Decision (2026-12-05):** the user chose to switch listening to `gemini-3.5-transcribe`, which is now the default. `ASSISTANT_STT_MODEL` still overrides it.

## Follow-up: faster again (2026-12-05, second pass)

Request: "optimalisasi asistant ai menjadi lebih cepat".

### Where the time went

The voice test (five commands) took 5–28 s from the end of speech to Nara's voice. For "periksa example.com lalu jalankan", the agent alone ran 22.4 s: thinking hit the 12 s limit, then the call was retried.

Direct Aivene calls:

| Stage | Time | Notes |
|---|---|---|
| Agent, default or low effort | 3–18 s per command | |
| Agent, effort `none` | 0.9–1.5 s | |
| Transcription | 0.5–1.7 s | Trimming the silence made no difference. |
| Speech | 1.5–2.2 s short, 2.5–3.6 s long | Generation takes the time, not the download. `mp3` and `pcm` are ignored: it always returns WAV. |
| Decision | 0.6–0.7 s | |

- **Accuracy without thinking was no worse.** Six commands, run twice each: both modes sometimes only talked about an action without calling the tool. "cek domain contoh.com" failed once with thinking and once without.
- **The AI greeting was wasted.** It took 4.6 s in the voice test, past the client's 4 s limit, so the user heard the fixed fallback greeting anyway. Because its text changed every time, its audio could never be reused.

### Changes

- **Agent without thinking** (`reasoning: "none"`).
  - Each try has 8 s, and a failed call is retried once.
  - If the user asked for an action (open, fill, check, run, remember, show…) and the answer did nothing, the agent is asked once more with `tool_choice: "required"`. This takes about 1 s.
- **Goodbyes.** Without thinking, the agent did not call `end_session` in any of 3 probes. The decision model now checks two kinds of phrase, whether or not the agent called `end_session`:
  - a known goodbye phrase;
  - a softer wrap-up ("sekian", "itu aja").

  Thanks alone is not a goodbye.
- **Greeting without the model.** It is the persona greeting, with the user's name when long-term memory has one ("Halo Rizki, saya Nara. …").
- **Shared audio for fixed phrases** (`lib/assistant/voice-cache.ts`).
  - Covers the greeting, page announcements, confirmation prompts and other app phrases.
  - Each phrase's audio is made once, shared by every analyst (nothing personal in them), and kept in `.data/assistant/voice/`.
  - Other text keeps the per-analyst memory cache.
- **Shorter first part.** A first sentence over 60 characters is cut at a comma, with at least 20 characters on each side, so its audio is ready sooner. Server and browser use the same `splitSentences` (`features/assistant/sentences.ts`), so the fixed parts match.
- **Transcription backup request** (`lib/assistant/hedge.ts`).
  - When transcription has not answered after 3 s, the recording is sent again. The first answer wins, and the other request is aborted.
  - In the voice test, 2 of 15 calls hung for 8.5 s and 11.2 s with nothing else running. Direct calls never hung (0 of 25).
- **Memory fix.** The grounding check dropped facts that the model framed in its own words ("Nama panggilan pengguna: Rizki"), so "ingat, panggil saya Rizki" saved nothing. Framing words no longer count.

### Measured after (same voice test, Edge, isolated dev server)

Time from the end of speech to Nara's voice:

| Turn | Before | After |
|---|---|---|
| Click to greeting | 4–8 s | ~2 s |
| "buka halaman log audit" | 9 s | 3 s |
| "pindah ke web security" | 15 s | 4 s |
| "periksa example.com lalu jalankan" | 28 s | 7 s |
| "nggak, batal dulu" | 5 s | 2 s |
| "makasih ya, sekian dulu" | 8 s | 7 s |

- Fixed phrases took 2–3 s the first time and 60–380 ms after that.
- The whole session took 77 s, against 124 s before.
