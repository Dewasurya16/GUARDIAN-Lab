import { z } from "zod";

type RawEnv = Record<string, string | undefined>;

const HttpUrlSchema = z
  .string()
  .trim()
  .url()
  .refine(
    (value) => value.startsWith("http://") || value.startsWith("https://"),
    "Must use http:// or https:// protocol",
  );

const RedisUrlSchema = z
  .string()
  .trim()
  .url()
  .refine(
    (value) => value.startsWith("redis://") || value.startsWith("rediss://"),
    "Must use redis:// or rediss:// protocol",
  );

const OptionalSecretSchema = z.preprocess((value) => {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}, z.string().min(1).optional());

const InternalDomainsSchema = z.preprocess((value) => {
  if (typeof value !== "string") {
    return [];
  }

  const normalized = value
    .split(",")
    .map((entry) => entry.trim().toLowerCase().replace(/^\.+/, ""))
    .filter((entry) => entry.length > 0);

  return Array.from(new Set(normalized));
}, z.array(z.string().min(1)));

export const LogLevelSchema = z.enum([
  "fatal",
  "error",
  "warn",
  "info",
  "debug",
  "trace",
  "silent",
]);

export const CloudLlmProviderSchema = z.enum(["gemini", "groq", "openrouter"]);
export const AiRoutingModeSchema = z.enum(["hybrid", "cloud_only"]);

export const PublicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: HttpUrlSchema,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().trim().min(1, "Required"),
});

export const ServerEnvSchema = PublicEnvSchema.extend({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: LogLevelSchema.default("info"),
  APP_URL: HttpUrlSchema.default("http://localhost:3000"),

  SUPABASE_SERVICE_ROLE_KEY: z.string().trim().min(1, "Required"),

  AI_ROUTING_MODE: AiRoutingModeSchema.default("hybrid"),

  OLLAMA_BASE_URL: HttpUrlSchema.default("http://127.0.0.1:11434/v1"),
  OLLAMA_MODEL: z.string().trim().min(1).default("qwen2.5:14b"),
  OLLAMA_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),

  CLOUD_LLM_PROVIDER: CloudLlmProviderSchema.default("gemini"),
  GEMINI_API_KEY: OptionalSecretSchema,
  GEMINI_MODEL: z.string().trim().min(1).default("gemini-2.0-flash"),
  GROQ_API_KEY: OptionalSecretSchema,
  GROQ_MODEL: z.string().trim().min(1).default("llama-3.3-70b-versatile"),
  OPENROUTER_API_KEY: OptionalSecretSchema,
  OPENROUTER_MODEL: z.string().trim().min(1).default("google/gemini-2.0-flash-001"),
  OPENROUTER_BASE_URL: HttpUrlSchema.default("https://openrouter.ai/api/v1"),
  CLOUD_LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),

  INTERNAL_DOMAINS: InternalDomainsSchema.default([]),

  // Specialized Security & Threat Intelligence APIs (optional — graceful degradation when blank)
  VIRUSTOTAL_API_KEY: OptionalSecretSchema,
  GOOGLE_SAFE_BROWSING_API_KEY: OptionalSecretSchema,
  ABUSECH_AUTH_KEY: OptionalSecretSchema,
  ABUSEIPDB_API_KEY: OptionalSecretSchema,
  URLSCAN_API_KEY: OptionalSecretSchema,
  SCANNER_TIMEOUT_MS: z.coerce.number().int().positive().default(12_000),

  REDIS_URL: RedisUrlSchema.default("redis://127.0.0.1:6379"),
  BULLMQ_PREFIX: z.string().trim().min(1).default("guardians"),
});

export type LogLevel = z.infer<typeof LogLevelSchema>;
export type CloudLlmProvider = z.infer<typeof CloudLlmProviderSchema>;
export type AiRoutingMode = z.infer<typeof AiRoutingModeSchema>;
export type PublicEnv = z.infer<typeof PublicEnvSchema>;
export type ServerEnv = z.infer<typeof ServerEnvSchema>;

function formatEnvValidationError(scope: string, error: z.ZodError): Error {
  const details = error.issues
    .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
    .join("; ");
  return new Error(`Invalid ${scope} environment configuration: ${details}`);
}

export function parsePublicEnv(rawEnv: RawEnv = process.env): PublicEnv {
  const parsed = PublicEnvSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: rawEnv.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: rawEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });

  if (!parsed.success) {
    throw formatEnvValidationError("public", parsed.error);
  }

  return parsed.data;
}

export function parseServerEnv(rawEnv: RawEnv = process.env): ServerEnv {
  const parsed = ServerEnvSchema.safeParse(rawEnv);

  if (!parsed.success) {
    throw formatEnvValidationError("server", parsed.error);
  }

  return parsed.data;
}

let cachedPublicEnv: PublicEnv | null = null;
let cachedServerEnv: ServerEnv | null = null;

export function getPublicEnv(): PublicEnv {
  if (!cachedPublicEnv) {
    cachedPublicEnv = parsePublicEnv(process.env);
  }
  return cachedPublicEnv;
}

export function getServerEnv(): ServerEnv {
  // Prevent server secrets from ever being resolved inside browser bundles.
  if (typeof window !== "undefined") {
    throw new Error("getServerEnv() cannot be called in a browser context.");
  }

  if (!cachedServerEnv) {
    cachedServerEnv = parseServerEnv(process.env);
  }
  return cachedServerEnv;
}

export function resetEnvCache(): void {
  cachedPublicEnv = null;
  cachedServerEnv = null;
}
