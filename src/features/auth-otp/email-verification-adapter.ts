import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { sendOtpCodeEmail } from "@/lib/email/otp-code";
import { sendWelcomeEmail } from "@/lib/email/welcome";
import { createChildLogger } from "@/lib/logger";
import { getOtpConfig } from "./config";
import type { EmailVerificationDeps } from "./email-verification";
import { createSupabaseOtpStore } from "./supabase-store";

const logger = createChildLogger({ component: "email-verification" });

/** Service role throughout: the caller has no session yet, so nothing here can run under RLS. */
export function createEmailVerificationDeps(): EmailVerificationDeps {
  const admin = createSupabaseAdminClient();

  return {
    otp: { store: createSupabaseOtpStore(), pepper: getOtpConfig().pepper },
    ports: {
      async findAccount(email) {
        const { data: profile, error } = await admin
          .from("user_profiles")
          .select("id, email, full_name, department, role")
          .eq("email", email)
          .maybeSingle();
        if (error) throw new Error(`Profile lookup failed: ${error.code ?? error.message}`);
        if (!profile) return null;

        const { data, error: userError } = await admin.auth.admin.getUserById(profile.id);
        if (userError || !data.user) throw new Error(`Auth user lookup failed: ${userError?.code ?? "missing_user"}`);

        return {
          userId: profile.id,
          email: profile.email,
          fullName: profile.full_name,
          department: profile.department,
          role: profile.role,
          emailConfirmed: Boolean(data.user.email_confirmed_at),
        };
      },

      async markEmailConfirmed(userId) {
        const { error } = await admin.auth.admin.updateUserById(userId, { email_confirm: true });
        if (error) throw new Error(`Email confirm failed: ${error.code ?? error.message}`);
      },

      async sendCode(input) {
        await sendOtpCodeEmail({ ...input, purpose: "email_verify" });
      },

      async audit(entry) {
        const { error } = await admin.from("audit_logs").insert({
          actor_id: entry.userId,
          actor_type: "user",
          action: entry.action,
          resource_type: "user_profile",
          resource_id: entry.userId,
          data_classification: "internal_sensitive",
          metadata: { purpose: "email_verify" },
          ip_address: entry.ipAddress,
        });
        if (error) logger.warn({ auditErrorCode: error.code, action: entry.action }, "Audit log insert failed");
      },

      async sendWelcome(account) {
        await sendWelcomeEmail({
          id: account.userId,
          email: account.email,
          fullName: account.fullName,
          department: account.department,
          role: account.role,
        });
      },
    },
  };
}
