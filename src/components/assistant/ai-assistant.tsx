"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { choiceStep, type ChoiceOption } from "@/features/assistant/choices";
import { CONTINUE_WAIT_MS, continuation, correctHeard } from "@/features/assistant/heard";
import { ASSISTANT_PERSONA } from "@/features/assistant/persona";
import { NOT_UNDERSTOOD } from "@/features/assistant/phrases";
import { COMMAND_PREFIX, dictationCommand, formatDictation } from "@/features/assistant/spoken";
import { createAnnouncementQueue } from "./announcements";
import { classifyConfirmation, DICTATION_COMMAND_HINT } from "./confirmation";
import { adjacentField, dictateInto, editField, fieldInfo, fillField, findField, focusField, isEligibleField, pressControl, pressRun, snapshotPage, type FieldInfo } from "./page-awareness";
import { NaraCharacter } from "./nara/nara-character";
import { cueForReply, NARA_CUE_MS, poseFor, type NaraCue } from "./nara/pose";
import { askDecision, canCaptureAudio, createServerRecognition, prefetchSpeech, speakWithServer, voiceConfigCache } from "./server-voice";
import { retryUntil } from "./retry";

interface Result { id: string; title: string; href: string; description: string; spoken?: string }
interface Action { type: "open" | "fill"; href: string; title: string; fields: { label: string; value: string }[] }
interface Reply {
  reply?: string; results?: Result[]; action?: Action | null; pageFill?: { fields: { id: string; label: string; value: string }[] } | null;
  run?: { id: string; label: string } | null; press?: { id: string; label: string; confirm: boolean } | null; focus?: { id: string; label: string } | null;
  memory?: { saved: string[]; forgotten: number }; end?: boolean; error?: string;
  /** Server tool (GUARDIAN MCP): result, background job, or paid call awaiting "ya". */
  tool?: { name: string; status: "ok" | "job" | "confirm" | "denied" | "limited" | "error" | "approval"; spoken: string; jobId?: string; confirmationId?: string; href?: string } | null;
  /** Numbered service choices Nara is asking about; answered by number or name (choices.ts), sent back as "choose". */
  choices?: { options: ChoiceOption[] } | null;
  /** What the opened page says, and the field to dictate into there. */
  arrive?: { say: string; field?: string } | null;
}
/** Choices waiting for an answer: the options, the request that led to them (its values are reused), misses so far. */
interface Offer { options: ChoiceOption[]; message: string; misses: number }
interface Turn { role: "user" | "assistant"; text: string }
interface Pending { kind: "run" | "control" | "tool"; id: string; label: string }
interface ResultLink { href: string; label: string }
type Status = "off" | "starting" | "listening" | "thinking" | "speaking";

