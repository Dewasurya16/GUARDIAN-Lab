import { mfaGatePath } from "@/features/auth-mfa/mfa-state";

const GATE_REASON: Record<string, string> = { verify_mfa: "mfa_required", enroll_mfa: "mfa_enrollment_required" };

/** Where the browser goes after /api/auth/login accepts the password. */
export function afterLoginPath(nextStep: unknown, redirectTarget: string): string {
  const reason = typeof nextStep === "string" ? GATE_REASON[nextStep] : undefined;
  return mfaGatePath(reason, redirectTarget) ?? redirectTarget;
}
