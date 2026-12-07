import { loadVerifiedSession, type VerifiedSession } from "@/lib/auth/assurance";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { sendSecurityAlertEmail } from "@/lib/email/security-alert";
import { createChildLogger } from "@/lib/logger";
import { MfaNotEnabledError, classifyMfaError } from "./mfa-errors";
import type { MfaPort, MfaUser } from "./mfa-service";

const logger = createChildLogger({ component: "mfa" });

function failure(step: string, error: { code?: string | null; message?: string }): Error {
  if (classifyMfaError(error) === "not_enabled") return new MfaNotEnabledError();
  return new Error(`MFA ${step} failed: ${error.code ?? error.message ?? "unknown"}`);
}

/**
 * The analyst's own session for everything that reads or raises it (assurance, factors, enrol, verify),
 * so the aal2 tokens from a successful verify land in this request's cookies. The service role is used
 * only to remove factors and to write the audit log.
 */
/** `device` is set by API routes; pages that only read factors leave it out, and their alerts carry no request rows. */
export async function createSupabaseMfaPort(context: { ipAddress: string | null; device?: string }): Promise<MfaPort> {
  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();
  let cachedSession: Promise<VerifiedSession> | null = null;
  let cachedUser: Promise<MfaUser | null> | null = null;

  // One server-checked read per request: the user, the aal claim and the factor list all come from it.
  function verifiedSession() {
    cachedSession ??= loadVerifiedSession(supabase.auth);
    return cachedSession;
  }

  async function loadUser() {
    const session = await verifiedSession();
    if (session.kind === "unavailable") throw new Error("MFA session check failed: auth server unreachable");
    if (session.kind !== "signed_in" || !session.user.email) return null;
    const { data: profile, error: profileError } = await supabase
      .from("user_profiles")
      .select("is_active, full_name, role")
      .eq("id", session.user.id)
      .maybeSingle();
    if (profileError) throw new Error(`Profile lookup failed: ${profileError.code ?? profileError.message}`);
    if (!profile?.is_active) return null;
    return { id: session.user.id, email: session.user.email, fullName: profile.full_name || session.user.email, role: profile.role };
  }

  return {
    getUser() {
      cachedUser ??= loadUser();
      return cachedUser;
    },

    async getAssurance() {
      const session = await verifiedSession();
      if (session.kind !== "signed_in") throw new Error(`MFA assurance failed: ${session.kind}`);
      return session.levels;
    },

    async listFactors() {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) throw failure("list", error);
      return data.all.map((factor) => ({ id: factor.id, factorType: factor.factor_type, status: factor.status, createdAt: factor.created_at }));
    },

    async enrollTotp(input) {
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: input.friendlyName,
        issuer: input.issuer,
      });
      if (error || !data) throw failure("enroll", error ?? {});
      return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
    },

    async challengeAndVerify(factorId, code) {
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
      if (!error) return true;
      if (classifyMfaError(error) === "wrong_code") return false;
      throw failure("verify", error);
    },

    async adminDeleteFactor(userId, factorId) {
      const { error } = await admin.auth.admin.mfa.deleteFactor({ id: factorId, userId });
      if (error) throw failure("delete", error);
    },

    securityAlert(event) {
      const request = context.device ? { ipAddress: context.ipAddress, device: context.device } : undefined;
      return sendSecurityAlertEmail({ to: event.email, kind: event.kind, userId: event.userId, context: request, action: event.action });
    },

    async audit(entry) {
      const { error } = await admin.from("audit_logs").insert({
        actor_id: entry.userId,
        actor_type: "user",
        action: entry.action,
        resource_type: "auth_factor",
        resource_id: entry.metadata?.factorId ?? entry.userId,
        data_classification: "internal_sensitive",
        metadata: entry.metadata ?? {},
        ip_address: context.ipAddress,
      });
      if (error) logger.warn({ auditErrorCode: error.code, action: entry.action }, "Audit log insert failed");
    },
  };
}
