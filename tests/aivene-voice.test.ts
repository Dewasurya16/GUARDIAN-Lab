import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AIVENE_MODEL, assistantModels, assistantVoiceEnabled, createAiveneDecision, createAiveneResponse, createAiveneSpeech, createAiveneTranscription } from "@/lib/ai/aivene";

const fetchMock = vi.fn<typeof fetch>();
const sent = (i = 0) => fetchMock.mock.calls[i]!;
const jsonBody = (i = 0) => JSON.parse(String(sent(i)[1]!.body)) as Record<string, unknown>;

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("AI_AIVENE", "test-key");
  vi.stubEnv("BASE_URL_AIVENE", "https://api.aivene.test/v1");
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("assistant model per role", () => {
  it("defaults to the requested models and the kore voice", () => {
    // Listening moved from nemotron-3.5-transcribe to gemini-3.5-transcribe (5/5 Indonesian commands vs 0/5, 2026-12-05).
    expect(assistantModels({})).toEqual({
      agent: "gpt-6-luna",
      stt: "gemini-3.5-transcribe",
      tts: "gemini-3.8-flash-tts",
      voice: "kore",
      decision: "gemini-decision-1",
    });
  });
  it("takes overrides from env, trimmed, and only a valid voice name", () => {
    expect(assistantModels({ ASSISTANT_AGENT_MODEL: " m " }).agent).toBe("m");
    expect(assistantModels({ ASSISTANT_TTS_VOICE: "Kore!" }).voice).toBe("kore");
    expect(assistantModels({ ASSISTANT_TTS_VOICE: "Zephyr" }).voice).toBe("zephyr");
  });
  it("turns server voice off without a key or when the browser engine is chosen", () => {
    expect(assistantVoiceEnabled({ AI_AIVENE: "k" })).toBe(true);
    expect(assistantVoiceEnabled({ AI_AIVENE: "k", ASSISTANT_VOICE_ENGINE: "browser" })).toBe(false);
    expect(assistantVoiceEnabled({})).toBe(false);
  });
});

describe("Aivene calls", () => {
  it("sends the chosen model to /responses and keeps the old default otherwise", async () => {
    fetchMock.mockImplementation(async () => Response.json({ id: "r", status: "completed", output: [] }));
    await createAiveneResponse({ instructions: "i", input: [{ role: "user", content: "x" }] }, { model: "qwen3.7-flash" });
    await createAiveneResponse({ instructions: "i", input: [{ role: "user", content: "x" }] });
    expect(jsonBody(0).model).toBe("qwen3.7-flash");
    expect(jsonBody(1).model).toBe(AIVENE_MODEL);
  });
  it("sends a reasoning effort only when asked", async () => {
    fetchMock.mockImplementation(async () => Response.json({ id: "r", status: "completed", output: [] }));
    await createAiveneResponse({ instructions: "i", input: [{ role: "user", content: "x" }], reasoning: "none" });
    await createAiveneResponse({ instructions: "i", input: [{ role: "user", content: "x" }] });
    expect(jsonBody(0).reasoning).toEqual({ effort: "none" });
    expect(jsonBody(1)).not.toHaveProperty("reasoning");
  });
  it("lets the model choose tools unless a tool call is required", async () => {
    fetchMock.mockImplementation(async () => Response.json({ id: "r", status: "completed", output: [] }));
    const tools = [{ type: "function" as const, name: "navigate", description: "d", strict: true, parameters: {} }];
    await createAiveneResponse({ instructions: "i", input: [{ role: "user", content: "x" }], tools });
    await createAiveneResponse({ instructions: "i", input: [{ role: "user", content: "x" }], tools, toolChoice: "required" });
    expect(jsonBody(0).tool_choice).toBe("auto");
    expect(jsonBody(1).tool_choice).toBe("required");
  });

  it("asks /audio/speech for Indonesian WAV and returns the audio bytes", async () => {
    fetchMock.mockResolvedValueOnce(new Response(new Uint8Array([82, 73, 70, 70]), { headers: { "content-type": "audio/wav" } }));
    const audio = await createAiveneSpeech("Halo", { model: "t", voice: "kore" });
    expect(String(sent()[0])).toBe("https://api.aivene.test/v1/audio/speech");
    // language "id" makes the TTS model pronounce Indonesian words the Indonesian way (measured 2026-12-05).
    expect(jsonBody()).toEqual({ model: "t", input: "Halo", voice: "kore", response_format: "wav", language: "id" });
    expect([...new Uint8Array(audio)]).toEqual([82, 73, 70, 70]);
  });
  it("rejects a failed or non-audio speech reply", async () => {
    fetchMock.mockResolvedValueOnce(new Response("bad", { status: 400 }));
    await expect(createAiveneSpeech("Halo", { model: "t", voice: "kore" })).rejects.toThrow(/HTTP 400/);
    fetchMock.mockResolvedValueOnce(Response.json({ error: "x" }));
    await expect(createAiveneSpeech("Halo", { model: "t", voice: "kore" })).rejects.toThrow();
  });

  it("uploads WAV to /audio/transcriptions in Indonesian and returns the trimmed text", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ text: " halo " }));
    expect(await createAiveneTranscription(new Uint8Array([1, 2, 3]), { model: "s" })).toBe("halo");
    expect(String(sent()[0])).toBe("https://api.aivene.test/v1/audio/transcriptions");
    const form = sent()[1]!.body as FormData;
    expect(form.get("model")).toBe("s");
    expect(form.get("language")).toBe("id");
    expect((form.get("file") as File).type).toBe("audio/wav");
  });

  it("posts state and questions to /decisions and returns the answers", async () => {
    // Shape measured on Aivene 2026-12-05.
    fetchMock.mockResolvedValueOnce(Response.json({ id: "avn_1", model: "d", answers: { c: { type: "noul", noul: 0.9 } }, usage: { input_tokens: 61 } }));
    const questions = { c: { type: "noul" as const, instructions: "i" } };
    expect(await createAiveneDecision("st", questions, { model: "d" })).toEqual({ c: { type: "noul", noul: 0.9 } });
    expect(String(sent()[0])).toBe("https://api.aivene.test/v1/decisions");
    expect(jsonBody()).toEqual({ model: "d", state: "st", questions });
  });
});
