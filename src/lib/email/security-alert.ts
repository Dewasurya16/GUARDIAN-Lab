import { clientContextFacts, type ClientContext } from "@/lib/http/client-context";
import { createChildLogger } from "@/lib/logger";
import { sendEmail } from "./client";
import { getEmailConfig } from "./config";
import { renderEmail, type EmailTone, type RenderedEmail } from "./layout";

const logger = createChildLogger({ component: "security-alert-email" });

export type SecurityAlertKind =
  | "authenticator_added"
  | "authenticator_recovered"
  | "authenticator_reset_by_admin"
  | "authenticator_replaced"
  | "recovery_scheduled"
  | "recovery_cancelled"
  | "totp_failures"
  | "backup_code_used"
  | "backup_codes_generated"
  | "registration_attempt";

const NOT_YOU =
  "Bukan Anda? Seseorang mungkin sudah mengetahui kata sandi atau email Anda. Segera ganti kata sandi dan hubungi admin SOC agar akun dikunci.";

/** followUp replaces NOT_YOU where that advice would be wrong. */
const COPY: Record<SecurityAlertKind, { heading: string; body: string; tone: EmailTone; followUp?: string }> = {
  authenticator_added: {
    heading: "Authenticator baru dipasang",
    body: "Sebuah aplikasi authenticator baru saja dihubungkan ke akun GUARDIANS Anda. Mulai sekarang, kode dari aplikasi itu diminta setiap kali masuk.",
    tone: "info",
  },
  authenticator_recovered: {
    heading: "Authenticator dihapus lewat pemulihan email",
    body: "Kode pemulihan dari email dipakai untuk menghapus authenticator lama dari akun Anda. Kode di HP lama tidak berlaku lagi.",
    tone: "warn",
  },
  authenticator_reset_by_admin: {
    heading: "Authenticator direset oleh admin",
    body: "Admin SOC menghapus authenticator dari akun Anda dan mengakhiri semua sesi aktif. Saat masuk lagi, Anda diminta memindai kode QR baru.",
    tone: "warn",
  },
  authenticator_replaced: {
    heading: "Authenticator dipindah ke HP baru",
    body: "Authenticator akun Anda diganti dengan yang baru. Kode di HP lama tidak berlaku lagi, dan semua sesi lama diakhiri.",
    tone: "info",
  },
  recovery_scheduled: {
    heading: "Pemulihan authenticator dijadwalkan",
    body: "Kode pemulihan dari email baru saja dimasukkan untuk akun Anda. Authenticator Anda akan dihapus 24 jam lagi, kecuali dibatalkan. Jika Anda sendiri yang meminta, tidak perlu melakukan apa pun.",
    tone: "warn",
  },
  recovery_cancelled: {
    heading: "Pemulihan authenticator dibatalkan",
    body: "Permintaan pemulihan authenticator untuk akun Anda dibatalkan. Authenticator Anda tetap aktif seperti biasa.",
    tone: "info",
  },
  totp_failures: {
    heading: "Kode authenticator salah berkali-kali",
    body: "Kata sandi akun Anda dimasukkan dengan benar, tetapi kode authenticator salah beberapa kali berturut-turut. Ini tanda kata sandi Anda mungkin sudah diketahui orang lain.",
    tone: "danger",
  },
  backup_code_used: {
    heading: "Kode cadangan dipakai",
    body: "Satu kode cadangan dipakai untuk masuk ke akun Anda. Authenticator lama dihapus, dan authenticator baru perlu dipasang.",
    tone: "warn",
  },
  backup_codes_generated: {
    heading: "Kode cadangan baru dibuat",
    body: "Satu set kode cadangan baru dibuat untuk akun Anda. Semua kode cadangan lama tidak berlaku lagi.",
    tone: "info",
  },
  registration_attempt: {
    heading: "Ada yang mencoba mendaftar dengan email Anda",
    body: "Seseorang mencoba membuat akun GUARDIANS baru memakai alamat email ini, padahal akun Anda sudah terdaftar. Tidak ada akun baru yang dibuat dan akun Anda tidak berubah.",
    tone: "info",
    // Registering needs only the address, so this says nothing about the password.
    followUp:
      "Jika itu Anda, akun Anda sudah ada: langsung masuk, atau pakai Lupa Kata Sandi di halaman masuk. Jika bukan Anda, abaikan email ini. Tanpa kata sandi dan kode authenticator Anda, akun ini tetap aman.",
  },
};

export function buildSecurityAlertEmail(
  input: { kind: SecurityAlertKind; at: Date; context?: ClientContext; action?: { label: string; url: string } },
  appUrl: string,
): RenderedEmail & { subject: string } {
  const copy = COPY[input.kind];
  const at = input.at.toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
  const content = renderEmail({
    eyebrow: "Peringatan Keamanan",
    heading: copy.heading,
    preheader: `${copy.heading} pada ${at} WIB.`,
    badge: { text: "Perubahan keamanan akun", tone: copy.tone },
    blocks: [
      { text: copy.body },
      { text: copy.followUp ?? NOT_YOU, tone: "strong" },
    ],
    facts: [{ label: "Waktu", value: `${at} WIB` }, ...(input.context ? clientContextFacts(input.context) : [])],
    action: input.action ?? (appUrl ? { label: "Buka GUARDIANS", url: `${appUrl}/login` } : undefined),
    appUrl,
    footer: "Email ini dikirim setiap kali pengaturan keamanan akun berubah. GUARDIANS tidak pernah meminta kode atau kata sandi lewat email.",
  });
  return { subject: `[GUARDIANS] Peringatan keamanan: ${copy.heading.toLowerCase()}`, ...content };
}

/**
 * Never throws: the change it reports has already happened, and a failed notice must not turn that into an error.
 */
export async function sendSecurityAlertEmail(input: {
  to: string;
  kind: SecurityAlertKind;
  userId: string;
  at?: Date;
  context?: ClientContext;
  action?: { label: string; url: string };
}): Promise<void> {
  try {
    const config = getEmailConfig();
    if (!config) return;
    await sendEmail({ to: [input.to], ...buildSecurityAlertEmail({ kind: input.kind, at: input.at ?? new Date(), context: input.context, action: input.action }, config.appUrl) });
    logger.info({ userId: input.userId, kind: input.kind }, "Security alert email sent");
  } catch (error) {
    logger.warn({ userId: input.userId, kind: input.kind, err: error instanceof Error ? error.message : String(error) }, "Security alert email failed");
  }
}
