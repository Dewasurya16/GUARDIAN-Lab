import { z } from "zod";

type RawEnv = Record<string, string | undefined>;

const MIN_PEPPER_LENGTH = 32;

const OtpEnvSchema = z.object({
  OTP_PEPPER: z.preprocess(
    (value) => (typeof value === "string" ? value.trim() : value),
    z
      .string({ required_error: "wajib diisi" })
      .min(1, "wajib diisi")
      .min(MIN_PEPPER_LENGTH, `minimal ${MIN_PEPPER_LENGTH} karakter`),
  ),
});

export interface OtpConfig {
  pepper: string;
}

/**
 * Kept out of ServerEnvSchema on purpose: that schema also gates the AI router and the scan workers,
 * which must not stop because the OTP secret is missing. OTP itself refuses to run without it.
 */
export function parseOtpConfig(rawEnv: RawEnv = process.env): OtpConfig {
  const parsed = OtpEnvSchema.safeParse({ OTP_PEPPER: rawEnv.OTP_PEPPER });
  if (!parsed.success) {
    const reason = parsed.error.issues[0]?.message ?? "tidak valid";
    throw new Error(`Invalid OTP environment configuration: OTP_PEPPER ${reason}`);
  }
  return { pepper: parsed.data.OTP_PEPPER };
}

let cached: OtpConfig | null = null;

export function getOtpConfig(): OtpConfig {
  if (typeof window !== "undefined") {
    throw new Error("getOtpConfig() cannot be called in a browser context.");
  }
  cached ??= parseOtpConfig(process.env);
  return cached;
}

export function resetOtpConfigCache(): void {
  cached = null;
}
