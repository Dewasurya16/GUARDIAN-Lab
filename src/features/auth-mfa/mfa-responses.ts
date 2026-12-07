import { verificationResponse } from "@/features/auth-otp/verification-response";
import type {
  ConfirmReplacementResult,
  RecoveryConfirmResult,
  RedeemBackupCodeResult,
  RegenerateBackupCodesResult,
  RecoveryRequestResult,
  StartEnrollmentResult,
  StartReplacementResult,
  VerifyTotpResult,
} from "./mfa-service";

interface ErrorBody {
  error: { code: string; message: string; attemptsRemaining?: number };
}

export interface MfaResponse<T extends object = object> {
  status: number;
  body: T | ErrorBody;
  retryAfterSeconds?: number;
}

const fail = (status: number, code: string, message: string, retryAfterSeconds?: number): MfaResponse =>
  ({ status, body: { error: { code, message } }, ...(retryAfterSeconds ? { retryAfterSeconds } : {}) });

/** 423 rather than 429: the account is locked, not the caller; waiting out a request quota will not help. */
const LOCKED = (retryAfterSeconds: number) =>
  fail(
    423,
    "MFA_LOCKED",
    `Terlalu banyak kode salah. Verifikasi dikunci sementara. Pakai kode cadangan, atau tunggu ${Math.max(1, Math.ceil(retryAfterSeconds / 60))} menit.`,
    retryAfterSeconds,
  );

const NO_SESSION = () => fail(401, "NO_SESSION", "Sesi masuk berakhir. Masuk kembali dengan email dan kata sandi.");

export function enrollResponse(result: StartEnrollmentResult): MfaResponse {
  if (result.ok) return { status: 200, body: { ok: true, factorId: result.factorId, qrSrc: result.qrSrc, secret: result.secret } };
  if (result.reason === "no_session") return NO_SESSION();
  return fail(409, "MFA_ALREADY_ENROLLED", "Akun ini sudah memiliki aplikasi authenticator. Masukkan kode dari aplikasi itu.");
}

export function verifyTotpResponse(result: VerifyTotpResult): MfaResponse {
  switch (result.outcome) {
    case "verified":
      return {
        status: 200,
        body: { ok: true, enrolled: result.enrolled, ...(result.backupCodes ? { backupCodes: result.backupCodes } : {}) },
      };
    case "invalid":
      return fail(
        400,
        "MFA_CODE_INVALID",
        "Kode tidak cocok. Pakai kode terbaru dari aplikasi, dan pastikan jam di HP diatur otomatis.",
      );
    case "malformed":
      return fail(422, "VALIDATION_ERROR", "Kode terdiri dari 6 digit angka.");
    case "no_session":
      return NO_SESSION();
    case "no_factor":
      return fail(409, "MFA_NOT_ENROLLED", "Belum ada aplikasi authenticator yang terdaftar. Muat ulang halaman untuk mendaftarkannya.");
    case "rate_limited":
      return fail(429, "RATE_LIMITED", "Terlalu banyak percobaan kode. Tunggu sebentar lalu coba lagi.", result.retryAfterSeconds);
    case "locked":
      return LOCKED(result.retryAfterSeconds);
  }
}

export function recoveryRequestResponse(result: RecoveryRequestResult): MfaResponse {
  switch (result.status) {
    case "sent":
      return { status: 202, body: { ok: true, cooldownSeconds: result.cooldownSeconds } };
    case "cooldown":
      return fail(429, "COOLDOWN_ACTIVE", `Kode baru saja dikirim. Tunggu ${result.retryAfterSeconds} detik sebelum meminta lagi.`, result.retryAfterSeconds);
    case "no_session":
      return NO_SESSION();
    case "not_enrolled":
      return fail(409, "MFA_NOT_ENROLLED", "Akun ini belum memiliki aplikasi authenticator, jadi tidak ada yang perlu dipulihkan.");
    case "send_failed":
      return fail(503, "EMAIL_SEND_FAILED", "Kode belum bisa dikirim karena layanan email sedang bermasalah. Coba lagi dalam 1 menit.");
  }
}

export function recoveryConfirmResponse(result: RecoveryConfirmResult): MfaResponse {
  if (result.outcome === "recovered") return { status: 200, body: { ok: true, next: "enroll" } };
  if (result.outcome === "no_session") return NO_SESSION();
  return verificationResponse(result);
}

const STEP_UP = () =>
  fail(403, "MFA_STEP_UP_REQUIRED", "Masukkan kode authenticator dulu sebelum mengganti HP.");

export function replaceStartResponse(result: StartReplacementResult): MfaResponse {
  if (result.ok) return { status: 200, body: { ok: true, factorId: result.factorId, qrSrc: result.qrSrc, secret: result.secret } };
  if (result.reason === "no_session") return NO_SESSION();
  if (result.reason === "step_up_required") return STEP_UP();
  return fail(409, "MFA_NOT_ENROLLED", "Akun ini belum memiliki aplikasi authenticator. Muat ulang halaman untuk mendaftarkannya.");
}

export function replaceConfirmResponse(result: ConfirmReplacementResult): MfaResponse {
  switch (result.outcome) {
    case "replaced":
      return { status: 200, body: { ok: true, signInAgain: true } };
    case "step_up_required":
      return STEP_UP();
    case "no_factor":
      return fail(409, "MFA_REPLACEMENT_EXPIRED", "Kode QR ini sudah tidak berlaku. Mulai ganti HP dari awal.");
    default:
      return verifyTotpResponse(result);
  }
}

export function regenerateBackupCodesResponse(result: RegenerateBackupCodesResult): MfaResponse {
  if (result.ok) return { status: 200, body: { ok: true, backupCodes: result.codes } };
  switch (result.reason) {
    case "no_session":
      return NO_SESSION();
    case "not_enrolled":
      return fail(409, "MFA_NOT_ENROLLED", "Pasang aplikasi authenticator dulu sebelum membuat kode cadangan.");
    case "step_up_required":
      return fail(403, "MFA_STEP_UP_REQUIRED", "Masukkan kode authenticator dulu sebelum membuat kode cadangan baru.");
    case "rate_limited":
      return fail(429, "RATE_LIMITED", "Kode cadangan sudah terlalu sering dibuat. Coba lagi nanti.", result.retryAfterSeconds);
  }
}

export function redeemBackupCodeResponse(result: RedeemBackupCodeResult): MfaResponse {
  switch (result.outcome) {
    case "recovered":
      return { status: 200, body: { ok: true, next: "enroll" } };
    case "invalid":
      return fail(400, "BACKUP_CODE_INVALID", "Kode cadangan tidak cocok atau sudah pernah dipakai.");
    case "malformed":
      return fail(422, "VALIDATION_ERROR", "Kode cadangan terdiri dari 10 huruf dan angka, contoh ABCDE-FGHJK.");
    case "no_session":
      return NO_SESSION();
    case "not_enrolled":
      return fail(409, "MFA_NOT_ENROLLED", "Akun ini belum memiliki aplikasi authenticator. Muat ulang halaman untuk mendaftarkannya.");
    case "rate_limited":
      return fail(429, "RATE_LIMITED", "Terlalu banyak percobaan kode cadangan. Tunggu beberapa menit lalu coba lagi.", result.retryAfterSeconds);
  }
}
