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

/** One call to Aivene's OpenAI-compatible Responses API (`POST /responses`). Nothing is stored server-side (store:false). */
export async function createAiveneResponse(request: ResponsesRequest, options: { signal?: AbortSignal } = {}): Promise<ResponsesResult & { apiKey: string }> {
  const { apiKey, baseURL } = aiveneConfig();
  const response = await fetch(`${baseURL}/responses`, {
    method: "POST", redirect: "error", cache: "no-store", signal: options.signal,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: AIVENE_MODEL, store: false, instructions: request.instructions, input: request.input,
      ...(request.tools?.length ? { tools: request.tools, tool_choice: "auto", parallel_tool_calls: true } : {}),
      temperature: request.temperature ?? 0.4, max_output_tokens: request.maxOutputTokens ?? 600,
    }),
  });
  if (!response.ok) throw new Error(`Aivene responses HTTP ${response.status}`);
  return { ...parseResponsesOutput(await response.json()), apiKey };
}
