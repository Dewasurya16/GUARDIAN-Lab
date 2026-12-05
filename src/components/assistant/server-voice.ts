/**
 * Browser side of Dian's server voice: record the mic and send it to the transcription model, play the
 * TTS model's WAV, and ask the decision model. Every function fails soft so the caller can fall back to
 * the browser's own speech engines.
 */
import { splitSentences } from "@/features/assistant/sentences";
import { levelAt, micLevel, wavEnvelope } from "./nara/voice-level";
import { createSpeechDetector, downsample, encodeWav, rms, type DetectorOptions } from "./voice-capture";

const TARGET_RATE = 16_000, CHUNK = 4096, PREROLL_SECONDS = 0.3;
const PLAYBACK_LIMIT_MS = 60_000;
/** Speaking speed from Dian's settings; the browser keeps the pitch when the rate changes. */
let speechRate = 1;
export const setSpeechRate = (rate: number) => { speechRate = rate; };

/** Same members as the Web Speech API recognizer the assistant already drives. */
export interface RecognitionLike {
  lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number;
  start(): void; abort(): void;
  onstart: (() => void) | null;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  /** The user stopped talking; the recording is on its way to the transcription model. */
  onaudioend?: (() => void) | null;
  /** Microphone loudness 0–1, about 12 times a second while recording (moves the character). */
  onlevel?: ((level: number) => void) | null;
}

/** Reads how loud Dian's voice is right now (0–1); null when nothing is playing. */
export type VoiceMeter = (() => number) | null;

export const canCaptureAudio = () => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia
  && typeof window !== "undefined" && typeof window.AudioContext !== "undefined";

const concat = (chunks: Float32Array[]) => {
  const out = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
};

/**
 * One listening turn: open the mic, wait for speech, stop after 1.2 s of quiet (15 s at most),
 * transcribe on the server. Errors use the Web Speech names the assistant already handles, plus
 * "server-unavailable" when the transcription route cannot be used. `options` tune the speech detector
 * (e.g. a shorter wait while Dian waits for the rest of a sentence).
 */
export function createServerRecognition(options: DetectorOptions = {}): RecognitionLike {
  let stopped = false, cleanup: (() => void) | null = null;
  const controller = new AbortController();
  const recognition: RecognitionLike = {
    lang: "id-ID", interimResults: false, continuous: false, maxAlternatives: 1,
    onstart: null, onresult: null, onend: null, onerror: null, onaudioend: null, onlevel: null,
    start() { void run(); },
    abort() { stopped = true; controller.abort(); cleanup?.(); },
  };
  const fail = (error: string) => { if (stopped) return; stopped = true; cleanup?.(); recognition.onerror?.({ error }); };

  async function transcribe(samples: Float32Array, rate: number) {
    const wav = encodeWav(downsample(samples, rate, TARGET_RATE), Math.min(rate, TARGET_RATE));
    let response: Response;
    try {
      response = await fetch("/api/assistant/transcribe", { method: "POST", headers: { "Content-Type": "audio/wav" }, body: wav,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]) });
    } catch { fail("server-unavailable"); return; }
    if (stopped) return;
    if (!response.ok) { fail(response.status === 413 ? "no-speech" : "server-unavailable"); return; }
    const text = ((await response.json().catch(() => ({}))) as { text?: unknown }).text;
    if (stopped) return;
    if (typeof text !== "string" || !text.trim()) { fail("no-speech"); return; }
    stopped = true;
    recognition.onresult?.({ results: [Object.assign([{ transcript: text.trim() }], { isFinal: true })] });
  }

  async function run() {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (error) {
      const name = (error as { name?: string })?.name;
      fail(name === "NotAllowedError" || name === "SecurityError" ? "not-allowed" : "audio-capture");
      return;
    }
    if (stopped) { stream.getTracks().forEach(t => t.stop()); return; }
    const context = new AudioContext();
    const source = context.createMediaStreamSource(stream);
    const processor = context.createScriptProcessor(CHUNK, 1, 1);
    cleanup = () => {
      cleanup = null;
      processor.onaudioprocess = null;
      try { source.disconnect(); processor.disconnect(); } catch { /* already disconnected */ }
      stream.getTracks().forEach(t => t.stop());
      void context.close().catch(() => undefined);
    };
    const detector = createSpeechDetector(options);
    const prerollChunks = Math.ceil(PREROLL_SECONDS * context.sampleRate / CHUNK);
    const preroll: Float32Array[] = [];
    let speech: Float32Array[] = [];
    processor.onaudioprocess = event => {
      if (stopped) return;
      const data = new Float32Array(event.inputBuffer.getChannelData(0));
      const loudness = rms(data);
      recognition.onlevel?.(micLevel(loudness));
      const state = detector.push(loudness, performance.now());
      if (state === "silent") { fail("no-speech"); return; }
      if (state === "waiting") {
        speech = []; // a click or cough: forget it
        preroll.push(data); if (preroll.length > prerollChunks) preroll.shift();
        return;
      }
      if (!speech.length) speech = [...preroll]; // keep the start of the first word
      speech.push(data);
      if (state === "done") {
        const rate = context.sampleRate;
        cleanup?.();
        recognition.onaudioend?.();
        void transcribe(concat(speech), rate);
      }
    };
    source.connect(processor);
    processor.connect(context.destination); // Chrome only runs the processor when it is connected
    try { await context.resume(); } catch { /* resumes on the next gesture */ }
    if (!stopped) recognition.onstart?.();
  }

  return recognition;
}

