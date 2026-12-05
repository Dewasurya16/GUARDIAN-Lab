import crypto from "node:crypto";
import { z } from "zod";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { checkAnalyst, errorResponse } from "../access";

export const runtime = "nodejs";

/** Records that an analyst opened the printable Data Breach report. The report itself stays in the browser. */

const count = z.number().int().min(0).max(1_000_000);
const ExportSchema = z.object({
  reportId: z.string().regex(/^DB-\d{8}-\d{4}-[0-9A-F]{4}$/),
  domain: z.string().trim().min(1).max(253),
  demo: z.boolean(),
  counts: z.object({ kritis: count, tinggi: count, sedang: count, rendah: count }),
});

export async function POST(request: Request) {
  const requestId = `req_${crypto.randomUUID()}`;
  const access = await checkAnalyst(request, requestId);
  if ("response" in access) return access.response;
  let raw: unknown;
  try { raw = await request.json(); } catch { return errorResponse(422, "VALIDATION_ERROR", "Data harus berupa JSON yang valid.", requestId); }
  const parsed = ExportSchema.safeParse(raw);
  if (!parsed.success) return errorResponse(422, "VALIDATION_ERROR", "Data laporan tidak valid.", requestId);
  try {
    await getSocWorkspaceRepository().appendAuditLog({
      actorId: access.session.userId, actorType: "user", action: "data_breach_report_exported", resourceType: "breach_domain",
      resourceId: parsed.data.domain, dataClassification: "internal_sensitive", modelProvider: "deterministic", modelName: "data-breach-v1",
      metadata: { actorRole: access.session.role, reportId: parsed.data.reportId, demo: parsed.data.demo, counts: parsed.data.counts },
    });
  } catch {
    return errorResponse(503, "AUDIT_UNAVAILABLE", "Audit ekspor belum tersimpan. Hubungi Admin SOC.", requestId);
  }
  return new Response(null, { status: 204 });
}
