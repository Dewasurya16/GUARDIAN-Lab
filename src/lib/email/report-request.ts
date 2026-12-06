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

export const ReportFormatSchema = z.enum(["pdf", "html"]);
export type ReportFormat = z.infer<typeof ReportFormatSchema>;

const FILE_NAME = /^[\w.-]{1,120}\.(pdf|html)$/i;

export const EmailReportBodySchema = z
  .object({
    kind: EmailableReportKindSchema,
    format: ReportFormatSchema,
    fileName: z.string().trim().regex(FILE_NAME, "Nama file laporan tidak valid."),
    contentBase64: z
      .string()
      .max(MAX_BASE64_LENGTH, "Laporan melebihi batas 5 MB.")
      .regex(/^[A-Za-z0-9+/]+={0,2}$/, "Isi laporan tidak valid."),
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

/**
 * Accepts only a static HTML document. The snapshot builder strips scripts before sending, so any
 * script, inline handler or javascript: URL here means the body was not built by that code path.
 */
export function decodeReportHtml(htmlBase64: string): Buffer | null {
  const bytes = Buffer.from(htmlBase64, "base64");
  if (bytes.length === 0 || bytes.length > MAX_REPORT_BYTES) return null;
  const text = bytes.toString("utf8");
  if (!/^\s*<!doctype html>/i.test(text)) return null;
  // Matched inside tags only, so report text that merely mentions "javascript:" stays acceptable.
  if (/<script\b|<[^>]*\son[a-z]+\s*=|<[^>]*(?:href|src)\s*=\s*["']?\s*javascript:/i.test(text)) return null;
  return bytes;
}

export function decodeReport(format: ReportFormat, contentBase64: string): Buffer | null {
  return format === "pdf" ? decodeReportPdf(contentBase64) : decodeReportHtml(contentBase64);
}
