import { z } from "zod";
import { getUsersRepository } from "@/features/users/repository";
import { checkUserChange, UserChangeSchema } from "@/features/users/rules";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { createChildLogger } from "@/lib/logger";
import { adminError, adminJson, guardAdminRequest } from "../../guard";

export const runtime = "nodejs";

const logger = createChildLogger({ route: "/api/admin/users/[id]" });
const IdSchema = z.string().uuid();

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const guard = await guardAdminRequest(request, { write: true, stepUp: true });
  if (guard.error) return guard.error;
  const { requestId, session } = guard;

  const id = IdSchema.safeParse((await context.params).id);
  if (!id.success) return adminError(requestId, 404, "USER_NOT_FOUND", "User tidak ditemukan.");
  const change = UserChangeSchema.safeParse(await request.json().catch(() => null));
  if (!change.success) return adminError(requestId, 422, "VALIDATION_ERROR", change.error.issues[0]?.message ?? "Perubahan tidak valid.");

  try {
    const repo = getUsersRepository();
    if (repo.readOnly) return adminError(requestId, 409, "SIMULATION_MODE", "Mode simulasi hanya bisa melihat daftar user.");

    const target = await repo.get(id.data);
    if (!target) return adminError(requestId, 404, "USER_NOT_FOUND", "User tidak ditemukan.");

    const verdict = checkUserChange({ actorId: session.userId, target, change: change.data, activeAdminCount: await repo.countActiveAdmins() });
    if (!verdict.ok) return adminError(requestId, verdict.status, verdict.code, verdict.message);

    const updated = await repo.update(target.id, change.data);
    if (!updated) return adminError(requestId, 404, "USER_NOT_FOUND", "User tidak ditemukan.");

    const audit = getSocWorkspaceRepository();
    const entries = [
      change.data.role !== undefined && change.data.role !== target.role
        ? { action: "user_role_changed", metadata: { from: target.role, to: updated.role } }
        : null,
      change.data.isActive !== undefined && change.data.isActive !== target.isActive
        ? { action: "user_status_changed", metadata: { from: target.isActive, to: updated.isActive } }
        : null,
    ].filter((entry) => entry !== null);
    for (const entry of entries) {
      await audit
        .appendAuditLog({
          actorId: session.userId, actorType: "user", action: entry.action, resourceType: "user_profile", resourceId: target.id,
          dataClassification: "internal_sensitive", metadata: entry.metadata,
        })
        .catch((error: unknown) => logger.warn({ requestId, err: error instanceof Error ? error.message : String(error) }, "Audit for user change failed"));
    }

    return adminJson(requestId, updated);
  } catch (error) {
    logger.error({ requestId, err: error instanceof Error ? error.message : String(error) }, "Failed to update user");
    return adminError(requestId, 500, "INTERNAL_ERROR", "Perubahan user gagal disimpan. Coba lagi.");
  }
}
