import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { parsePublicEnv, parseServerEnv } from "@/lib/env";
import { createChildLogger, createLogger } from "@/lib/logger";

const VALID_SERVER_ENV: Record<string, string> = {
  NODE_ENV: "test",
  LOG_LEVEL: "info",
  APP_URL: "http://localhost:3000",
  NEXT_PUBLIC_SUPABASE_URL: "https://guardians-demo.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-dummy-value",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-dummy-value",
  OLLAMA_BASE_URL: "http://127.0.0.1:11434/v1",
  OLLAMA_MODEL: "qwen2.5:14b",
  OLLAMA_TIMEOUT_MS: "30000",
  CLOUD_LLM_PROVIDER: "gemini",
  GEMINI_API_KEY: "",
  GEMINI_MODEL: "gemini-2.0-flash",
  GROQ_API_KEY: "",
  GROQ_MODEL: "llama-3.3-70b-versatile",
  CLOUD_LLM_TIMEOUT_MS: "15000",
  INTERNAL_DOMAINS: " Instansi.GO.ID , soc.internal, , CORP.local, instansi.go.id ",
  REDIS_URL: "redis://127.0.0.1:6379",
  BULLMQ_PREFIX: "guardians",
};

function createMemoryLogSink(): { stream: Writable; lines: string[] } {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      lines.push(chunk.toString("utf8").trim());
      callback();
    },
  });
  return { stream, lines };
}

describe("Environment Validation (src/lib/env.ts)", () => {
  it("parses valid public env variables", () => {
    const result = parsePublicEnv({
      NEXT_PUBLIC_SUPABASE_URL: "https://guardians-demo.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-dummy-value",
    });

    expect(result.NEXT_PUBLIC_SUPABASE_URL).toBe("https://guardians-demo.supabase.co");
    expect(result.NEXT_PUBLIC_SUPABASE_ANON_KEY).toBe("anon-key-dummy-value");
  });

  it("fails fast when NEXT_PUBLIC_SUPABASE_URL is invalid", () => {
    expect(() =>
      parsePublicEnv({
        NEXT_PUBLIC_SUPABASE_URL: "not-a-url",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-dummy-value",
      }),
    ).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });

  it("parses valid server env, normalizes INTERNAL_DOMAINS CSV, and turns blank cloud keys into undefined", () => {
    const env = parseServerEnv(VALID_SERVER_ENV);

    expect(env.CLOUD_LLM_PROVIDER).toBe("gemini");
    expect(env.OLLAMA_BASE_URL).toBe("http://127.0.0.1:11434/v1");
    expect(env.OLLAMA_TIMEOUT_MS).toBe(30000);
    expect(env.CLOUD_LLM_TIMEOUT_MS).toBe(15000);
    expect(env.GEMINI_API_KEY).toBeUndefined();
    expect(env.GROQ_API_KEY).toBeUndefined();
    expect(env.INTERNAL_DOMAINS).toEqual([
      "instansi.go.id",
      "soc.internal",
      "corp.local",
    ]);
  });

  it("applies safe defaults when optional server settings are omitted", () => {
    const env = parseServerEnv({
      NEXT_PUBLIC_SUPABASE_URL: "https://guardians-demo.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-dummy-value",
      SUPABASE_SERVICE_ROLE_KEY: "service-role-dummy-value",
    });

    expect(env.LOG_LEVEL).toBe("info");
    expect(env.AI_ROUTING_MODE).toBe("hybrid");
    expect(env.OLLAMA_BASE_URL).toBe("http://127.0.0.1:11434/v1");
    expect(env.OLLAMA_MODEL).toBe("qwen2.5:14b");
    expect(env.CLOUD_LLM_PROVIDER).toBe("gemini");
    expect(env.OPENROUTER_BASE_URL).toBe("https://openrouter.ai/api/v1");
    expect(env.REDIS_URL).toBe("redis://127.0.0.1:6379");
    expect(env.INTERNAL_DOMAINS).toEqual([]);
  });

  it("supports cloud_only routing mode and openrouter provider", () => {
    const env = parseServerEnv({
      ...VALID_SERVER_ENV,
      AI_ROUTING_MODE: "cloud_only",
      CLOUD_LLM_PROVIDER: "openrouter",
      OPENROUTER_API_KEY: "test-openrouter-key",
    });

    expect(env.AI_ROUTING_MODE).toBe("cloud_only");
    expect(env.CLOUD_LLM_PROVIDER).toBe("openrouter");
    expect(env.OPENROUTER_API_KEY).toBe("test-openrouter-key");
  });

  it("fails fast when SUPABASE_SERVICE_ROLE_KEY is missing", () => {
    const broken = { ...VALID_SERVER_ENV };
    delete broken.SUPABASE_SERVICE_ROLE_KEY;

    expect(() => parseServerEnv(broken)).toThrow(/SUPABASE_SERVICE_ROLE_KEY/);
  });

  it("fails fast on unsupported CLOUD_LLM_PROVIDER or non-redis REDIS_URL", () => {
    expect(() =>
      parseServerEnv({
        ...VALID_SERVER_ENV,
        CLOUD_LLM_PROVIDER: "openai",
      }),
    ).toThrow(/CLOUD_LLM_PROVIDER/);

    expect(() =>
      parseServerEnv({
        ...VALID_SERVER_ENV,
        REDIS_URL: "http://127.0.0.1:6379",
      }),
    ).toThrow(/REDIS_URL/);
  });
});

