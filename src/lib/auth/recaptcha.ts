import { z } from "zod";

type RawEnv = Record<string, string | undefined>;

export const RECAPTCHA_VERIFY_URL = "https://www.google.com/recaptcha/api/siteverify";
const DEFAULT_RECAPTCHA_TIMEOUT_MS = 8_000;

const PLACEHOLDER_MARKERS = [
  "placeholder",
  "your-recaptcha",
  "changeme",
];

export type RecaptchaConfigStatus = "enabled" | "disabled" | "misconfigured";

export type RecaptchaErrorCode =
  | "CAPTCHA_REQUIRED"
  | "CAPTCHA_INVALID"
  | "CAPTCHA_EXPIRED"
  | "CAPTCHA_MISCONFIGURED"
  | "CAPTCHA_UNAVAILABLE";

export type RecaptchaVerificationResult =
  | { ok: true }
  | { ok: false; status: 400 | 503; code: RecaptchaErrorCode; message: string };

const SiteVerifyResponseSchema = z.object({
  success: z.boolean(),
  "error-codes": z.array(z.string()).optional(),
});

function readConfiguredKey(rawValue: string | undefined): string | null {
  const trimmed = rawValue?.trim();
  if (!trimmed) {
    return null;
  }
  const lower = trimmed.toLowerCase();
  if (PLACEHOLDER_MARKERS.some((marker) => lower.includes(marker))) {
    return null;
  }
  return trimmed;
}

export function getRecaptchaSiteKey(rawEnv: RawEnv = process.env): string | null {
  return readConfiguredKey(rawEnv.NEXT_PUBLIC_RECAPTCHA_SITE_KEY);
}

export function getRecaptchaSecretKey(rawEnv: RawEnv = process.env): string | null {
  if (typeof window !== "undefined") {
    throw new Error("getRecaptchaSecretKey() cannot be called in a browser context.");
  }
  return readConfiguredKey(rawEnv.RECAPTCHA_SECRET_KEY);
}

export function getRecaptchaConfigStatus(
  rawEnv: RawEnv = process.env,
): RecaptchaConfigStatus {
  const hasSiteKey = getRecaptchaSiteKey(rawEnv) !== null;
  const hasSecretKey = readConfiguredKey(rawEnv.RECAPTCHA_SECRET_KEY) !== null;

  if (hasSiteKey && hasSecretKey) {
    return "enabled";
  }
  if (!hasSiteKey && !hasSecretKey) {
    return "disabled";
  }
  return "misconfigured";
}

export interface VerifyRecaptchaInput {
  token: string | undefined;
  remoteIp?: string | null;
  secretKey?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

export async function verifyRecaptchaToken({
  token,
  remoteIp,
  secretKey,
  fetchFn = fetch,
  timeoutMs = DEFAULT_RECAPTCHA_TIMEOUT_MS,
}: VerifyRecaptchaInput): Promise<RecaptchaVerificationResult> {
  if (typeof window !== "undefined") {
    throw new Error("verifyRecaptchaToken() cannot be called in a browser context.");
  }

  const trimmedToken = token?.trim();
  if (!trimmedToken) {
    return {
      ok: false,
      status: 400,
      code: "CAPTCHA_REQUIRED",
      message: "Centang verifikasi reCAPTCHA terlebih dahulu sebelum masuk.",
    };
  }

  const resolvedSecret = readConfiguredKey(secretKey) ?? getRecaptchaSecretKey();
  if (!resolvedSecret) {
    return {
      ok: false,
      status: 503,
      code: "CAPTCHA_MISCONFIGURED",
      message:
        "Konfigurasi Google reCAPTCHA di server belum lengkap. Hubungi Admin SOC.",
    };
  }

  const formBody = new URLSearchParams({
    secret: resolvedSecret,
    response: trimmedToken,
  });
  const trimmedIp = remoteIp?.trim();
  if (trimmedIp) {
    formBody.set("remoteip", trimmedIp);
  }

  try {
    const response = await fetchFn(RECAPTCHA_VERIFY_URL, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
      },
      body: formBody.toString(),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      return {
        ok: false,
        status: 503,
        code: "CAPTCHA_UNAVAILABLE",
        message:
          "Layanan verifikasi Google reCAPTCHA sedang tidak dapat dijangkau. Coba ulangi beberapa saat lagi.",
      };
    }

    const rawJson: unknown = await response.json();
    const parsed = SiteVerifyResponseSchema.safeParse(rawJson);
    if (!parsed.success) {
      return {
        ok: false,
        status: 503,
        code: "CAPTCHA_UNAVAILABLE",
        message:
          "Respons verifikasi Google reCAPTCHA tidak valid. Coba ulangi beberapa saat lagi.",
      };
    }

    if (parsed.data.success) {
      return { ok: true };
    }

    const errorCodes = parsed.data["error-codes"] ?? [];
    if (
      errorCodes.includes("missing-input-secret") ||
      errorCodes.includes("invalid-input-secret")
    ) {
      return {
        ok: false,
        status: 503,
        code: "CAPTCHA_MISCONFIGURED",
        message:
          "Kunci rahasia Google reCAPTCHA pada server tidak valid. Hubungi Admin SOC.",
      };
    }

    if (errorCodes.includes("timeout-or-duplicate")) {
      return {
        ok: false,
        status: 400,
        code: "CAPTCHA_EXPIRED",
        message:
          "Verifikasi reCAPTCHA sudah kedaluwarsa. Centang ulang lalu coba masuk kembali.",
      };
    }

    return {
      ok: false,
      status: 400,
      code: "CAPTCHA_INVALID",
      message:
        "Verifikasi reCAPTCHA gagal atau tidak valid. Centang ulang lalu coba kembali.",
    };
  } catch {
    return {
      ok: false,
      status: 503,
      code: "CAPTCHA_UNAVAILABLE",
      message:
        "Koneksi ke layanan verifikasi Google reCAPTCHA terputus. Coba ulangi beberapa saat lagi.",
    };
  }
}
