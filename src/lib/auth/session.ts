import { cookies } from "next/headers";
import type { VerifiedActor } from "@/features/soc-workspace/types";
import { loadVerifiedSession, mfaGateReason, type MfaGateReason } from "@/lib/auth/assurance";
import {
  AnalystRoleSchema,
  LoginRequestSchema,
  RegisterRequestSchema,
  SIM_SESSION_COOKIE_NAME,
  createSimulationCookieValue,
  parseSimulationCookieValue,
  resolveMiddlewareAccess,
  type LoginRequestPayload,
  type MiddlewareAccessDecision,
  type MiddlewareAccessInput,
  type RegisterRequestPayload,
  type SimulationSessionPayload,
} from "@/lib/auth/middleware-guard";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import type { AnalystRole } from "@/lib/db/database.types";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";

export {
  AnalystRoleSchema,
  LoginRequestSchema,
  RegisterRequestSchema,
  SIM_SESSION_COOKIE_NAME,
  createSimulationCookieValue,
  parseSimulationCookieValue,
  resolveMiddlewareAccess,
  type LoginRequestPayload,
  type MiddlewareAccessDecision,
  type MiddlewareAccessInput,
  type RegisterRequestPayload,
  type SimulationSessionPayload,
};

export interface AnalystSession {
  userId: string;
  email: string;
  fullName: string;
  role: AnalystRole;
  isActive: true;
  isSimulation: boolean;
  /**
   * When this session last passed an authenticator check. Left out of simulation sessions, which have no
   * authenticator; a real session without it counts as stale, so step-up fails closed.
   */
  mfaVerifiedAt?: Date | null;
}

export type AnalystSessionCheck =
  | { status: "authenticated"; session: AnalystSession }
  | { status: "inactive"; message: string }
  /**
   * `reason: "unavailable"`: Supabase could not be reached (network), so the session was not checked at all.
   * Callers that only test the status keep treating it as logged out; API routes can answer "try again".
   * `reason: "mfa_required" | "mfa_enrollment_required"`: the password was right but the authenticator step
   * is not done. Modelled as unauthenticated on purpose, so every route that checks the status refuses it.
   */
  | { status: "unauthenticated"; reason?: "unavailable" | MfaGateReason };

export const INACTIVE_ACCOUNT_MESSAGE =
  "Akun Anda berstatus nonaktif atau belum terdaftar sebagai analis SOC. Silakan hubungi Admin SOC instansi untuk aktivasi.";

/**
 * Resolves and verifies the active analyst session on the server.
 * Always verifies `user_profiles.is_active === true` and fetches `role` directly
 * from Supabase when configured; simulation sessions are hard-blocked in production.
 */
export async function getCurrentAnalystSession(): Promise<AnalystSessionCheck> {
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const verified = await loadVerifiedSession(supabase.auth);
    if (verified.kind === "unavailable") return { status: "unauthenticated", reason: "unavailable" };
    if (verified.kind === "signed_out") return { status: "unauthenticated" };
    const { user, levels } = verified;

    const { data: profile, error: profileError, status: profileStatus } = await supabase
      .from("user_profiles")
      .select("email, full_name, role, is_active")
      .eq("id", user.id)
      .maybeSingle();

    // PostgREST reports a request that never got a response as status 0: not an inactive account.
    if (profileError && profileStatus === 0) {
      return { status: "unauthenticated", reason: "unavailable" };
    }
    if (profileError || !profile || !profile.is_active) {
      return {
        status: "inactive",
        message: INACTIVE_ACCOUNT_MESSAGE,
      };
    }

    const gate = mfaGateReason(levels);
    if (gate) return { status: "unauthenticated", reason: gate };

    return {
      status: "authenticated",
      session: {
        userId: user.id,
        email: profile.email || user.email || "",
        fullName: profile.full_name || profile.email || "Analis SOC",
        role: profile.role,
        isActive: true,
        isSimulation: false,
        mfaVerifiedAt: levels.totpVerifiedAt,
      },
    };
  }

  // Hard production guard: never accept simulation cookies in production.
  if (process.env.NODE_ENV === "production") {
    return { status: "unauthenticated" };
  }

  const cookieStore = await cookies();
  const simRaw = cookieStore.get(SIM_SESSION_COOKIE_NAME)?.value;
  const simSession = parseSimulationCookieValue(simRaw, process.env.NODE_ENV);

  if (!simSession) {
    return { status: "unauthenticated" };
  }

  return {
    status: "authenticated",
    session: simSession,
  };
}

export function toVerifiedActor(session: AnalystSession): VerifiedActor {
  return {
    userId: session.userId,
    email: session.email,
    role: session.role,
  };
}
