import { z } from "zod";

type RawEnv = Record<string, string | undefined>;

const blankToUndefined = (value: unknown) => {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

// "Nama <alamat@domain>" or a bare address, the two forms Resend accepts for `from`.
const FROM_PATTERN = /^(?:[^<>@\r\n]+<[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>|[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)$/;

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export const EmailEnvSchema = z.object({
  RESEND_API_KEY: z.preprocess(blankToUndefined, z.string().startsWith("re_", "RESEND_API_KEY harus diawali re_").optional()),
  EMAIL_FROM: z.preprocess(blankToUndefined, z.string().regex(FROM_PATTERN, "EMAIL_FROM harus berbentuk 'Nama <alamat@domain>'").optional()),
  EMAIL_BRIEFING_TIME: z.preprocess(blankToUndefined, z.string().regex(TIME_PATTERN, "EMAIL_BRIEFING_TIME harus berformat JJ:MM, misalnya 07:00").optional()),
  APP_URL: z.preprocess(blankToUndefined, z.string().url().default("http://localhost:3000")),
});

export type EmailEnv = z.infer<typeof EmailEnvSchema>;

export interface EmailConfig {
  apiKey: string;
  from: string;
  /** "HH:MM" in Asia/Jakarta, or null when the daily briefing is off. */
  briefingTime: string | null;
  appUrl: string;
}

/**
 * Email is optional: without a key and sender the feature switches off (spec E4).
 * A key or sender that is present but malformed is a configuration mistake and throws.
 */
export function parseEmailConfig(rawEnv: RawEnv = process.env): EmailConfig | null {
  const parsed = EmailEnvSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
    throw new Error(`Invalid email environment configuration: ${details}`);
  }
  const env = parsed.data;
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return null;
  return {
    apiKey: env.RESEND_API_KEY,
    from: env.EMAIL_FROM,
    briefingTime: env.EMAIL_BRIEFING_TIME ?? null,
    appUrl: env.APP_URL.replace(/\/+$/, ""),
  };
}

let cached: { config: EmailConfig | null } | null = null;

export function getEmailConfig(): EmailConfig | null {
  if (!cached) cached = { config: parseEmailConfig(process.env) };
  return cached.config;
}

export function isEmailConfigured(): boolean {
  return getEmailConfig() !== null;
}

export function resetEmailConfigCache(): void {
  cached = null;
}
