import { z } from "zod";
import { createSupabaseRecoveryStore } from "@/features/auth-mfa/supabase-recovery-store";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { getUsersRepository } from "@/features/users/repository";
import { sendSecurityAlertEmail } from "@/lib/email/security-alert";
import { createChildLogger } from "@/lib/logger";
import { adminMfaResetRateLimiter } from "@/lib/auth/shared-rate-limiter";
import { adminError, adminJson, guardAdminRequest } from "../../../guard";

export const runtime = "nodejs";

const logger = createChildLogger({ route: "/api/admin/users/[id]/mfa" });
const IdSchema = z.string().uuid();

type RouteContext = { params: Promise<{ id: string }> };

/**
 * Last resort for a user who lost the phone and the mailbox. Removing a verified factor also ends every
 * session of that user, and the next login asks for a new authenticator.
 */
export async function DELETE(request: Request, context: RouteContext) {
  const guard = await guardAdminRequest(request, { write: true, stepUp: true });
  if (guard.error) return guard.error;
  const { requestId, session } = guard;

  const id = IdSchema.safeParse((await context.params).id);
  if (!id.success) return adminError(requestId, 404, "USER_NOT_FOUND", "User tidak ditemukan.");
  // An admin who resets their own factor from an aal2 session would skip the email check entirely.
  if (id.data === session.userId) {
    return adminError(requestId, 409, "SELF_RESET", "Authenticator akun sendiri tidak bisa direset di sini. Pakai kode cadangan, atau minta admin lain mereset.");
  }
  if (!(await adminMfaResetRateLimiter.check(session.userId)).allowed) {
    return adminError(requestId, 429, "RATE_LIMITED", "Terlalu banyak permintaan reset. Tunggu satu menit.");
  }

  try {
    const repo = getUsersRepository();
    if (repo.readOnly) return adminError(requestId, 409, "SIMULATION_MODE", "Mode simulasi tidak memakai authenticator.");
    const target = await repo.get(id.data);
    if (!target) return adminError(requestId, 404, "USER_NOT_FOUND", "User tidak ditemukan.");

    const removed = await repo.resetAuthenticators(target.id);
    // The reset already did what the email recovery was waiting to do; a leftover request would only confuse.
    const recoveryCancelled = await createSupabaseRecoveryStore()
      .cancelPending(target.id)
      .catch((error: unknown) => {
        logger.warn({ requestId, err: error instanceof Error ? error.message : String(error) }, "Pending recovery not cancelled after MFA reset");
        return false;
      });

    const audit = getSocWorkspaceRepository();
    const auditFailed = (error: unknown) =>
      logger.warn({ requestId, err: error instanceof Error ? error.message : String(error) }, "Audit for MFA reset failed");
    await audit
      .appendAuditLog({
        actorId: session.userId, actorType: "user", action: "mfa_unenrolled", resourceType: "user_profile", resourceId: target.id,
        dataClassification: "internal_sensitive", metadata: { reason: "admin_reset", removed },
      })
      .catch(auditFailed);
    if (recoveryCancelled) {
      await audit
        .appendAuditLog({
          actorId: session.userId, actorType: "user", action: "mfa_recovery_cancelled", resourceType: "user_profile", resourceId: target.id,
          dataClassification: "internal_sensitive", metadata: { reason: "admin_reset" },
        })
        .catch(auditFailed);
    }

    if (removed > 0) await sendSecurityAlertEmail({ to: target.email, kind: "authenticator_reset_by_admin", userId: target.id });

    return adminJson(requestId, { removed });
  } catch (error) {
    logger.error({ requestId, err: error instanceof Error ? error.message : String(error) }, "Failed to reset authenticator");
    return adminError(requestId, 502, "MFA_RESET_FAILED", "Authenticator belum bisa direset. Coba lagi sebentar lagi.");
  }
}
