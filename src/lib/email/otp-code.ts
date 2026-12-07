import type { OtpPurpose } from "@/features/auth-otp/otp-code";
import { clientContextFacts, type ClientContext } from "@/lib/http/client-context";
import { createChildLogger } from "@/lib/logger";
import { sendEmail } from "./client";
import { getEmailConfig } from "./config";
import { renderEmail, type RenderedEmail } from "./layout";

const logger = createChildLogger({ component: "otp-email" });

const COPY: Record<OtpPurpose, { subject: string; eyebrow: string; heading: string; preheader: string; intro: string; footer: string }> = {
  email_verify: {
    subject: "[GUARDIANS] Kode verifikasi email Anda",
    eyebrow: "Verifikasi Email",
    heading: "Kode verifikasi akun GUARDIANS",
    preheader: "Masukkan kode di halaman pendaftaran untuk mengaktifkan akun analis Anda.",
    intro: "Masukkan kode berikut di halaman pendaftaran untuk membuktikan bahwa alamat email ini milik Anda.",
    footer: "Tidak merasa mendaftar? Abaikan email ini. Akun tidak aktif tanpa kode di atas.",
  },
  mfa_recovery: {
    subject: "[GUARDIANS] Kode pemulihan akses authenticator",
    eyebrow: "Pemulihan Akses",
    heading: "Kode pemulihan authenticator",
    preheader: "Seseorang meminta pemulihan akses authenticator untuk akun GUARDIANS Anda.",
    intro:
      "Kode ini menghapus aplikasi authenticator lama dari akun Anda, lalu Anda diminta mendaftarkan yang baru. Pakai hanya jika Anda sendiri yang memintanya.",
    footer:
      "Tidak meminta pemulihan? Seseorang mungkin sudah mengetahui kata sandi Anda. Segera ganti kata sandi dan beri tahu admin SOC.",
  },
};

export function buildOtpCodeEmail(
  input: { code: string; purpose: OtpPurpose; expiresAt: Date; context?: ClientContext },
  appUrl: string,
): RenderedEmail & { subject: string } {
  const copy = COPY[input.purpose];
  const until = input.expiresAt.toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
  const content = renderEmail({
    eyebrow: copy.eyebrow,
    heading: copy.heading,
    // Set explicitly: the default preview is the first block, and the inbox preview shows on a locked phone.
    preheader: copy.preheader,
    blocks: [
      { text: copy.intro },
      { text: input.code, tone: "strong" },
      { text: "Jangan berikan kode ini kepada siapa pun. Petugas GUARDIANS tidak pernah memintanya lewat telepon, chat, atau email.", tone: "muted" },
    ],
    facts: [
      { label: "Berlaku sampai", value: `${until} WIB` },
      { label: "Masa berlaku", value: "10 menit, sekali pakai" },
      ...(input.context ? clientContextFacts(input.context) : []),
    ],
    appUrl,
    footer: copy.footer,
  });
  return { subject: copy.subject, ...content };
}

/**
 * Unlike the welcome email this throws: the reader is waiting on a screen for this code,
 * so the route must be able to tell them it was not sent.
 */
export async function sendOtpCodeEmail(input: {
  to: string;
  code: string;
  purpose: OtpPurpose;
  expiresAt: Date;
  context?: ClientContext;
}): Promise<void> {
  const appUrl = getEmailConfig()?.appUrl ?? "";
  await sendEmail({ to: [input.to], ...buildOtpCodeEmail(input, appUrl) });
  logger.info({ purpose: input.purpose }, "OTP email sent");
}
