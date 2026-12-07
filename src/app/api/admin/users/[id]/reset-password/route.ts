import { z } from "zod";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { getUsersRepository } from "@/features/users/repository";
import { getEmailConfig } from "@/lib/email/config";
import { maskEmail } from "@/lib/email/layout";
import { createChildLogger } from "@/lib/logger";
import { SlidingWindowRateLimiter } from "@/lib/tools/web-rate-limiter";
import { adminError, adminJson, guardAdminRequest } from "../../../guard";

export const runtime = "nodejs";

const logger = createChildLogger({ route: "/api/admin/users/[id]/reset-password" });
const IdSchema = z.string().uuid();
// Per admin: Supabase also rate-limits recovery emails, this keeps a stuck button from hitting that.
const resets = new SlidingWindowRateLimiter(5, 60_000);

type RouteContext = { params: Promise<{ id: string }> };

/** Sends the user a link to set a new password. The admin never sees or chooses the password. */
export async function POST(request: Request, context: RouteContext) {
  const guard = await guardAdminRequest(request, { write: true, stepUp: true });
  if (guard.error) return guard.error;
  const { requestId, session } = guard;

  const id = IdSchema.safeParse((await context.params).id);
  if (!id.success) return adminError(requestId, 404, "USER_NOT_FOUND", "User tidak ditemukan.");
  if (!resets.check(session.userId).allowed) {
    return adminError(requestId, 429, "RATE_LIMITED", "Terlalu banyak permintaan reset. Tunggu satu menit.");
  }

  try {
    const repo = getUsersRepository();
    if (repo.readOnly) return adminError(requestId, 409, "SIMULATION_MODE", "Mode simulasi tidak punya kotak masuk untuk dikirimi email.");
    const target = await repo.get(id.data);
    if (!target) return adminError(requestId, 404, "USER_NOT_FOUND", "User tidak ditemukan.");
    if (!target.isActive) return adminError(requestId, 409, "USER_INACTIVE", "Aktifkan akun ini dulu sebelum mengirim reset kata sandi.");

    const appUrl = getEmailConfig()?.appUrl ?? new URL(request.url).origin;
    await repo.sendPasswordReset(target.email, `${appUrl}/login/atur-sandi`);

    await getSocWorkspaceRepository()
      .appendAuditLog({
        actorId: session.userId, actorType: "user", action: "user_password_reset_sent", resourceType: "user_profile", resourceId: target.id,
        dataClassification: "internal_sensitive", metadata: {},
      })
      .catch((error: unknown) => logger.warn({ requestId, err: error instanceof Error ? error.message : String(error) }, "Audit for reset failed"));

    return adminJson(requestId, { sent: true, to: maskEmail(target.email) });
  } catch (error) {
    logger.error({ requestId, err: error instanceof Error ? error.message : String(error) }, "Failed to send password reset");
    return adminError(requestId, 502, "RESET_FAILED", "Email reset kata sandi gagal dikirim. Pastikan SMTP Supabase sudah diatur, lalu coba lagi.");
  }
}
