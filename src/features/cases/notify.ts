import type { ScanSeverity } from "@/features/scan-history/summarize";
import { sendEmail } from "@/lib/email/client";
import { getEmailConfig } from "@/lib/email/config";
import { renderEmail } from "@/lib/email/layout";
import { caseRecipientEmails } from "@/lib/email/recipients";
import { createChildLogger } from "@/lib/logger";
import type { SecurityModule } from "@/lib/schemas/security";

const logger = createChildLogger({ component: "case-notify" });

export interface CaseNotice {
  kind: "created" | "escalated";
  caseId: string;
  code: string;
  severity: ScanSeverity;
  sourceModule: SecurityModule;
  /** The analyst whose scan triggered the alert; null when the system filed it. */
  ownerId: string | null;
}

export type CaseNotifier = (notice: CaseNotice) => Promise<void>;

const SEVERITY_TEXT: Record<ScanSeverity, string> = { critical: "KRITIS", high: "TINGGI", medium: "SEDANG", low: "RENDAH" };

const MODULE_TEXT: Record<SecurityModule, string> = {
  osint_phishing: "Phishing & Email",
  malware_scan: "Malware",
  web_security: "Web Security",
  os_hardening: "OS Hardening",
  network_anomaly: "Anomali Jaringan",
};

export function shouldNotify(severity: ScanSeverity): boolean {
  return severity === "high" || severity === "critical";
}

/**
 * Builds the alert. It leaves out the case title and indicator on purpose (spec E2): those can hold
 * internal hostnames or victim details, and the message passes through a third-party mail service.
 */
export function buildCaseEmail(notice: CaseNotice, appUrl: string) {
  const level = SEVERITY_TEXT[notice.severity];
  const at = new Date().toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
  const subject = notice.kind === "created"
    ? `[GUARDIANS] Kasus ${level} baru: ${notice.code}`
    : `[GUARDIANS] Kasus ${notice.code} naik ke ${level}`;
  const lead = notice.kind === "created"
    ? `Kasus ${notice.code} dibuka dengan tingkat bahaya ${level}.`
    : `Kasus ${notice.code} naik ke tingkat bahaya ${level} karena ada temuan baru.`;
  const content = renderEmail({
    eyebrow: "Notifikasi Kasus",
    heading: notice.kind === "created" ? `Kasus ${level} baru dibuka` : `Kasus naik ke ${level}`,
    badge: { text: `Tingkat bahaya ${level}`, tone: notice.severity === "critical" || notice.severity === "high" ? "danger" : "warn" },
    blocks: [
      { text: lead },
      { text: "Rincian indikator sengaja tidak dicantumkan di email. Masuk ke GUARDIANS untuk melihat dan menindaklanjuti.", tone: "muted" },
    ],
    facts: [
      { label: "Kode kasus", value: notice.code },
      { label: "Tingkat bahaya", value: level },
      { label: "Sumber temuan", value: MODULE_TEXT[notice.sourceModule] },
      { label: "Waktu", value: `${at} WIB` },
    ],
    action: { label: "Buka Kasus", url: `${appUrl}/dashboard/kasus/${encodeURIComponent(notice.caseId)}` },
    appUrl,
  });
  return { subject, ...content };
}

/** Never throws: a failed alert must not fail the scan or the filing that triggered it (spec E3). */
export const notifyCaseEvent: CaseNotifier = async (notice) => {
  try {
    const config = getEmailConfig();
    if (!config || !shouldNotify(notice.severity)) return;
    const recipients = await caseRecipientEmails(notice.ownerId);
    if (recipients.length === 0) {
      logger.warn({ caseId: notice.caseId }, "No active analyst to notify about the case");
      return;
    }
    await sendEmail({ to: recipients, ...buildCaseEmail(notice, config.appUrl) });
    logger.info({ caseId: notice.caseId, kind: notice.kind, recipients: recipients.length }, "Case email sent");
  } catch (error) {
    logger.warn({ caseId: notice.caseId, err: error instanceof Error ? error.message : String(error) }, "Case email failed");
  }
};