describe("Pino Structured Logger (src/lib/logger.ts)", () => {
  it("redacts sensitive credentials and headers while preserving operational SOC metadata", () => {
    const sink = createMemoryLogSink();
    const log = createLogger({ level: "info", destination: sink.stream });

    log.info(
      {
        incidentId: "inc-001",
        classification: "internal_sensitive",
        apiKey: "super-secret-gemini-key",
        AI_AIVENE: "private-aivene-key",
        serviceRoleKey: "super-secret-supabase-role-key",
        token: "jwt-secret-token",
        password: "admin-password-123",
        apifyToken: "private-apify-key",
        provider: { twitterApiKey: "private-twitter-key" },
        headers: {
          authorization: "Bearer secret-bearer-token",
          cookie: "sb-access-token=secret-cookie",
          "x-request-id": "req-42",
          "X-API-Key": "private-twitter-header",
        },
      },
      "triage started",
    );

    expect(sink.lines).toHaveLength(1);
    const rawLine = sink.lines[0] ?? "";
    expect(rawLine).not.toContain("super-secret-gemini-key");
    expect(rawLine).not.toContain("private-aivene-key");
    expect(rawLine).not.toContain("super-secret-supabase-role-key");
    expect(rawLine).not.toContain("jwt-secret-token");
    expect(rawLine).not.toContain("admin-password-123");
    expect(rawLine).not.toContain("secret-bearer-token");
    expect(rawLine).not.toContain("secret-cookie");
    expect(rawLine).not.toContain("private-apify-key");
    expect(rawLine).not.toContain("private-twitter-key");
    expect(rawLine).not.toContain("private-twitter-header");

    const parsed = JSON.parse(rawLine) as Record<string, unknown>;
    expect(parsed.incidentId).toBe("inc-001");
    expect(parsed.classification).toBe("internal_sensitive");
    expect(parsed.apiKey).toBe("[REDACTED]");
    expect(parsed.serviceRoleKey).toBe("[REDACTED]");
    expect(parsed.token).toBe("[REDACTED]");
    expect(parsed.password).toBe("[REDACTED]");
    expect((parsed.headers as Record<string, unknown>).authorization).toBe("[REDACTED]");
    expect((parsed.headers as Record<string, unknown>).cookie).toBe("[REDACTED]");
    expect((parsed.headers as Record<string, unknown>)["x-request-id"]).toBe("req-42");
  });

  it("creates child loggers with inherited bindings and redaction", () => {
    const sink = createMemoryLogSink();
    const base = createLogger({ level: "info", destination: sink.stream });
    const child = createChildLogger({ module: "osint_phishing", requestId: "req-99" }, base);

    child.warn({ authorization: "Bearer hidden", target: "example.com" }, "rdap timeout");

    expect(sink.lines).toHaveLength(1);
    const parsed = JSON.parse(sink.lines[0] ?? "{}") as Record<string, unknown>;
    expect(parsed.module).toBe("osint_phishing");
    expect(parsed.requestId).toBe("req-99");
    expect(parsed.target).toBe("example.com");
    expect(parsed.authorization).toBe("[REDACTED]");
  });
});
