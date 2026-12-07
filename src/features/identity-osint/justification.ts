import { z } from "zod";

/**
 * Basis for every identity OSINT search (review finding T1, UU PDP Pasal 20): the case or assignment letter it
 * serves and its purpose. The legal basis itself is set for the institution (DPIA / record of processing); each
 * search records which case it belongs to. Client-safe: used by the web form, the API, Telegram and MCP.
 */
export const CASE_REF_MIN = 3;
export const CASE_REF_MAX = 100;
export const PURPOSE_MIN = 10;
export const PURPOSE_MAX = 300;

export const JUSTIFICATION_REQUIRED_MESSAGE =
  "Isi nomor kasus atau surat tugas dan tujuan pencarian sebelum menelusuri identitas.";

const oneLine = (value: string) => !/[\u0000-\u001f\u007f]/.test(value);

export const CaseRefSchema = z
  .string({ required_error: JUSTIFICATION_REQUIRED_MESSAGE, invalid_type_error: JUSTIFICATION_REQUIRED_MESSAGE })
  .trim()
  .min(CASE_REF_MIN, `Nomor kasus / surat tugas minimal ${CASE_REF_MIN} karakter.`)
  .max(CASE_REF_MAX, `Nomor kasus / surat tugas maksimal ${CASE_REF_MAX} karakter.`)
  .refine(oneLine, "Nomor kasus / surat tugas harus satu baris tanpa karakter kontrol.");

export const PurposeSchema = z
  .string({ required_error: JUSTIFICATION_REQUIRED_MESSAGE, invalid_type_error: JUSTIFICATION_REQUIRED_MESSAGE })
  .trim()
  .min(PURPOSE_MIN, `Tujuan pencarian minimal ${PURPOSE_MIN} karakter; jelaskan untuk apa data ini dicari.`)
  .max(PURPOSE_MAX, `Tujuan pencarian maksimal ${PURPOSE_MAX} karakter.`)
  .refine(oneLine, "Tujuan pencarian harus satu baris tanpa karakter kontrol.");

export const IdentityJustificationSchema = z.object({ caseRef: CaseRefSchema, purpose: PurposeSchema });
export type IdentityJustification = z.infer<typeof IdentityJustificationSchema>;

export type JustificationResult = { ok: true; value: IdentityJustification } | { ok: false; message: string };

/** The first problem in Indonesian, or the cleaned basis. A missing basis gets one message naming both fields. */
export function parseJustification(value: unknown): JustificationResult {
  if (!value || typeof value !== "object") return { ok: false, message: JUSTIFICATION_REQUIRED_MESSAGE };
  const parsed = IdentityJustificationSchema.safeParse(value);
  if (parsed.success) return { ok: true, value: parsed.data };
  return { ok: false, message: parsed.error.issues[0]?.message ?? JUSTIFICATION_REQUIRED_MESSAGE };
}
