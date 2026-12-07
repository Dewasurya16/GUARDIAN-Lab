import { NextResponse } from "next/server";
import { z } from "zod";
import { composeBriefingEmail } from "@/features/command-center/briefing-email";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { sendEmail } from "@/lib/email/client";
import { getEmailConfig } from "@/lib/email/config";
import { emailErrorJson, emailSendFailure, guardEmailRequest } from "@/lib/email/http";
import { maskEmail } from "@/lib/email/layout";
import { decodeReportPdf, PdfAttachmentSchema } from "@/lib/email/report-request";
import { createChildLogger } from "@/lib/logger";
import { SlidingWindowRateLimiter } from "@/lib/tools/web-rate-limiter";

export const runtime = "nodejs";

const sends = new SlidingWindowRateLimiter(3, 60_000);
const logger = createChildLogger({ route: "/api/dashboard/command/briefing/email" });
const BodySchema = z.object({
  days: z.union([z.literal(7), z.literal(14), z.literal(30)]).default(7),
  // The official summary PDF, built in the browser by the same code as the Unduh PDF button.
  pdf: PdfAttachmentSchema.optional(),
});

/** Emails the command center summary to the signed-in analyst, and nowhere else. */
export async function POST(request: Request) {
  const guard = await guardEmailRequest(request, sends, "Ringkasan baru saja dikirim.");
  if (guard.error) return guard.error;
  const { requestId, session } = guard;

  const body = BodySchema.safeParse(await request.json().catch(() => ({})));
  if (!body.success) {
    const message = body.error.issues[0]?.path[0] === "pdf" ? "Lampiran PDF ringkasan tidak valid." : "Rentang waktu harus 7, 14, atau 30 hari.";
    return emailErrorJson(requestId, 422, "VALIDATION_ERROR", message);
  }
  const { days, pdf } = body.data;
  const pdfBytes = pdf ? decodeReportPdf(pdf.contentBase64) : null;
  if (pdf && !pdfBytes) return emailErrorJson(requestId, 422, "VALIDATION_ERROR", "Lampiran bukan file PDF yang valid atau melebihi 5 MB.");

  let email: Awaited<ReturnType<typeof composeBriefingEmail>>;
  try {
    email = await composeBriefingEmail(days, "service", getEmailConfig()?.appUrl ?? "");
  } catch (error) {
    logger.warn({ requestId, err: error instanceof Error ? error.message : String(error) }, "Summary could not be built");
    return emailErrorJson(requestId, 503, "SUMMARY_UNAVAILABLE", "Data ringkasan sedang tidak bisa dibaca. Coba lagi sebentar.");
  }

  try {
    await sendEmail({
      to: [session.email],
      subject: email.subject,
      html: email.html,
      text: email.text,
      attachments: pdf && pdfBytes ? [{ filename: pdf.fileName, content: pdfBytes, contentType: "application/pdf" }] : undefined,
    });
  } catch (error) {
    return emailSendFailure(requestId, error, logger, "Ringkasan gagal dikirim ke email. Coba lagi beberapa saat lagi.");
  }

  try {
    await getSocWorkspaceRepository().appendAuditLog({
      actorId: session.userId, actorType: "user", action: "summary_sent_email", resourceType: "dashboard_summary", resourceId: `rks_${days}d`,
      dataClassification: "internal_sensitive", modelProvider: email.provider, modelName: email.modelName,
      metadata: { days, level: email.level, withAi: email.withAi, pdfBytes: pdfBytes?.length ?? 0 },
    });
  } catch { /* audit storage unavailable: the email was still delivered */ }

  return NextResponse.json({ requestId, data: { sent: true, withAi: email.withAi, to: maskEmail(session.email) } });
}
