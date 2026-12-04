import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

beforeEach(() => {
  mocks.auth.mockResolvedValue({ status: "authenticated", session: { userId: `voice-${++user}`, role: "analyst" } });
  fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("AI_AIVENE", "test-key"); vi.stubEnv("BASE_URL_AIVENE", "https://api.aivene.test/v1"); vi.stubEnv("ASSISTANT_VOICE_ENGINE", "");
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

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
    const response = await speech(json("/api/assistant/speech", { text: "Halo, saya Nara." }));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("audio/wav");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([...wav(4)]);
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]!.body))).toMatchObject({ model: "gemini-3.8-flash-lite-tts", voice: "kore", input: "Halo, saya Nara." });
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
  it("answers 502 when the STT model fails", async () => {
    fetchMock.mockRejectedValueOnce(new Error("socket hang up"));
    expect((await transcribe(post("/api/assistant/transcribe", wav(320), { "content-type": "audio/wav" }))).status).toBe(502);
  });
});

describe("POST /api/assistant/decide", () => {
  it("returns the confirmation decision from the decision model", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ answers: { intent: { type: "choice", choice: "approve", confidence: 0.9, probabilities: { approve: 0.9, reject: 0.05, other: 0.05 } } } }));
    const response = await decide(json("/api/assistant/decide", { kind: "confirm", utterance: "gas aja", action: "Analisis" }));
    expect(await response.json()).toEqual({ decision: "approve" });
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]!.body)).model).toBe("d1.3-ultra");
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
