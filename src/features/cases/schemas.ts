import { z } from "zod";
import { CASE_STATUSES, requiresNote, type CaseStatus } from "./types";

const CaseStatusSchema = z.enum(CASE_STATUSES as [CaseStatus, ...CaseStatus[]]);

export const CaseIdSchema = z.string().uuid();

export const CaseListQuerySchema = z.object({
  status: CaseStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const CreateCaseBodySchema = z.object({
  scanJobId: z.string().uuid("ID scan tidak valid."),
});

export const UpdateCaseBodySchema = z
  .object({
    status: CaseStatusSchema,
    note: z.string().trim().max(500, "Catatan maksimal 500 karakter.").nullish(),
  })
  .superRefine((body, ctx) => {
    if (requiresNote(body.status) && (body.note ?? "").length < 3) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["note"], message: "Tulis catatan penutupan minimal 3 karakter." });
    }
  });