// Minimal Web Speech API typings (Chrome/Edge expose webkitSpeechRecognition).
interface RecognitionEvent { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }
interface Recognition { lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number;
  start(): void; abort(): void;
  onstart: (() => void) | null;
  onresult: ((e: RecognitionEvent) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null;
  onaudioend?: (() => void) | null;
  /** Server transcription: microphone loudness 0–1. */
  onlevel?: ((level: number) => void) | null;
  /** Browser recognizer: it gives no loudness, only when speech starts and stops. */
  onspeechstart?: (() => void) | null; onspeechend?: (() => void) | null }
type RecognitionCtor = new () => Recognition;
const quiet = () => 0;
/** Stand-in loudness when the browser engines give none: a gentle beat while someone is talking. */
const beat = (base: number) => () => base + 0.3 * Math.abs(Math.sin(performance.now() / 110));
const recognitionCtor = (): RecognitionCtor | null => typeof window === "undefined" ? null
  : ((window as unknown as { SpeechRecognition?: RecognitionCtor }).SpeechRecognition
    ?? (window as unknown as { webkitSpeechRecognition?: RecognitionCtor }).webkitSpeechRecognition ?? null);

const VOICE_KEY = "guardian-voice-on", HISTORY_KEY = "guardian-voice-history", ARRIVE_KEY = "guardian-voice-arrive", ARRIVE_FIELD_KEY = "guardian-voice-arrive-field";
const read = (key: string) => { try { return sessionStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string | null) => { try { if (value === null) sessionStorage.removeItem(key); else sessionStorage.setItem(key, value); } catch { /* storage unavailable */ } };
const STOP = /\b(matikan|nonaktifkan|tutup|hentikan)\s+(asisten|mikrofon|suara)\b|^(berhenti|selesai)$/i;
const REPEAT = /^(ulangi|apa tadi|coba ulangi)\b/i;
const PICK_FIELD = /^(?:pilih|fokus(?: ke)?|pindah ke|dikte(?: ke)?|ketik(?: di)?)\s+(?:kolom|isian)\s+(.+)$/i;
const SCROLL = /^(?:gulir|scroll|geser)\s+(?:ke\s+)?(bawah|atas)$/i;
const BACK = /^(kembali|halaman sebelumnya|mundur)$/i;
const RUN_ALONE = /^(jalankan|mulai|mulai analisis|kirim|proses)$/i;
const OPEN_RESULT = /^(?:buka|tampilkan|lihat)\s+(?:hasil(?:nya)?|detail(?:nya)?|grafnya|graph(?:nya)?)(?:\s+lengkap)?$/i;

/**
 * Voice-only assistant and voice input for the app.
 * - Commands go to the AI with a snapshot of the page (fill, run, press tabs/buttons, navigate, memory).
 * - Dictation: when a field is active (clicked, or "pilih kolom email", or chosen by the AI), what you
 *   say is typed straight into it; "hapus", "kolom berikutnya", "selesai", or "Nara, …" for commands.
 * - Analysis runs and non-UI buttons always need a spoken "ya"; HITL/delete/logout are never pressed.
 */
export function AiAssistant({ signedIn }: { signedIn: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const [status, setStatus] = useState<Status>("off");
  const [heard, setHeard] = useState("");
  const [said, setSaid] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [dictation, setDictationState] = useState<FieldInfo | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [supported, setSupported] = useState(true);
  const [showLogin, setShowLogin] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [facts, setFacts] = useState<{ text: string; savedAt: string }[] | null>(null);
  const [link, setLink] = useState<ResultLink | null>(null);
  const [jobs, setJobs] = useState<string[]>([]);
  const [choices, setChoicesState] = useState<ChoiceOption[] | null>(null);
  /** Nara's gesture after a command (pointing, typing, scanning…); clears itself. */
  const [cue, setCue] = useState<NaraCue | null>(null);
  const cueTimer = useRef<number | null>(null);
  const showCue = useCallback((next: NaraCue | null) => {
    if (cueTimer.current !== null) window.clearTimeout(cueTimer.current);
    cueTimer.current = next ? window.setTimeout(() => { cueTimer.current = null; setCue(null); }, next === "bye" || next === "greet" ? 5000 : NARA_CUE_MS) : null;
    setCue(next);
  }, []);
  useEffect(() => () => { if (cueTimer.current !== null) window.clearTimeout(cueTimer.current); }, []);
  /** Loudness that moves Nara: the microphone while listening, her own voice while speaking. */
  const levelSource = useRef<() => number>(quiet);
  const naraLevel = useCallback(() => levelSource.current(), []);
  const active = useRef(false);
  const session = useRef(0);
  const recognition = useRef<Recognition | null>(null);
  const listenRetry = useRef<number | null>(null);
  const networkFailures = useRef(0);
  const cancelSpeech = useRef<(() => void) | null>(null);
  const history = useRef<Turn[]>([]);
  const pendingRef = useRef<Pending | null>(null);
  const dictationRef = useRef<FieldInfo | null>(null);
  const lastReply = useRef("");
  const linkRef = useRef<ResultLink | null>(null);
  const handleRef = useRef<(utterance: string, final?: boolean) => Promise<void>>(async () => {});
  /** Pending numbered choices. */
  const choicesRef = useRef<Offer | null>(null);
  /** The start of a sentence that stopped in the middle, waiting for the rest. */
  const keptRef = useRef<{ text: string; pieces: number } | null>(null);
  /** "Proses selesai" and job results wait here; they are spoken only when the assistant is about to listen. */
  const announcements = useRef(createAnnouncementQueue());
  /** Server voice (Aivene TTS + transcription) is configured; `serverListen` drops to false for the session if transcription fails. */
  const serverVoice = useRef(false);
  const serverListen = useRef(false);
  const voiceConfig = useRef(voiceConfigCache());
  /**
   * Ask (or recall) whether the server voice is on. Never blocks a turn: until the answer is known the browser
   * engines are used, a failed lookup is retried at the next turn, and the server voice takes over once it says yes.
   */
  const loadVoiceConfig = useCallback(async () => {
    const on = await voiceConfig.current.get();
    if (on && !serverVoice.current) { serverVoice.current = true; serverListen.current = true; }
    if (on && canCaptureAudio()) setSupported(true);
    return on;
  }, []);

  useEffect(() => { setSupported(!!recognitionCtor()); }, []);
  useEffect(() => { if (signedIn) void loadVoiceConfig(); }, [signedIn, loadVoiceConfig]);
  /** Server transcription when available, else the browser's recognizer. */
  const canListen = () => (serverListen.current && canCaptureAudio()) || !!recognitionCtor();
  const makeRecognition = (options: { waitMs?: number } = {}): Recognition | null => {
    if (serverListen.current && canCaptureAudio()) return createServerRecognition(options);
    const Ctor = recognitionCtor();
    return Ctor ? new Ctor() : null;
  };
  const remember = (turn: Turn) => { history.current = [...history.current, turn].slice(-12); write(HISTORY_KEY, JSON.stringify(history.current)); };
  const setPendingAction = (next: Pending | null) => { pendingRef.current = next; setPending(next); };
  const setDictation = (field: FieldInfo | null) => { dictationRef.current = field; setDictationState(field); };
  const setChoices = (next: Offer | null) => { choicesRef.current = next; setChoicesState(next?.options ?? null); };
  /** Make a field the dictation target once the page has drawn it (a form can render seconds after a slow page opens). */
  const attachField = useCallback((label: string) => {
    retryUntil(() => {
      if (!active.current) return true;
      const found = findField(label);
      if (found) { dictationRef.current = found; setDictationState(found); }
      return !!found;
    });
  }, []);

  const cancelListening = useCallback(() => {
    if (listenRetry.current !== null) {
      window.clearTimeout(listenRetry.current);
      listenRetry.current = null;
    }
    const current = recognition.current;
    // Aborting can emit end/error events. They no longer own this turn.
    recognition.current = null;
    levelSource.current = quiet;
    current?.abort();
  }, []);

  const speak = useCallback((message: string) => new Promise<void>(resolve => {
    cancelListening();
    cancelSpeech.current?.();
    setSaid(message); lastReply.current = message;
    if (!serverVoice.current) { speakInBrowser(message, resolve); return; }
    // Server voice (TTS model). The text is already on screen while the audio is prepared.
    const controller = new AbortController();
    const cancel = () => { if (cancelSpeech.current === cancel) cancelSpeech.current = null; controller.abort(); };
    cancelSpeech.current = cancel;
    setStatus("thinking");
    void speakWithServer(message, controller.signal, {
      onStart: () => { if (cancelSpeech.current === cancel) setStatus("speaking"); },
      onMeter: meter => { if (cancelSpeech.current === cancel) levelSource.current = meter ?? quiet; },
    }).then(rest => {
      levelSource.current = quiet;
      if (cancelSpeech.current !== cancel) { resolve(); return; } // cancelled
      cancelSpeech.current = null;
      if (rest) speakInBrowser(rest, resolve); else resolve(); // what the server voice could not say
    });
  }), [cancelListening]);

  /** The browser's own voice (speechSynthesis): the fallback when the server voice is off or fails. */
  const speakInBrowser = (message: string, resolve: () => void) => {
    const synth = window.speechSynthesis;
    if (!synth || typeof SpeechSynthesisUtterance === "undefined") { resolve(); return; }

    let utterance: SpeechSynthesisUtterance;
    try {
      utterance = new SpeechSynthesisUtterance(message.slice(0, 500));
      utterance.lang = "id-ID";
      const voice = synth.getVoices().find(v => v.lang?.toLowerCase().startsWith("id"));
      if (voice) utterance.voice = voice;
    } catch { resolve(); return; }

    const finish = () => {
      if (cancelSpeech.current !== cancel) return;
      window.clearTimeout(timeout);
      cancelSpeech.current = null;
      levelSource.current = quiet;
      resolve();
    };
    const cancel = () => { finish(); synth.cancel(); };
    // If playback is blocked or never starts, get back to listening promptly.
    let timeout = window.setTimeout(cancel, 2000);
    cancelSpeech.current = cancel;
    utterance.onstart = () => {
      if (cancelSpeech.current !== cancel) return;
      window.clearTimeout(timeout);
      timeout = window.setTimeout(cancel, 20000);
      levelSource.current = beat(0.4); // speechSynthesis exposes no audio to measure
      setStatus("speaking");
    };
    utterance.onend = finish;
    utterance.onerror = finish;
    setStatus("starting");
    try { synth.speak(utterance); } catch { finish(); }
  };

  const stop = useCallback((message?: string) => {
    const stoppedSession = ++session.current;
    active.current = false; write(VOICE_KEY, null); setPendingAction(null); setDictation(null); setChoices(null); keptRef.current = null;
    announcements.current.clear();
    cancelListening();
    if (message) void speak(message).then(() => { if (session.current === stoppedSession) setStatus("off"); });
    else { cancelSpeech.current?.(); setStatus("off"); }
  }, [cancelListening, speak]);

  /** `waitMs`: how long to wait for speech (shorter while waiting for the rest of a sentence). */
  const listen = useCallback((options: { waitMs?: number } = {}) => {
    if (!serverVoice.current) void loadVoiceConfig();
    if (!canListen() || !active.current || recognition.current || cancelSpeech.current) return;
    if (listenRetry.current !== null) {
      window.clearTimeout(listenRetry.current);
      listenRetry.current = null;
    }
    // A finished run or job is announced here, between turns, never over a reply or the user's words.
    const queued = announcements.current.next(session.current);
    if (queued) {
      const turn = session.current;
      setNotice(null);
      showCue("happy");
      void speak(queued).then(() => { if (session.current === turn) listen(); });
      return;
    }
    const fail = (message: string) => { stop(); setNotice(message); showCue("sorry"); };
    /** Nothing more was said after a sentence that stopped in the middle: act on what was heard. */
    const finishKept = () => {
      const kept = keptRef.current;
      if (!kept) return false;
      keptRef.current = null;
      cancelListening();
      setNotice(null);
      setStatus("thinking");
      void handleRef.current(kept.text, true);
      return true;
    };
    const r = makeRecognition(options);
    if (!r) return;
    r.lang = "id-ID"; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
    let heardSpeech = false;
    // Nara moves with the user's voice: measured loudness (server transcription) or a beat while the browser hears speech.
    let mic = 0, speaking = false;
    r.onlevel = level => { mic = level; };
    r.onspeechstart = () => { speaking = true; };
    r.onspeechend = () => { speaking = false; };
    levelSource.current = () => (recognition.current === r ? Math.max(mic, speaking ? beat(0.25)() : 0) : 0);
    const retry = (message: string, delay = 300) => {
      cancelListening();
      setNotice(message);
      setStatus("starting");
      listenRetry.current = window.setTimeout(() => listen(), delay);
    };
    r.onstart = () => { if (recognition.current === r) setStatus("listening"); };
    // Server transcription: the user stopped talking and the recording is being transcribed.
    r.onaudioend = () => { mic = 0; if (recognition.current === r && serverListen.current) setStatus("thinking"); };
    r.onresult = event => {
      if (recognition.current !== r) return;
      const results = Array.from(event.results);
      const transcript = results.map(result => result[0]?.transcript.trim()).filter(Boolean).join(" ");
      if (transcript) { heardSpeech = true; setHeard(transcript); setNotice(null); }

      const utterance = results.filter(result => result.isFinal).map(result => result[0]?.transcript.trim()).filter(Boolean).join(" ");
      if (!utterance) return;
      networkFailures.current = 0;
      // A final transcript is ready now; do not wait for the browser to close the mic.
      cancelListening();
      setStatus("thinking");
      void handleRef.current(utterance);
    };
    r.onerror = e => {
      if (recognition.current !== r) return;
      if (e.error === "no-speech") { if (!finishKept()) retry("Belum ada ucapan terdeteksi. Silakan bicara lagi."); return; }
      if (e.error === "server-unavailable") {
        serverListen.current = false;
        if (recognitionCtor()) retry("Layanan transkripsi tidak tersedia; beralih ke pengenalan suara browser. Silakan ulangi.");
        else fail("Layanan transkripsi tidak tersedia. Coba lagi nanti.");
        return;
      }
      if (e.error === "network") {
        if (++networkFailures.current === 1) retry("Layanan pengenalan suara terputus. Mencoba menyambung kembali…", 1000);
        else fail("Layanan pengenalan suara tidak dapat dihubungi. Periksa koneksi internet lalu aktifkan mikrofon lagi.");
        return;
      }
      if (e.error === "not-allowed" || e.error === "service-not-allowed") { fail("Akses pengenalan suara ditolak. Periksa izin mikrofon di browser dan sistem, lalu coba lagi."); return; }
      if (e.error === "audio-capture") { fail("Mikrofon tidak ditemukan. Hubungkan mikrofon lalu coba lagi."); return; }
      if (e.error === "language-not-supported") { fail("Pengenalan suara bahasa Indonesia tidak tersedia di browser ini. Coba Google Chrome atau Microsoft Edge."); return; }
      fail("Pengenalan suara berhenti. Aktifkan mikrofon untuk mencoba lagi.");
    };
    r.onend = () => {
      if (recognition.current !== r) return;
      recognition.current = null;
      if (!heardSpeech && finishKept()) return;
      retry(heardSpeech ? "Ucapan belum dikenali sepenuhnya. Silakan ulangi." : "Belum ada ucapan terdeteksi. Silakan bicara lagi.");
    };
    recognition.current = r;
    setStatus("starting");
    try { r.start(); }
    catch { fail("Mikrofon tidak dapat dimulai. Tekan tombol mikrofon untuk mencoba lagi."); }
  }, [cancelListening, stop, speak, loadVoiceConfig, showCue]);

  /** Open a page; the new page says `announce`, and makes the field labelled `field` (if any) the dictation target. */
  const navigate = useCallback((href: string, announce: string, field?: string) => {
    if (href.startsWith("/#") && window.location.pathname === "/") { document.getElementById(href.slice(2))?.scrollIntoView({ behavior: "smooth" }); return false; }
    write(ARRIVE_KEY, announce); write(ARRIVE_FIELD_KEY, field ?? null); router.push(href); return true;
  }, [router]);

  // Clicking/tabbing into a field during a voice session makes it the dictation target.
  useEffect(() => {
    const onFocus = (event: FocusEvent) => {
      if (!active.current || !isEligibleField(event.target as Element)) return;
      const info = fieldInfo(event.target as HTMLInputElement);
      if (dictationRef.current?.id !== info.id) setDictation(info);
    };
    document.addEventListener("focusin", onFocus);
    return () => document.removeEventListener("focusin", onFocus);
  }, []);
  useEffect(() => { setDictation(null); setChoices(null); keptRef.current = null; }, [pathname]);
  useEffect(() => { linkRef.current = link; }, [link]);

  /** Ask the server (Responses API agent) with the page snapshot and short-term history. */
  const ask = useCallback(async (payload: { event?: "start" | "confirm"; message?: string; confirmationId?: string }): Promise<Reply> => {
    const greeting = payload.event === "start";
    try {
      const response = await fetch("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(greeting ? 4000 : 35000),
        body: JSON.stringify({ ...payload, history: payload.event ? history.current.slice(-10) : history.current.slice(-11, -1), context: snapshotPage(dictationRef.current?.id ?? null) }) });
      const body = await response.json() as Reply;
      if (response.ok) return body;
      return greeting ? {} : { reply: body.error ?? "Asisten belum dapat memproses perintah." };
    } catch { return greeting ? {} : { reply: "Asisten tidak dapat dihubungi. Coba lagi." }; }
  }, []);

  const loadMemory = useCallback(async () => {
    try { const r = await fetch("/api/assistant/memory", { cache: "no-store" }); const body = await r.json() as { facts?: { text: string; savedAt: string }[] }; setFacts(body.facts ?? []); }
    catch { setFacts([]); }
  }, []);
  const clearMemory = useCallback(async () => {
    try { await fetch("/api/assistant/memory", { method: "DELETE" }); } catch { /* ignore */ }
    setFacts([]); setNotice("Memori jangka panjang dihapus.");
  }, []);

  const say = useCallback(async (message: string) => {
    const turn = session.current;
    await speak(message);
    if (session.current === turn) listen();
  }, [speak, listen]);

  /** Background jobs (e.g. identity OSINT): poll until done, then announce the result. */
  const watchJob = useCallback((jobId: string) => {
    setJobs(list => [...list, jobId]);
    const started = Date.now();
    const poll = async () => {
      let body: { status?: string; spoken?: string; href?: string } = {};
      try { const r = await fetch(`/api/assistant/jobs/${encodeURIComponent(jobId)}`, { cache: "no-store" }); body = await r.json() as typeof body; if (!r.ok) body = { status: "failed", spoken: (body as { error?: string }).error }; }
      catch { body = {}; }
      if (body.status === "running" || !body.status) { if (Date.now() - started < 6 * 60_000) { setTimeout(() => void poll(), 4000); return; } body = { status: "failed", spoken: "Proses belum selesai setelah enam menit. Periksa lagi nanti." }; }
      setJobs(list => list.filter(j => j !== jobId));
      if (body.href) setLink({ href: body.href, label: "Buka hasil lengkap" });
      const message = body.spoken ?? "Proses selesai.";
      remember({ role: "assistant", text: message });
      if (!active.current) { setNotice(message); return; }
      // Not tied to a page: still announced after the user moved on, at the next pause.
      announcements.current.add({ message: `${message}${body.href ? " Ucapkan buka hasil untuk melihat detailnya." : ""}` });
    };
    setTimeout(() => void poll(), 4000);
  }, []);

  /** Apply a server-tool outcome; returns extra text to append to the reply. */
  const applyTool = useCallback((tool: NonNullable<Reply["tool"]>): string => {
    if (tool.href && tool.status !== "job") setLink({ href: tool.href, label: tool.status === "approval" ? "Buka halaman Persetujuan" : "Buka di halaman modul" });
    if (tool.status === "job" && tool.jobId) watchJob(tool.jobId);
    if (tool.status === "confirm" && tool.confirmationId) { setPendingAction({ kind: "tool", id: tool.confirmationId, label: tool.name.replace(/_/g, " ") }); return " Katakan ya untuk melanjutkan, atau batal."; }
    return "";
  }, [watchJob]);

  /**
   * The user picked choice `index` (said its number or name, or clicked it). The server opens it from the catalog, filled
   * with values from the first request; the new page says what to do next and readies its one field for dictation.
   */
  const choose = useCallback(async (index: number) => {
    const offer = choicesRef.current, option = offer?.options[index];
    if (!offer || !option) return;
    const turn = session.current;
    setChoices(null);
    cancelListening(); cancelSpeech.current?.();
    setStatus("thinking");
    let body: Reply;
    try {
      const response = await fetch("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(15_000),
        body: JSON.stringify({ event: "choose", choice: option.id, message: offer.message }) });
      body = await response.json() as Reply;
      if (!response.ok) body = { reply: body.error ?? "Pilihan itu belum dapat dibuka." };
    } catch { body = { reply: "Asisten tidak dapat dihubungi. Coba lagi." }; }
    if (session.current !== turn) return;
    showCue(cueForReply(body));
    const reply = body.reply ?? "Baik.";
    remember({ role: "assistant", text: reply });
    if (!body.action) { await say(reply); return; }
    const arrive = body.arrive ?? { say: `Halaman ${body.action.title} terbuka.` };
    const target = new URL(body.action.href, window.location.origin);
    if (target.pathname !== window.location.pathname) {
      if (serverVoice.current) prefetchSpeech(arrive.say);
      setSaid(reply); lastReply.current = reply;
      if (navigate(body.action.href, arrive.say, arrive.field)) return;
    }
    // Already on that page (no navigation, so no arrival): fill through the URL if needed, then say what to do next here.
    if (target.search && target.search !== window.location.search) router.push(body.action.href);
    if (arrive.field) attachField(arrive.field);
    await say(arrive.say);
  }, [cancelListening, showCue, say, navigate, router, attachField]);

  /** Dictation mode: the utterance is typed into the active field (or is an editing command). Returns false to hand it to the AI. */
  const dictate = useCallback(async (utterance: string, field: FieldInfo): Promise<boolean> => {
    if (COMMAND_PREFIX.test(utterance) || RUN_ALONE.test(utterance.trim())) return false;
    const command = dictationCommand(utterance);
    if (!command && DICTATION_COMMAND_HINT.test(utterance)) {
      // "buka halaman insiden" while a field is active: a command or text? The decision model says; unsure → type it.
      const turn = session.current;
      setStatus("thinking");
      const kind = await askDecision({ kind: "dictation", utterance, field: field.label });
      if (session.current !== turn) return true;
      if (kind === "command") return false;
    }
    remember({ role: "user", text: command ? `(perintah dikte: ${command})` : `(mendikte ke kolom ${field.label})` });
    if (command === "done") { setDictation(null); (document.activeElement as HTMLElement | null)?.blur?.(); await say("Dikte selesai."); return true; }
    if (command === "next" || command === "previous") {
      const next = adjacentField(field.id, command === "next" ? 1 : -1);
      if (next) { setDictation(next); await say(`Kolom ${next.label}.`); } else await say("Tidak ada kolom lain.");
      return true;
    }
    if (command) { const ok = editField(field.id, command); await say(ok ? (command === "clear" ? "Kolom dikosongkan." : command === "newline" ? "Baris baru." : "Kata terakhir dihapus.") : "Perintah tidak berlaku untuk kolom ini."); return true; }
    const value = formatDictation(field.type, field.label, utterance);
    if (!value || !dictateInto(field.id, value)) { setDictation(null); return false; }
    // Short identifiers are read back so the user can verify them without looking.
    if (field.type !== "textarea" && value.length <= 60) await say(value.replace(/\./g, " titik ").replace(/@/g, " et ")); else listen();
    return true;
  }, [say, listen]);

  /** One utterance → local commands / confirmation / dictation, or the AI with the current page snapshot. */
  const handle = useCallback(async (heardText: string, final = false) => {
    const turn = session.current;
    // A sentence that stopped in the middle ("periksa domain …") waits up to 5 s for the rest, unless Nara asked a question.
    const step = final ? { kind: "handle" as const, text: heardText }
      : continuation(keptRef.current, heardText, !!pendingRef.current || !!choicesRef.current);
    if (step.kind === "keep") {
      keptRef.current = { text: step.text, pieces: step.pieces };
      setHeard(step.text); setNotice("Silakan lanjutkan…"); setStatus("starting");
      listen({ waitMs: CONTINUE_WAIT_MS });
      return;
    }
    keptRef.current = null;
    setNotice(current => (current === "Silakan lanjutkan…" ? null : current));
    // `raw` (exactly what was heard) is what dictation types; commands and answers read `said`, with mishearings fixed.
    const raw = step.text, said = correctHeard(raw);
    setHeard(said);
    const field = dictationRef.current;
    if (field && dictationCommand(raw) === "done") { await dictate(raw, field); return; }
    if (STOP.test(said)) { stop("Asisten suara dimatikan."); return; }
    if (REPEAT.test(said) && lastReply.current) { await say(lastReply.current); return; }

    // Spoken confirmation for runs and non-UI buttons: clear phrases locally, anything else by the decision model.
    const waiting = pendingRef.current;
    let verdict = waiting ? classifyConfirmation(said) : null;
    if (waiting && verdict === "ask-d1") {
      setStatus("thinking");
      const decision = await askDecision({ kind: "confirm", utterance: said, action: waiting.label });
      if (session.current !== turn) return;
      if (decision === "approve") verdict = "yes";
      else if (decision === "reject") verdict = "no";
      else if (decision === "unsure") { remember({ role: "user", text: said }); await say(`Maaf, saya belum yakin. ${waiting.label}: lanjutkan? Katakan ya atau batal.`); return; }
    }
    if (waiting && verdict === "yes") {
      setPendingAction(null); remember({ role: "user", text: said });
      if (waiting.kind === "control") { const kind = pressControl(waiting.id); showCue(kind ? "point" : "sorry"); await say(kind ? `${waiting.label} ditekan.` : "Tombol itu tidak lagi tersedia."); return; }
      if (waiting.kind === "tool") {
        setStatus("thinking");
        const confirmed = await ask({ event: "confirm", confirmationId: waiting.id });
        if (session.current !== turn) return;
        showCue(cueForReply(confirmed));
        const reply = (confirmed.reply ?? "Baik.") + (confirmed.tool ? applyTool(confirmed.tool) : "");
        remember({ role: "assistant", text: reply }); await say(reply); return;
      }
      const pressed = pressRun(waiting.id);
      if (!pressed.started) { showCue("sorry"); await say("Tombol belum dapat ditekan. Periksa apakah semua kolom wajib sudah terisi."); return; }
      setDictation(null);
      showCue("scan");
      await say(`Menjalankan ${waiting.label}. Saya kabari saat selesai.`);
      // Tied to this page's session: dropped if the user has left the page by the time it is due.
      void pressed.done.then(outcome => {
        announcements.current.add({ session: turn, message: outcome === "finished" ? "Proses selesai. Ucapkan bacakan hasil untuk ringkasannya." : "Proses masih berjalan lebih dari lima menit. Periksa halaman untuk status terbaru." });
      });
      return;
    }
    if (waiting && verdict === "no") { setPendingAction(null); showCue(null); remember({ role: "user", text: said }); await say("Baik, dibatalkan."); return; }
    if (waiting) setPendingAction(null);

    // Numbered choices: a number, an ordinal or a name picks; "batal" cancels; one more ask, then the words are a new command.
    const offer = choicesRef.current;
    if (offer) {
      const next = choiceStep(said, offer.options, offer.misses);
      remember({ role: "user", text: said });
      if (next.kind === "pick") { await choose(next.index); return; }
      if (next.kind === "cancel") { setChoices(null); showCue(null); await say("Baik, dibatalkan."); return; }
      if (next.kind === "again") { setChoices({ ...offer, misses: 1 }); await say(next.reply); return; }
      setChoices(null);
    }

    // Local, instant commands.
    const pick = PICK_FIELD.exec(said.trim());
    if (pick) { const found = findField(pick[1]!); if (found) { setDictation(found); remember({ role: "user", text: said }); await say(`Kolom ${found.label}. Silakan bicara.`); return; } }
    const scroll = SCROLL.exec(said.trim());
    if (scroll) { window.scrollBy({ top: (scroll[1]!.toLowerCase() === "bawah" ? 1 : -1) * window.innerHeight * 0.8, behavior: "smooth" }); listen(); return; }
    if (BACK.test(said.trim())) { write(ARRIVE_KEY, "Kembali ke halaman sebelumnya."); router.back(); return; }
    if (OPEN_RESULT.test(said.trim()) && linkRef.current) { const target = linkRef.current; setLink(null); remember({ role: "user", text: said }); if (navigate(target.href, "Hasil lengkap terbuka.")) return; listen(); return; }

    // Dictation into the active field: exactly what was heard, never corrected.
    if (field && await dictate(raw, field)) return;
    const utterance = said.replace(COMMAND_PREFIX, "").trim() || said;

    remember({ role: "user", text: utterance });
    setStatus("thinking");
    const body = await ask({ message: utterance });
    if (session.current !== turn) return;
    showCue(cueForReply(body));
    if (body.memory?.saved.length) setNotice(`Diingat: ${body.memory.saved.join("; ")}`);
    else if (body.memory?.forgotten) setNotice(`${body.memory.forgotten} memori dihapus.`);
    if (memoryOpen && body.memory) void loadMemory();
    if (body.end) { remember({ role: "assistant", text: body.reply ?? "" }); stop(body.reply || "Sampai jumpa."); return; }
    setResults(body.results ?? []);
    if (body.choices?.options.length) setChoices({ options: body.choices.options, message: utterance, misses: 0 });
    const toolNote = body.tool ? applyTool(body.tool) : "";
    const filled = (body.pageFill?.fields ?? []).filter(f => fillField(f.id, f.value));
    let reply = (body.reply ?? NOT_UNDERSTOOD) + toolNote;
    if (body.pageFill?.fields.length && filled.length < body.pageFill.fields.length) reply += " Sebagian kolom tidak dapat diisi.";
    if (body.focus) { const info = focusField(body.focus.id); setDictation(info); if (info && !/dikte|bicara|sebutkan|ucapkan/i.test(reply)) reply += ` Silakan dikte isi ${info.label}.`; }
    if (body.run) { setPendingAction({ kind: "run", ...body.run }); reply += " Katakan ya untuk menjalankan, atau batal."; }
    else if (body.press?.confirm) { setPendingAction({ kind: "control", id: body.press.id, label: body.press.label }); reply += ` Katakan ya untuk menekan ${body.press.label}, atau batal.`; }
    else if (body.press && !pressControl(body.press.id)) reply = "Tombol itu tidak dapat ditekan sekarang.";
    remember({ role: "assistant", text: reply });
    // Act first: a page change does not wait for the reply to be spoken. The reply stays on screen and the new
    // page announces itself (its audio is requested now, while the page loads).
    const go = body.action
      ? { href: body.action.href, announce: body.arrive?.say ?? (body.action.type === "fill" ? `Halaman ${body.action.title} terbuka dan kolom sudah terisi. Ucapkan jalankan untuk memulai.` : `Halaman ${body.action.title} terbuka.`) }
      : body.results?.length === 1 && !body.run && !filled.length && !body.press && !body.focus ? { href: body.results[0]!.href, announce: `Halaman ${body.results[0]!.spoken ?? body.results[0]!.title} terbuka.` } : null;
    if (go) {
      if (serverVoice.current) prefetchSpeech(go.announce);
      setSaid(reply); lastReply.current = reply;
      if (navigate(go.href, go.announce)) return;
    }
    await speak(reply);
    if (session.current !== turn) return;
    listen();
  }, [speak, say, listen, stop, navigate, ask, dictate, memoryOpen, loadMemory, router, applyTool, showCue, choose]);
  useEffect(() => { handleRef.current = handle; }, [handle]);

  const start = useCallback(async (greeting?: string, resumed = false, arriveField?: string) => {
    if (!signedIn) { setShowLogin(true); return; }
    if (!window.isSecureContext) { setNotice("Mikrofon memerlukan HTTPS atau localhost. Buka aplikasi melalui salah satu alamat tersebut."); return; }
    serverListen.current = serverVoice.current; // a new session tries server transcription again
    void loadVoiceConfig();
    if (!canListen()) { setSupported(false); return; }
    const turn = ++session.current;
    cancelListening();
    cancelSpeech.current?.();
    networkFailures.current = 0;
    active.current = true; write(VOICE_KEY, "1");
    setNotice(null);
    setHeard("");
    setSaid("");
    setStatus("starting");
    try { history.current = (JSON.parse(read(HISTORY_KEY) ?? "[]") as Turn[]).slice(-12); } catch { history.current = []; }
    const where = snapshotPage().title || document.title;
    let hello = greeting || (resumed ? `Anda sekarang di halaman ${where}.` : "");
    if (!resumed) showCue("greet");
    if (!hello) {
      // Greeting from the server: instant, by name when long-term memory has one, and its audio is reused.
      hello = (await ask({ event: "start" })).reply || ASSISTANT_PERSONA.fallbackGreeting;
      if (session.current !== turn) return;
      remember({ role: "assistant", text: hello });
    }
    // A field that already has the cursor becomes the dictation target; so does the one a chosen service asked for.
    if (isEligibleField(document.activeElement)) setDictation(fieldInfo(document.activeElement));
    if (arriveField) attachField(arriveField);
    await say(hello);
  }, [signedIn, cancelListening, say, ask, loadVoiceConfig, showCue, attachField]);

  // Continue the voice session after a navigation started by the assistant.
  useEffect(() => {
    if (!signedIn || read(VOICE_KEY) !== "1" || !canListen()) return;
    const arrive = read(ARRIVE_KEY), field = read(ARRIVE_FIELD_KEY); write(ARRIVE_KEY, null); write(ARRIVE_FIELD_KEY, null);
    const timer = setTimeout(() => {
      if (read(VOICE_KEY) === "1") void start(arrive ?? undefined, true, field ?? undefined);
    }, 400);
    return () => clearTimeout(timer);
  }, [signedIn, pathname, start]);
  useEffect(() => () => {
    active.current = false;
    session.current++;
    cancelListening();
    cancelSpeech.current?.();
  }, [cancelListening]);

  const on = status !== "off";
  const label = { off: "Ketuk untuk bicara", starting: "Menyiapkan asisten…", listening: dictation ? "Mendikte…" : "Mendengarkan…", thinking: "Memproses…", speaking: "Berbicara…" }[status];
  return <div data-assistant-panel className="fixed right-4 bottom-4 z-[60] flex flex-col items-end gap-3">
    {on || showLogin || notice || !supported ? <section aria-live="polite" aria-label="Asisten suara" className="w-[min(360px,calc(100vw-2rem))] rounded-2xl border border-slate-700 bg-[#0b1220]/95 p-4 text-sm text-slate-100 shadow-2xl backdrop-blur">
      <div className="flex items-center justify-between gap-2"><p className="font-bold">{ASSISTANT_PERSONA.name} <span className="font-normal text-slate-400">· Asisten Suara</span></p>
        <span className={`text-xs ${status === "listening" ? "text-rose-300" : status === "thinking" ? "text-amber-200" : "text-teal-200"}`}>{label}</span></div>
      {showLogin && !signedIn ? <div className="mt-3 space-y-2"><p className="text-amber-200">Login diperlukan untuk memakai asisten suara.</p>
        <Link href="/login" className="inline-flex min-h-10 items-center rounded-xl bg-teal-400 px-4 font-bold text-slate-950 hover:bg-teal-300">Masuk</Link></div> : null}
      {!supported ? <p className="mt-3 text-amber-200">Browser ini tidak mendukung pengenalan suara. Gunakan Google Chrome atau Microsoft Edge.</p> : null}
      {notice ? <p className="mt-3 text-amber-200">{notice}</p> : null}
      {on && dictation ? <div className="mt-3 rounded-lg border border-teal-400/40 bg-teal-400/10 px-3 py-2 text-xs text-teal-100">
        <div className="flex items-center justify-between gap-2"><span>✎ Dikte ke: <strong>{dictation.label}</strong></span>
          <button type="button" onClick={() => setDictation(null)} className="font-semibold text-teal-200 underline hover:text-white">Selesai</button></div>
        <p className="mt-1 text-[11px] text-teal-200/80">Ucapan diketik ke kolom ini. &quot;hapus&quot;, &quot;kosongkan&quot;, &quot;kolom berikutnya&quot;, &quot;selesai&quot;, atau awali dengan &quot;Nara,&quot; untuk perintah.</p>
      </div> : null}
      {heard ? <p className="mt-3 text-xs text-slate-400">Anda: <span className="text-slate-200">{heard}</span></p> : null}
      {said ? <p className="mt-2 text-teal-100">{said}</p> : null}
      {pending ? <p className="mt-3 rounded-lg border border-amber-300/40 bg-amber-300/10 px-3 py-2 text-xs text-amber-100">Menunggu konfirmasi suara: <strong>{pending.label}</strong>. Ucapkan &quot;ya&quot; atau &quot;batal&quot;.</p> : null}
      {jobs.length ? <p className="mt-3 animate-pulse text-xs text-amber-200">⏳ {jobs.length} proses berjalan di latar. Saya kabari saat selesai.</p> : null}
      {link ? <Link href={link.href} onClick={() => setLink(null)} className="mt-3 inline-flex min-h-10 items-center rounded-xl border border-teal-400/50 px-3 text-xs font-semibold text-teal-200 hover:bg-teal-400/10">{link.label} →</Link> : null}
      {choices?.length ? <ol aria-label="Pilihan layanan" className="mt-3 space-y-1">{choices.map((option, i) => <li key={option.id}>
        <button type="button" onClick={() => void choose(i)} className="w-full rounded-lg border border-teal-400/40 px-3 py-1.5 text-left text-xs text-teal-100 hover:bg-teal-400/10">
          <span className="font-bold text-teal-300">{i + 1}.</span> {option.spoken[0]!.toUpperCase() + option.spoken.slice(1)}</button></li>)}
        <li className="pt-1 text-[11px] text-slate-400">Ucapkan nomornya, misalnya &quot;dua&quot;, atau &quot;batal&quot;.</li></ol> : null}
      {results.length > 1 ? <ul className="mt-3 space-y-1 text-xs text-sky-300">{results.map(r => <li key={r.id}>• {r.title}</li>)}</ul> : null}
      {signedIn && on ? <div className="mt-3 border-t border-slate-800 pt-2">
        <button type="button" onClick={() => { const next = !memoryOpen; setMemoryOpen(next); if (next) void loadMemory(); }} aria-expanded={memoryOpen} className="text-xs font-semibold text-sky-300 hover:text-sky-200">
          {memoryOpen ? "Sembunyikan memori" : "Lihat memori"}</button>
        {memoryOpen ? <div className="mt-2 space-y-1 text-xs text-slate-300">
          {facts === null ? <p className="text-slate-500">Memuat…</p> : facts.length ? <ul className="space-y-1">{facts.map(f => <li key={f.savedAt + f.text}>• {f.text}</li>)}</ul> : <p className="text-slate-500">Belum ada yang diingat. Ucapkan misalnya &quot;ingat, panggil saya Rizki&quot;.</p>}
          {facts?.length ? <button type="button" onClick={() => void clearMemory()} className="mt-1 text-rose-300 hover:text-rose-200">Hapus semua memori</button> : null}
        </div> : null}
      </div> : null}
      {on ? <p className="mt-3 text-[11px] leading-snug text-slate-500">Contoh: &quot;menu&quot; untuk daftar layanan, &quot;pilih kolom username&quot; lalu ucapkan isinya, &quot;periksa domain contoh titik com lalu jalankan&quot;, &quot;buka tab riwayat&quot;, &quot;gulir ke bawah&quot;, &quot;bacakan hasil&quot;, &quot;sampai jumpa&quot;. Ucapan, rekaman suara, dan isi halaman dikirim ke layanan AI Aivene.</p> : null}
    </section> : null}
    {/* Nara herself is the switch: tap her to start or stop the voice session. The picture is decorative (the panel says
        what she is doing), so the button's label speaks for her. */}
    <button type="button" onClick={() => on ? stop() : void start()} aria-pressed={on} aria-label={on ? "Matikan asisten suara" : "Aktifkan asisten suara"}
      title={on ? "Ketuk Nara untuk berhenti" : "Ketuk Nara untuk bicara"}
      className="cursor-pointer select-none rounded-2xl transition-transform hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300">
      <NaraCharacter pose={poseFor({ status, dictating: !!dictation, pending: !!pending, cue })} talking={status === "speaking"}
        level={status === "listening" || status === "speaking" ? naraLevel : undefined} className="h-28 w-auto drop-shadow-[0_6px_14px_rgba(45,212,191,0.18)] sm:h-36" />
    </button>
  </div>;
}