/**
 * Play WAV bytes; resolves when playback ends or is aborted, rejects only if it never starts. While it plays,
 * `onMeter` gets a reader of the current loudness, taken from the WAV samples at the playback position.
 */
function playBlob(blob: Blob, signal: AbortSignal, onStart?: () => void, onMeter?: (meter: VoiceMeter) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob), audio = new Audio(url);
    audio.playbackRate = speechRate;
    let started = false, done = false;
    const limit = window.setTimeout(() => finish(), PLAYBACK_LIMIT_MS);
    const cleanup = () => {
      done = true;
      window.clearTimeout(limit);
      audio.onended = null; audio.onerror = null;
      signal.removeEventListener("abort", onAbort);
      URL.revokeObjectURL(url);
      onMeter?.(null);
    };
    if (onMeter) void blob.arrayBuffer().then(bytes => {
      const envelope = wavEnvelope(bytes);
      if (!done) onMeter(envelope ? () => levelAt(envelope, audio.currentTime * 1000) : () => 0.5);
    }, () => undefined);
    const finish = () => { audio.pause(); cleanup(); resolve(); };
    const onAbort = () => finish();
    signal.addEventListener("abort", onAbort, { once: true });
    audio.onended = finish;
    audio.onerror = () => { if (started) finish(); else { cleanup(); reject(new Error("audio error")); } };
    audio.play().then(() => { started = true; if (!signal.aborted) onStart?.(); }, error => { cleanup(); reject(error); });
  });
}

export { splitSentences };

/** Audio already made for a sentence (Dian repeats herself a lot); failures are not kept. */
const SPEECH_CACHE_MAX = 30;
const speechCache = new Map<string, Promise<Blob | null>>();
/** Sentences whose audio has arrived, so a caller can tell whether playing one would be instant. */
const readySpeech = new Set<string>();
export const isSpeechReady = (text: string) => readySpeech.has(text);
function fetchSpeech(text: string, doFetch: typeof fetch): Promise<Blob | null> {
  const cached = speechCache.get(text);
  if (cached) return cached;
  // Not tied to one caller's cancel: the audio may still serve the next time this sentence is said.
  const pending = doFetch("/api/assistant/speech", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }), signal: AbortSignal.timeout(15_000) })
    .then(async r => r.ok && (r.headers.get("content-type") ?? "").startsWith("audio/") ? new Blob([await r.arrayBuffer()], { type: "audio/wav" }) : null)
    .catch(() => null);
  speechCache.set(text, pending);
  void pending.then(blob => {
    if (speechCache.get(text) !== pending) return;
    if (blob) readySpeech.add(text); else speechCache.delete(text);
  });
  while (speechCache.size > SPEECH_CACHE_MAX) { const oldest = speechCache.keys().next().value!; speechCache.delete(oldest); readySpeech.delete(oldest); }
  return pending;
}

