import type { EmailVerificationOutcome } from "./email-verification";

export type VerificationResponse =
  | { status: 200; body: { ok: true; outcome: "verified" | "already_verified" } }
  | { status: 400 | 410 | 422 | 429; body: { error: { code: string; message: string; attemptsRemaining?: number } } };

const ASK_AGAIN = "Tekan Kirim Ulang Kode untuk mendapatkan kode baru.";

export function verificationResponse(result: EmailVerificationOutcome): VerificationResponse {
  switch (result.outcome) {
    case "verified":
    case "already_verified":
      return { status: 200, body: { ok: true, outcome: result.outcome } };
    case "malformed":
      return { status: 422, body: { error: { code: "VALIDATION_ERROR", message: "Kode terdiri dari 6 digit angka." } } };
    case "invalid":
      if (result.attemptsRemaining === 0) {
        return { status: 429, body: { error: { code: "OTP_ATTEMPTS_EXCEEDED", message: `Kode salah dan kesempatan habis. ${ASK_AGAIN}` } } };
      }
      return {
        status: 400,
        body: {
          error: {
            code: "OTP_INVALID",
            message: `Kode salah. Sisa ${result.attemptsRemaining} percobaan untuk kode ini.`,
            attemptsRemaining: result.attemptsRemaining,
          },
        },
      };
    case "expired":
      return { status: 410, body: { error: { code: "OTP_EXPIRED", message: `Kode sudah kedaluwarsa (berlaku 10 menit). ${ASK_AGAIN}` } } };
    case "attempts_exceeded":
      return { status: 429, body: { error: { code: "OTP_ATTEMPTS_EXCEEDED", message: `Terlalu banyak kode salah. ${ASK_AGAIN}` } } };
    case "not_found":
      return { status: 400, body: { error: { code: "OTP_NOT_FOUND", message: `Belum ada kode aktif untuk email ini. ${ASK_AGAIN}` } } };
  }
}
