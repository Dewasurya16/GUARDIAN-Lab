import pino, { type DestinationStream, type Logger, type LoggerOptions } from "pino";
import { LogLevelSchema, type LogLevel } from "@/lib/env";

export const REDACT_PATHS = [
  "authorization",
  "cookie",
  "apiKey",
  "serviceRoleKey",
  "supabaseServiceRoleKey",
  "geminiApiKey",
  "groqApiKey",
  "AI_AIVENE",
  "*.AI_AIVENE",
  "apifyToken",
  "twitterApiKey",
  "telegramBotToken",
  "*.telegramBotToken",
  "TELEGRAM_BOT_TOKEN",
  "*.TELEGRAM_BOT_TOKEN",
  'headers["x-telegram-bot-api-secret-token"]',
  'req.headers["x-telegram-bot-api-secret-token"]',
  'headers["X-API-Key"]',
  'headers["x-api-key"]',
  "*.apifyToken",
  "*.twitterApiKey",
  "token",
  "accessToken",
  "refreshToken",
  "password",
  "secret",
  "headers.authorization",
  "headers.cookie",
  "req.headers.authorization",
  "req.headers.cookie",
  "*.authorization",
  "*.cookie",
  "*.apiKey",
  "*.serviceRoleKey",
  "*.token",
  "*.password",
  "*.secret",
] as const;

export interface CreateLoggerOptions {
  level?: LogLevel;
  destination?: DestinationStream;
  base?: Record<string, unknown>;
}

function resolveRuntimeLogLevel(): LogLevel {
  const parsed = LogLevelSchema.safeParse(process.env.LOG_LEVEL);
  if (parsed.success) {
    return parsed.data;
  }
  return process.env.NODE_ENV === "test" ? "silent" : "info";
}

export function createLogger(options: CreateLoggerOptions = {}): Logger {
  const loggerOptions: LoggerOptions = {
    level: options.level ?? resolveRuntimeLogLevel(),
    base: {
      service: "guardians-super-app",
      ...options.base,
    },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: [...REDACT_PATHS],
      censor: "[REDACTED]",
    },
  };

  if (options.destination) {
    return pino(loggerOptions, options.destination);
  }

  return pino(loggerOptions);
}

export const logger: Logger = createLogger();

export function createChildLogger(
  bindings: Record<string, unknown>,
  baseLogger: Logger = logger,
): Logger {
  return baseLogger.child(bindings);
}
