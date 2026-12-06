import { NextResponse } from "next/server";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { sendEmail } from "@/lib/email/client";
import { getEmailConfig } from "@/lib/email/config";
import { emailErrorJson, emailSendFailure, guardEmailRequest } from "@/lib/email/http";
import { maskEmail, renderEmail } from "@/lib/email/layout";
import { decodeReport, EmailReportBodySchema, REPORT_KIND_POLICY } from "@/lib/email/report-request";
import { createChildLogger } from "@/lib/logger";
import { SlidingWindowRateLimiter } from "@/lib/tools/web-rate-limiter";

export const runtime = "nodejs";

const sends = new SlidingWindowRateLimiter(3, 60_000);
const logger = createChildLogger({ route: "/api/email/report" });

/** Emails a report the analyst just built to their own address, and nowhere else. */
export async function POST(request: Request) {
  const guard = await guardEmailRequest(request, sends, "Laporan baru saja dikirim.");
  if (guard.error) return guard.error;
  const { requestId, session } = guard;

  const body = EmailReportBodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return emailErrorJson(requestId, 422, "VALIDATION_ERROR", body.error.issues[0]?.message ?? "Data laporan tidak valid.");
  const { kind, format, fileName, contentBase64, confirmedSensitive } = body.data;
  const policy = REPORT_KIND_POLICY[kind];

  if (policy.sensitive && confirmedSensitive !== true) {
    return emailErrorJson(requestId, 428, "SENSITIVE_CONFIRMATION_REQUIRED", "Laporan ini memuat data internal. Konfirmasi dulu sebelum dikirim ke email.");
  }

  const attachment = decodeReport(format, contentBase64);
  if (!attachment) {
    const expected = format === "pdf" ? "file PDF" : "dokumen HTML statis";
    return emailErrorJson(requestId, 422, "VALIDATION_ERROR", `Lampiran bukan ${expected} yang valid atau melebihi 5 MB.`);
  }

  const sentAt = new Date().toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
  const openHint = format === "pdf"
    ? "File PDF terlampir."
    : "File HTML terlampir. Buka di browser, lalu pakai Cetak > Simpan sebagai PDF bila perlu.";
  const content = renderEmail({
    eyebrow: "Laporan Pemeriksaan",
    heading: `Laporan ${policy.label}`,
    preheader: `Laporan ${policy.label} dari GUARDIANS terlampir.`,
    badge: policy.sensitive ? { text: "Data internal", tone: "warn" } : { text: "Siap diteruskan ke tim", tone: "info" },
    blocks: [
      { text: `Halo ${session.fullName},` },
      { text: `Berikut laporan ${policy.label} yang Anda kirim dari GUARDIANS. ${openHint}` },
      {
        text: policy.sensitive
          ? "Laporan ini memuat data internal instansi. Simpan di penyimpanan instansi dan jangan teruskan ke pihak di luar tim."
          : "Laporan ini memuat data hasil pemeriksaan. Simpan di penyimpanan instansi.",
        tone: "muted",
      },
    ],
    facts: [
      { label: "Jenis laporan", value: policy.label },
      { label: "Lampiran", value: fileName },
      { label: "Dikirim", value: `${sentAt} WIB` },
    ],
    appUrl: getEmailConfig()?.appUrl,
  });

  try {
    await sendEmail({
      to: [session.email],
      subject: `[GUARDIANS] Laporan ${policy.label}: ${fileName}`,
      ...content,
      attachments: [{ filename: fileName, content: attachment }],
    });
  } catch (error) {
    return emailSendFailure(requestId, error, logger, "Laporan gagal dikirim ke email. Coba lagi beberapa saat lagi.");
  }

  try {
    await getSocWorkspaceRepository().appendAuditLog({
      actorId: session.userId, actorType: "user", action: "report_sent_email", resourceType: "report", resourceId: fileName,
      dataClassification: policy.classification,
      metadata: { kind, format, bytes: attachment.length, confirmedSensitive: policy.sensitive },
    });
  } catch { /* audit storage unavailable: the email was still delivered */ }

  return NextResponse.json({ requestId, data: { sent: true, to: maskEmail(session.email) } });
}
