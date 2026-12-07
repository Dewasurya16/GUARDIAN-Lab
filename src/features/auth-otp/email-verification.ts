import type { AnalystRole } from "@/lib/db/database.types";
import type { OtpVerification } from "./otp-code";
import { issueOtp, verifyOtp, type OtpDeps } from "./service";

export type VerificationMode = "required" | "skipped_dev" | "unavailable";

/**
 * Production never creates an account it cannot verify. Outside production a laptop without
 * Resend keeps the old instant sign-up, the same allowance the simulation mode makes.
 */
export function emailVerificationPolicy(input: { emailConfigured: boolean; nodeEnv: string | undefined }): VerificationMode {
  if (input.emailConfigured) return "required";
  return input.nodeEnv === "production" ? "unavailable" : "skipped_dev";
}

export interface VerificationAccount {
  userId: string;
  email: string;
  fullName: string;
  department: string;
  role: AnalystRole;
  emailConfirmed: boolean;
}

export interface EmailVerificationPorts {
  findAccount(email: string): Promise<VerificationAccount | null>;
  markEmailConfirmed(userId: string): Promise<void>;
  sendCode(input: { to: string; code: string; expiresAt: Date }): Promise<void>;
  audit(entry: { action: "email_verification_sent" | "email_verified"; userId: string; ipAddress: string | null }): Promise<void>;
  sendWelcome(account: VerificationAccount): Promise<void>;
}

export interface EmailVerificationDeps {
  otp: OtpDeps;
  ports: EmailVerificationPorts;
}

export async function sendVerificationCodeTo(
  deps: EmailVerificationDeps,
  account: VerificationAccount,
  ipAddress: string | null,
): Promise<"sent" | "cooldown" | "send_failed"> {
  const issued = await issueOtp(deps.otp, { userId: account.userId, purpose: "email_verify", ipAddress });
  if (!issued.ok) return "cooldown";

  try {
    await deps.ports.sendCode({ to: account.email, code: issued.code, expiresAt: issued.expiresAt });
  } catch {
    return "send_failed";
  }
  await deps.ports.audit({ action: "email_verification_sent", userId: account.userId, ipAddress }).catch(() => undefined);
  return "sent";
}

/**
 * Unknown, already verified and cooling-down addresses all answer "sent", so this endpoint cannot
 * be used to list registered emails. Only a real outage of the email service is reported.
 */
export async function requestEmailVerificationCode(
  deps: EmailVerificationDeps,
  input: { email: string; ipAddress: string | null },
): Promise<"sent" | "send_failed"> {
  const account = await deps.ports.findAccount(input.email);
  if (!account || account.emailConfirmed) return "sent";
  return (await sendVerificationCodeTo(deps, account, input.ipAddress)) === "send_failed" ? "send_failed" : "sent";
}

export type EmailVerificationOutcome =
  | { outcome: "verified" }
  | { outcome: "already_verified" }
  | { outcome: "malformed" }
  | Exclude<OtpVerification, { outcome: "valid" }>;

export async function confirmEmailVerification(
  deps: EmailVerificationDeps,
  input: { email: string; rawCode: string; ipAddress: string | null },
): Promise<EmailVerificationOutcome> {
  const account = await deps.ports.findAccount(input.email);
  if (!account) return { outcome: "not_found" };
  if (account.emailConfirmed) return { outcome: "already_verified" };

  const result = await verifyOtp(deps.otp, { userId: account.userId, purpose: "email_verify", rawCode: input.rawCode });
  if (result.outcome !== "valid") return result;

  await deps.ports.markEmailConfirmed(account.userId);
  await deps.ports.audit({ action: "email_verified", userId: account.userId, ipAddress: input.ipAddress }).catch(() => undefined);
  // The welcome email says the account is active, which is only true from this moment.
  await deps.ports.sendWelcome({ ...account, emailConfirmed: true }).catch(() => undefined);
  return { outcome: "verified" };
}
