import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isSharedPhrase } from "@/lib/assistant/voice-cache";

const mocks = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getCurrentAnalystSession: mocks.auth }));
import { POST as speech } from "@/app/api/assistant/speech/route";
import { POST as transcribe } from "@/app/api/assistant/transcribe/route";
import { POST as decide } from "@/app/api/assistant/decide/route";
import { GET as voice } from "@/app/api/assistant/voice/route";

const fetchMock = vi.fn<typeof fetch>();
let user = 0;
const post = (path: string, body: BodyInit, headers: Record<string, string> = {}) =>
  new Request(`http://localhost${path}`, { method: "POST", body, headers: { origin: "http://localhost", ...headers } });
const json = (path: string, body: unknown, headers: Record<string, string> = {}) => post(path, JSON.stringify(body), { "content-type": "application/json", ...headers });
/** 44-byte RIFF/WAVE header followed by `extra` bytes of silence. */
const wav = (extra = 0) => {
  const bytes = new Uint8Array(44 + extra), view = new DataView(bytes.buffer);
  bytes.set([..."RIFF"].map(c => c.charCodeAt(0)), 0); view.setUint32(4, 36 + extra, true);
  bytes.set([..."WAVE"].map(c => c.charCodeAt(0)), 8); bytes.set([..."data"].map(c => c.charCodeAt(0)), 36); view.setUint32(40, extra, true);
  return bytes;
};

