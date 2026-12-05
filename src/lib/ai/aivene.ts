import { createOpenAICompatible } from "@ai-sdk/openai-compatible";

export const AIVENE_MODEL = "hosted/deepseek-v4.1-flash-1017";

/** Server-only Aivene credentials. Throws when the key or HTTPS URL is not configured. */
export function aiveneConfig(): { apiKey: string; baseURL: string } {
  const apiKey = process.env.AI_AIVENE?.trim();
  if (!apiKey) throw new Error("Aivene not configured");
  const url = new URL(process.env.BASE_URL_AIVENE?.trim() || "https://api.aivene.com/v1");
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) throw new Error("Invalid Aivene HTTPS URL");
  return { apiKey, baseURL: url.href.replace(/\/$/, "") };
}

/** Server-only Aivene chat model (OpenAI-compatible Chat Completions). */
export function aiveneChatModel() {
  const { apiKey, baseURL } = aiveneConfig();
  const provider = createOpenAICompatible({ name: "aivene", apiKey, baseURL,
    fetch: (input, init) => fetch(input, { ...init, redirect: "error", cache: "no-store" }) });
  return { model: provider.chatModel(AIVENE_MODEL), apiKey };
}

export interface ResponsesFunctionTool { type: "function"; name: string; description: string; strict: boolean; parameters: Record<string, unknown> }
export interface ResponsesRequest {
  instructions: string;
  input: { role: "user" | "assistant"; content: string }[];
  tools?: ResponsesFunctionTool[];
  temperature?: number;
  maxOutputTokens?: number;
  /** Reasoning effort for thinking models; omitted means the model's default. "none" turns thinking off. */
  reasoning?: "none" | "minimal" | "low" | "medium" | "high";
  /** "required" makes the model call at least one tool; default "auto" lets it answer with text only. */
  toolChoice?: "auto" | "required";
}
export interface ResponsesResult { id: string; text: string; calls: { name: string; arguments: string }[] }

interface RawOutput { type?: string; name?: string; arguments?: string; content?: { type?: string; text?: string }[] }

/** Parse the `output` array of a Responses API reply into text and function calls. */
export function parseResponsesOutput(json: { id?: string; status?: string; output?: RawOutput[] }): ResponsesResult {
  if (json.status && json.status !== "completed") throw new Error(`Aivene response ${json.status}`);
  const output = Array.isArray(json.output) ? json.output : [];
  const text = output.filter(o => o.type === "message").flatMap(o => o.content ?? []).filter(c => c.type === "output_text" && typeof c.text === "string").map(c => c.text!).join(" ").trim();
  const calls = output.filter(o => o.type === "function_call" && typeof o.name === "string").map(o => ({ name: o.name!, arguments: typeof o.arguments === "string" ? o.arguments : "{}" }));
  return { id: typeof json.id === "string" ? json.id : "", text, calls };
}

/** The voice assistant's model per role (spec 2026-12-05-voice-assistant-models). Overridable from env. */
export interface AssistantModels { agent: string; stt: string; tts: string; voice: string; decision: string }
export function assistantModels(env: Record<string, string | undefined> = process.env): AssistantModels {
  const pick = (value: string | undefined, fallback: string) => value?.trim() || fallback;
  const voice = pick(env.ASSISTANT_TTS_VOICE, "kore").toLowerCase().replace(/[^a-z]/g, "");
  return {
    agent: pick(env.ASSISTANT_AGENT_MODEL, "qwen3.7-flash"),
    // Heard 5 of 5 Indonesian test commands correctly; nemotron-3.5-transcribe heard 0 of 5 (2026-12-05).
    stt: pick(env.ASSISTANT_STT_MODEL, "gemini-3.5-transcribe"),
    tts: pick(env.ASSISTANT_TTS_MODEL, "gemini-3.8-flash-lite-tts"),
    voice: /^[a-z]{2,20}$/.test(voice) ? voice : "kore",
    decision: pick(env.ASSISTANT_DECISION_MODEL, "d1.3-ultra"),
  };
}
/** Server speech (TTS) and transcription (STT) are on unless no key is set or ASSISTANT_VOICE_ENGINE=browser. */
export function assistantVoiceEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return !!env.AI_AIVENE?.trim() && env.ASSISTANT_VOICE_ENGINE?.trim().toLowerCase() !== "browser";
}

