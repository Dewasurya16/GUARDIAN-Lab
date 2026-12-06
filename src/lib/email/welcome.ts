import type { AnalystRole } from "@/lib/db/database.types";
import { createChildLogger } from "@/lib/logger";
import { sendEmail } from "./client";
import { getEmailConfig } from "./config";
import { renderEmail } from "./layout";

const logger = createChildLogger({ component: "welcome-email" });

const ROLE_LABEL: Record<AnalystRole, string> = {
  soc_analyst: "Analis SOC",
  admin: "Admin SOC",
};

export interface NewAnalyst {
  id: string;
  email: string;
  fullName: string;
  department: string;
  role: AnalystRole;
}

export function buildWelcomeEmail(analyst: NewAnalyst, appUrl: string, now = new Date()) {
  const firstName = analyst.fullName.trim().split(/\s+/)[0] || "Analis";
  const createdAt = now.toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
  const content = renderEmail({
    eyebrow: "Akun Baru",
    heading: `Selamat datang di GUARDIANS, ${firstName}`,
    preheader: "Akun analis Anda sudah aktif. Masuk untuk mulai memakai modul pemeriksaan.",
    badge: { text: "Akun aktif", tone: "safe" },
    blocks: [
      { text: "Akun analis Anda sudah aktif. Setelah masuk, Anda bisa menjalankan pemeriksaan phishing, malware, keamanan web, dan modul lain, lalu memantau hasilnya di Command Center." },
    ],
    facts: [
      { label: "Nama", value: analyst.fullName },
      { label: "Email", value: analyst.email },
      { label: "Unit", value: analyst.department },
      { label: "Peran", value: ROLE_LABEL[analyst.role] },
      { label: "Dibuat", value: `${createdAt} WIB` },
    ],
    action: { label: "Masuk ke GUARDIANS", url: `${appUrl}/login` },
    appUrl,
    footer:
      "Tidak merasa mendaftar? Segera beri tahu admin SOC agar akun ini dinonaktifkan. GUARDIANS tidak pernah meminta atau mengirim kata sandi lewat email.",
  });
  return { subject: `[GUARDIANS] Selamat datang, akun analis Anda sudah aktif`, ...content };
}

/**
 * Greets a newly registered analyst. Never throws: a failed welcome must not turn a successful
 * registration into an error, and the address was already validated by the register route.
 */
export async function sendWelcomeEmail(analyst: NewAnalyst): Promise<void> {
  try {
    const config = getEmailConfig();
    if (!config) return;
    await sendEmail({ to: [analyst.email], ...buildWelcomeEmail(analyst, config.appUrl) });
    logger.info({ userId: analyst.id }, "Welcome email sent");
  } catch (error) {
    logger.warn({ userId: analyst.id, err: error instanceof Error ? error.message : String(error) }, "Welcome email failed");
  }
}
