import { z } from "zod";
import type { DataClassification } from "@/lib/schemas/security";

export const MAX_REPORT_BYTES = 5 * 1024 * 1024;
const MAX_BASE64_LENGTH = Math.ceil(MAX_REPORT_BYTES / 3) * 4;

export const EmailableReportKindSchema = z.enum([
  "phishing",
  "qr",
  "web_security",
  "malware",
  "os_hardening",
  "identity",
  "data_breach",
]);
export type EmailableReportKind = z.infer<typeof EmailableReportKindSchema>;

export interface ReportKindPolicy {
  label: string;
  classification: DataClassification;
  /**
   * Sensitive reports hold internal host, file or personal data. They may still leave through the
   * third-party mail service, but only after the analyst confirms it, and the server checks that.
   */
  sensitive: boolean;
}

export const REPORT_KIND_POLICY: Record<EmailableReportKind, ReportKindPolicy> = {
  phishing: { label: "Analisis Phishing", classification: "public_ioc", sensitive: false },
  qr: { label: "Pemeriksaan QR", classification: "public_ioc", sensitive: false },
  web_security: { label: "Keamanan Web", classification: "public_ioc", sensitive: false },
  malware: { label: "Analisis Malware", classification: "internal_sensitive", sensitive: true },
  os_hardening: { label: "OS Hardening", classification: "internal_sensitive", sensitive: true },
  identity: { label: "Profil Identitas", classification: "internal_sensitive", sensitive: true },
  data_breach: { label: "Kebocoran Data", classification: "internal_sensitive", sensitive: true },
};

// Only PDF: every module has an official PDF report (src/lib/reports), the same file "Unduh PDF" saves.
export const ReportFormatSchema = z.literal("pdf");
export type ReportFormat = z.infer<typeof ReportFormatSchema>;

const FILE_NAME = /^[\w.-]{1,120}\.pdf$/i;

const ReportBase64Schema = z
  .string()
  .max(MAX_BASE64_LENGTH, "Laporan melebihi batas 5 MB.")
  .regex(/^[A-Za-z0-9+/]+={0,2}$/, "Isi laporan tidak valid.");

/** A PDF built in the browser to ride along with a server-composed email (the summary email). */
export const PdfAttachmentSchema = z.object({
  fileName: z.string().trim().regex(/^[\w.-]{1,120}\.pdf$/i, "Nama file laporan tidak valid."),
  contentBase64: ReportBase64Schema,
});

export const EmailReportBodySchema = z
  .object({
    kind: EmailableReportKindSchema,
    format: ReportFormatSchema,
    fileName: z.string().trim().regex(FILE_NAME, "Nama file laporan tidak valid."),
    contentBase64: ReportBase64Schema,
    confirmedSensitive: z.boolean().optional(),
  })
  .refine((body) => body.fileName.toLowerCase().endsWith(`.${body.format}`), {
    message: "Ekstensi file tidak cocok dengan format laporan.",
    path: ["fileName"],
  });
export type EmailReportBody = z.infer<typeof EmailReportBodySchema>;

/** Decodes and checks the magic bytes, so the attachment really is a PDF whatever the file name says. */
export function decodeReportPdf(pdfBase64: string): Buffer | null {
  const bytes = Buffer.from(pdfBase64, "base64");
  if (bytes.length === 0 || bytes.length > MAX_REPORT_BYTES) return null;
  return bytes.subarray(0, 5).toString("latin1") === "%PDF-" ? bytes : null;
}