/** POST to Aivene with the key, no redirects and no caching. Errors carry only the HTTP status. */
async function aivenePost(path: string, body: BodyInit, signal?: AbortSignal, json = true): Promise<Response> {
  const { apiKey, baseURL } = aiveneConfig();
  const response = await fetch(`${baseURL}${path}`, { method: "POST", redirect: "error", cache: "no-store", signal, body,
    headers: { Authorization: `Bearer ${apiKey}`, ...(json ? { "Content-Type": "application/json" } : {}) } });
  if (!response.ok) throw new Error(`Aivene ${path} HTTP ${response.status}`);
  return response;
}

/**
 * Text to speech (`POST /audio/speech`) in Indonesian; returns WAV bytes. `language: "id"` keeps the model from
 * reading Indonesian words with English sounds. Never send `instructions`: this model reads it aloud.
 */
export async function createAiveneSpeech(text: string, options: { model: string; voice: string; signal?: AbortSignal }): Promise<ArrayBuffer> {
  const response = await aivenePost("/audio/speech", JSON.stringify({ model: options.model, input: text, voice: options.voice, response_format: "wav", language: "id" }), options.signal);
  if (!(response.headers.get("content-type") ?? "").startsWith("audio/")) throw new Error("Aivene /audio/speech returned no audio");
  return response.arrayBuffer();
}

/** Speech to text (`POST /audio/transcriptions`, multipart) for one WAV recording. */
export async function createAiveneTranscription(wav: Uint8Array, options: { model: string; language?: string; signal?: AbortSignal }): Promise<string> {
  const form = new FormData();
  form.append("file", new Blob([wav as Uint8Array<ArrayBuffer>], { type: "audio/wav" }), "audio.wav");
  form.append("model", options.model);
  form.append("language", options.language ?? "id");
  const body = await (await aivenePost("/audio/transcriptions", form, options.signal, false)).json() as { text?: unknown };
  return typeof body.text === "string" ? body.text.trim() : "";
}

/** One question for the decision model: `noul` gives a yes-probability, `choice` picks one of the criteria keys. */
export type DecisionQuestion = { type: "noul"; instructions: string } | { type: "choice"; instructions: string; criteria: Record<string, string> };
/** Decision model (`POST /decisions`); returns the `answers` object keyed like `questions`. */
export async function createAiveneDecision(state: string, questions: Record<string, DecisionQuestion>, options: { model: string; signal?: AbortSignal }): Promise<Record<string, unknown>> {
  const body = await (await aivenePost("/decisions", JSON.stringify({ model: options.model, state, questions }), options.signal)).json() as { answers?: unknown };
  if (!body.answers || typeof body.answers !== "object") throw new Error("Aivene /decisions returned no answers");
  return body.answers as Record<string, unknown>;
}

/** One call to Aivene's OpenAI-compatible Responses API (`POST /responses`). Nothing is stored server-side (store:false). */
export async function createAiveneResponse(request: ResponsesRequest, options: { signal?: AbortSignal; model?: string } = {}): Promise<ResponsesResult & { apiKey: string }> {
  const { apiKey, baseURL } = aiveneConfig();
  const response = await fetch(`${baseURL}/responses`, {
    method: "POST", redirect: "error", cache: "no-store", signal: options.signal,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: options.model ?? AIVENE_MODEL, store: false, instructions: request.instructions, input: request.input,
      ...(request.tools?.length ? { tools: request.tools, tool_choice: request.toolChoice ?? "auto", parallel_tool_calls: true } : {}),
      temperature: request.temperature ?? 0.4, max_output_tokens: request.maxOutputTokens ?? 600,
      ...(request.reasoning ? { reasoning: { effort: request.reasoning } } : {}),
    }),
  });
  if (!response.ok) throw new Error(`Aivene responses HTTP ${response.status}`);
  return { ...parseResponsesOutput(await response.json()), apiKey };
}