const voiceDir = mkdtempSync(path.join(tmpdir(), "assistant-voice-"));
const savedVoices = () => readdirSync(voiceDir).filter(f => f.endsWith(".wav"));
beforeEach(() => {
  mocks.auth.mockResolvedValue({ status: "authenticated", session: { userId: `voice-${++user}`, role: "analyst" } });
  fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("AI_AIVENE", "test-key"); vi.stubEnv("BASE_URL_AIVENE", "https://api.aivene.test/v1"); vi.stubEnv("ASSISTANT_VOICE_ENGINE", "");
  vi.stubEnv("ASSISTANT_VOICE_CACHE_DIR", voiceDir);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
afterAll(() => rmSync(voiceDir, { recursive: true, force: true }));

describe("POST /api/assistant/speech", () => {
  it("needs a signed-in analyst on the same origin", async () => {
    mocks.auth.mockResolvedValueOnce({ status: "unauthenticated" });
    expect((await speech(json("/api/assistant/speech", { text: "Halo" }))).status).toBe(401);
    expect((await speech(json("/api/assistant/speech", { text: "Halo" }, { origin: "https://evil.example" }))).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("rejects empty or long text", async () => {
    expect((await speech(json("/api/assistant/speech", { text: " " }))).status).toBe(422);
    expect((await speech(json("/api/assistant/speech", { text: "x".repeat(501) }))).status).toBe(422);
  });
  it("is off when the browser engine is chosen", async () => {
    vi.stubEnv("ASSISTANT_VOICE_ENGINE", "browser");
    expect((await speech(json("/api/assistant/speech", { text: "Halo" }))).status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("returns the WAV from the TTS model", async () => {
    fetchMock.mockResolvedValueOnce(new Response(wav(4), { headers: { "content-type": "audio/wav" } }));
    const response = await speech(json("/api/assistant/speech", { text: "Halo, saya Dian." }));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("audio/wav");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([...wav(4)]);
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]!.body))).toMatchObject({ model: "gemini-3.8-flash-tts", voice: "kore", input: "Halo, saya Dian." });
  });
  it("says a repeated short sentence from memory, asking the TTS model once", async () => {
    fetchMock.mockImplementation(async () => new Response(wav(2), { headers: { "content-type": "audio/wav" } }));
    const say = () => speech(json("/api/assistant/speech", { text: "Saya buka Log Audit." }));
    const replies = [...await Promise.all([say(), say()]), await say()];
    for (const r of replies) { expect(r.status).toBe(200); expect([...new Uint8Array(await r.arrayBuffer())]).toEqual([...wav(2)]); }
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("keeps that memory per analyst and never remembers a failure", async () => {
    fetchMock.mockResolvedValueOnce(new Response("boom", { status: 500 }))
      .mockImplementation(async () => new Response(wav(2), { headers: { "content-type": "audio/wav" } }));
    const say = () => speech(json("/api/assistant/speech", { text: "Coba lagi nanti." }));
    expect((await say()).status).toBe(502);
    expect((await say()).status).toBe(200);
    mocks.auth.mockResolvedValueOnce({ status: "authenticated", session: { userId: "someone-else", role: "analyst" } });
    expect((await say()).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it("knows the app's own fixed phrases, sentence by sentence as the browser sends them", () => {
    for (const said of ["Saya mendengarkan.", "Mau mulai dari mana?", "Halo, saya Dian.", "Selamat pagi, saya Dian.", "Selamat malam, saya Dian.", "Halaman Log Audit terbuka.", "Saya buka Telegram Bot.",
      "Katakan ya untuk menjalankan, atau batal.", "Ucapkan jalankan untuk memulai.", "Baik, dibatalkan.", "Baik, sampai jumpa.", "Panggil saya lagi kapan saja."])
      expect(isSharedPhrase(said), said).toBe(true);
    for (const said of ["Halo Rizki, saya Dian.", "Selamat pagi Rizki, saya Dian.", "Ada 3 kasus kritis yang menunggu.", "Saya isi URL dengan contoh.com.", "Halaman Rahasia terbuka.", "Coba lagi nanti."])
      expect(isSharedPhrase(said), said).toBe(false);
  });
  it("knows the spoken choices and Indonesian page names", async () => {
    const { MENU_REPLY, NOT_UNDERSTOOD } = await import("@/features/assistant/phrases");
    const { splitSentences } = await import("@/features/assistant/sentences");
    for (const part of [...splitSentences(MENU_REPLY), ...splitSentences(NOT_UNDERSTOOD)]) expect(isSharedPhrase(part), part).toBe(true);
    for (const said of ["Halaman pemeriksaan keamanan situs terbuka.", "Saya buka pemeriksaan keamanan situs.", "Sebutkan url situs.", "Maaf, sebutkan nomornya saja, satu sampai tiga."])
      expect(isSharedPhrase(said), said).toBe(true);
  });
  it("shares the audio of fixed phrases between analysts and keeps it on disk across restarts", async () => {
    fetchMock.mockImplementation(async () => new Response(wav(3), { headers: { "content-type": "audio/wav" } }));
    const say = (route: typeof speech) => route(json("/api/assistant/speech", { text: "Halaman Telegram Bot terbuka." }));
    const before = savedVoices().length;
    expect((await say(speech)).status).toBe(200); // analyst A: made once
    expect([...new Uint8Array(await (await say(speech)).arrayBuffer())]).toEqual([...wav(3)]); // analyst B: same audio
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(savedVoices()).toHaveLength(before + 1);
    vi.resetModules(); // a server restart: memory is empty, the disk is not
    const { POST: restarted } = await import("@/app/api/assistant/speech/route");
    const again = await say(restarted);
    expect(again.status).toBe(200);
    expect([...new Uint8Array(await again.arrayBuffer())]).toEqual([...wav(3)]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("keeps anything else off the disk", async () => {
    fetchMock.mockImplementation(async () => new Response(wav(2), { headers: { "content-type": "audio/wav" } }));
    const before = savedVoices().length;
    expect((await speech(json("/api/assistant/speech", { text: "Saya isi URL dengan rahasia.example." }))).status).toBe(200);
    expect(savedVoices()).toHaveLength(before);
  });
  it("hides upstream details when the TTS model fails", async () => {
    fetchMock.mockResolvedValueOnce(new Response("boom", { status: 500 }));
    const response = await speech(json("/api/assistant/speech", { text: "Halo" }));
    expect(response.status).toBe(502);
    expect(JSON.stringify(await response.json())).not.toMatch(/HTTP 500|boom|aivene/i);
  });
});

describe("POST /api/assistant/transcribe", () => {
  it("refuses bytes that are not a WAV file before calling the model", async () => {
    expect((await transcribe(post("/api/assistant/transcribe", new Uint8Array(60).fill(7), { "content-type": "audio/wav" }))).status).toBe(415);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("refuses recordings over 600 KiB", async () => {
    expect((await transcribe(post("/api/assistant/transcribe", wav(614_401 - 44), { "content-type": "audio/wav" }))).status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("returns the transcript from the STT model", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ text: " halo " }));
    const response = await transcribe(post("/api/assistant/transcribe", wav(320), { "content-type": "audio/wav" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ text: "halo" });
    expect((fetchMock.mock.calls[0]![1]!.body as FormData).get("model")).toBe("gemini-3.5-transcribe");
  });
  it("answers 502 when the STT model fails twice", async () => {
    fetchMock.mockRejectedValue(new Error("socket hang up"));
    expect((await transcribe(post("/api/assistant/transcribe", wav(320), { "content-type": "audio/wav" }))).status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("sends the recording again when the STT model is slow, and answers with the first transcript back", async () => {
    vi.stubEnv("ASSISTANT_STT_HEDGE_MS", "20");
    let stuck: AbortSignal | undefined;
    fetchMock.mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
      stuck = init!.signal!; stuck.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    })).mockResolvedValueOnce(Response.json({ text: "buka log audit" }));
    const response = await transcribe(post("/api/assistant/transcribe", wav(320), { "content-type": "audio/wav" }));
    expect(await response.json()).toEqual({ text: "buka log audit" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(stuck!.aborted).toBe(true);
  });
});

describe("POST /api/assistant/decide", () => {
  it("returns the confirmation decision from the decision model", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ answers: { intent: { type: "choice", choice: "approve", confidence: 0.9, probabilities: { approve: 0.9, reject: 0.05, other: 0.05 } } } }));
    const response = await decide(json("/api/assistant/decide", { kind: "confirm", utterance: "gas aja", action: "Analisis" }));
    expect(await response.json()).toEqual({ decision: "approve" });
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]!.body)).model).toBe("gemini-decision-1");
  });
  it("returns null without a key, and 422 for a bad body", async () => {
    expect((await decide(json("/api/assistant/decide", { kind: "other" }))).status).toBe(422);
    vi.stubEnv("AI_AIVENE", "");
    expect(await (await decide(json("/api/assistant/decide", { kind: "dictation", utterance: "buka insiden", field: "Catatan" }))).json()).toEqual({ decision: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("GET /api/assistant/voice", () => {
  it("tells the client whether server voice is on", async () => {
    const get = () => voice(new Request("http://localhost/api/assistant/voice"));
    expect(await (await get()).json()).toEqual({ server: true });
    vi.stubEnv("ASSISTANT_VOICE_ENGINE", "browser");
    expect(await (await get()).json()).toEqual({ server: false });
  });
});