/**
 * Audio for each sentence. The first is asked for alone: Aivene sometimes queues parallel TTS calls (three at once
 * took 2–13 s, one alone 2–5 s), which would delay the first sound. The rest are asked for once it has arrived,
 * so they are made while it plays. Nothing more is asked for when the first one failed.
 */
function requestSentences(sentences: string[], doFetch: typeof fetch): Promise<Blob | null>[] {
  if (!sentences.length) return [];
  const first = fetchSpeech(sentences[0]!, doFetch);
  const rest = first.then(blob => (blob ? sentences.slice(1).map(sentence => fetchSpeech(sentence, doFetch)) : []));
  return [first, ...sentences.slice(1).map((_, i) => rest.then(list => list[i] ?? null))];
}

/** Fetch audio for short fixed phrases one at a time, in the background, so later they play at once. */
export async function warmSpeech(texts: readonly string[], deps: { fetch?: typeof fetch } = {}): Promise<void> {
  for (const text of texts) await fetchSpeech(text, deps.fetch ?? fetch);
}

/** Start making the audio for text that will be spoken soon (e.g. the arrival message while the page loads). */
export function prefetchSpeech(text: string, deps: { fetch?: typeof fetch } = {}): void {
  void requestSentences(splitSentences(text), deps.fetch ?? fetch);
}

/**
 * Speak `text` with the server voice, sentence by sentence (see requestSentences). Returns what was NOT spoken
 * ("" when all of it was, or when cancelled), for the caller to say with the browser voice.
 */
export async function speakWithServer(text: string, signal: AbortSignal,
  deps: { fetch?: typeof fetch; play?: (blob: Blob, signal: AbortSignal) => Promise<void>; onStart?: () => void; onMeter?: (meter: VoiceMeter) => void } = {}): Promise<string> {
  const play = deps.play ?? ((blob: Blob, s: AbortSignal) => playBlob(blob, s, deps.onStart, deps.onMeter));
  const sentences = splitSentences(text);
  const audio = requestSentences(sentences, deps.fetch ?? fetch);
  const cancelled = new Promise<null>(resolve => {
    if (signal.aborted) resolve(null); else signal.addEventListener("abort", () => resolve(null), { once: true });
  });
  for (let i = 0; i < sentences.length; i++) {
    const blob = await Promise.race([audio[i]!, cancelled]);
    if (signal.aborted) return "";
    if (!blob) return sentences.slice(i).join(" ");
    try { await play(blob, signal); } catch { return signal.aborted ? "" : sentences.slice(i).join(" "); }
    if (signal.aborted) return "";
  }
  return "";
}

/** Whether the server offers speech and transcription; null when it could not be asked (timeout, offline, error). */
export async function fetchVoiceConfig(): Promise<boolean | null> {
  try {
    const response = await fetch("/api/assistant/voice", { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return null;
    return ((await response.json()) as { server?: unknown }).server === true;
  } catch { return null; }
}

/**
 * The server's answer is kept once known; a failed lookup is not, so the next voice session asks again
 * instead of staying on the browser engines for the page's whole life.
 */
export function voiceConfigCache(load: () => Promise<boolean | null> = fetchVoiceConfig) {
  let known: boolean | null = null, pending: Promise<boolean> | null = null;
  return {
    get(): Promise<boolean> {
      if (known !== null) return Promise.resolve(known);
      return pending ??= load().then(value => { pending = null; if (value !== null) known = value; return value ?? false; });
    },
  };
}

/** Ask the decision model through the server; null when it is unavailable. */
export async function askDecision(body: { kind: "confirm"; utterance: string; action: string } | { kind: "dictation"; utterance: string; field: string }): Promise<string | null> {
  try {
    const response = await fetch("/api/assistant/decide", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
    if (!response.ok) return null;
    const decision = ((await response.json()) as { decision?: unknown }).decision;
    return typeof decision === "string" ? decision : null;
  } catch { return null; }
}
