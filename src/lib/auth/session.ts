import { cookies } from "next/headers";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import type { VerifiedActor } from "@/features/soc-workspace/types";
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
import { resolveMfaState, type MfaState } from "@/lib/auth/mfa";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import type { AnalystRole } from "@/lib/db/database.types";
import { createSupabaseServerClient, type SupabaseServerClient } from "@/lib/db/supabase-server";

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
  /**
   * Effective role. An admin whose session has not passed MFA (`aal2`) gets `soc_analyst` here, so every admin
   * check in the app, wherever it is, withholds admin rights until MFA is verified (review finding T4).
   */
  role: AnalystRole;
  isActive: true;
  isSimulation: boolean;
  mfa: MfaState;
  /** The account is an admin, but admin rights wait for MFA in this session. */
  adminPendingMfa: boolean;
}

/** Simulation sessions have no Supabase account and no second factor: MFA does not apply (never in production). */
const SIMULATION_MFA: MfaState = { level: "aal2", enrolled: true };

/**
 * Reads the assurance level from the session that `getUser()` just verified. Any failure counts as `aal1`,
 * so an unreadable level never passes as verified.
 */
async function readMfaState(
  supabase: SupabaseServerClient,
  user: { factors?: { status?: string }[] | null },
): Promise<MfaState> {
  const verifiedFactors = (user.factors ?? []).filter((factor) => factor.status === "verified").length;
  try {
    const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error || !data) return resolveMfaState({ currentLevel: "aal1", verifiedFactors });
    return resolveMfaState({
      currentLevel: data.currentLevel,
      verifiedFactors: Math.max(verifiedFactors, data.nextLevel === "aal2" ? 1 : 0),
    });
  } catch {
    return resolveMfaState({ currentLevel: "aal1", verifiedFactors });
  }
}

export type AnalystSessionCheck =
  | { status: "authenticated"; session: AnalystSession }
  | { status: "inactive"; message: string }
  /**
   * `reason: "unavailable"`: Supabase could not be reached (network), so the session was not checked at all.
   * Callers that only test the status keep treating it as logged out; API routes can answer "try again".
   */
  | { status: "unauthenticated"; reason?: "unavailable" };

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
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    // A network failure (after the transport's retries) says nothing about the session itself.
    if (authError && isAuthRetryableFetchError(authError)) {
      return { status: "unauthenticated", reason: "unavailable" };
    }
    if (authError || !user) {
      return { status: "unauthenticated" };
    }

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

    const mfa = await readMfaState(supabase, user);
    const adminPendingMfa = profile.role === "admin" && mfa.level !== "aal2";

    return {
      status: "authenticated",
      session: {
        userId: user.id,
        email: profile.email || user.email || "",
        fullName: profile.full_name || profile.email || "Analis SOC",
        role: adminPendingMfa ? "soc_analyst" : profile.role,
        isActive: true,
        isSimulation: false,
        mfa,
        adminPendingMfa,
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
    session: { ...simSession, mfa: SIMULATION_MFA, adminPendingMfa: false },
  };
}

export function toVerifiedActor(session: AnalystSession): VerifiedActor {
  return {
    userId: session.userId,
    email: session.email,
    role: session.role,
  };
}
