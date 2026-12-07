import { isAuthRetryableFetchError, type AuthError, type SupabaseClient, type User } from "@supabase/supabase-js";

export type AalLevel = "aal1" | "aal2";

export interface AssuranceLevels {
  /** null when the token carries no readable aal claim: callers treat that as not verified. */
  currentLevel: AalLevel | null;
  nextLevel: AalLevel;
}

function decodeBase64Url(segment: string): string {
  const base64 = segment.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
  return new TextDecoder().decode(Uint8Array.from(atob(padded), (char) => char.charCodeAt(0)));
}

/** Reads `aal` from a token the auth server has already accepted; never a substitute for that check. */
export function readAalClaim(token: string): AalLevel | null {
  const payload = token.split(".")[1];
  if (!payload) return null;
  try {
    const claims: unknown = JSON.parse(decodeBase64Url(payload));
    if (!claims || typeof claims !== "object" || Array.isArray(claims)) return null;
    const aal = (claims as Record<string, unknown>).aal;
    return aal === "aal1" || aal === "aal2" ? aal : null;
  } catch {
    return null;
  }
}

export function assuranceLevels(token: string, factors: ReadonlyArray<{ status: string }> | undefined): AssuranceLevels {
  return {
    currentLevel: readAalClaim(token),
    nextLevel: factors?.some((factor) => factor.status === "verified") ? "aal2" : "aal1",
  };
}

export type VerifiedSession =
  | { kind: "signed_in"; user: User; levels: AssuranceLevels }
  | { kind: "signed_out" }
  | { kind: "unavailable" };

/**
 * supabase-js `getAuthenticatorAssuranceLevel()` decodes the cookie token unchecked and reads factors from
 * the cookie copy of the user, which still lists a factor after recovery deleted it. Here the same token is
 * sent to the auth server first, so both the aal claim and the factor list are the server's current answer.
 */
export async function loadVerifiedSession(auth: Pick<SupabaseClient["auth"], "getSession" | "getUser">): Promise<VerifiedSession> {
  const { data: sessionData, error: sessionError } = await auth.getSession();
  if (sessionError) return failureKind(sessionError);
  const token = sessionData.session?.access_token;
  if (!token) return { kind: "signed_out" };

  const { data, error } = await auth.getUser(token);
  if (error) return failureKind(error);
  if (!data.user) return { kind: "signed_out" };
  return { kind: "signed_in", user: data.user, levels: assuranceLevels(token, data.user.factors) };
}

function failureKind(error: AuthError): VerifiedSession {
  // A network failure (after the transport's retries) says nothing about the session itself.
  return isAuthRetryableFetchError(error) ? { kind: "unavailable" } : { kind: "signed_out" };
}

export type MfaGateReason = "mfa_required" | "mfa_enrollment_required";

/** null: the session has passed two-step verification. */
export function mfaGateReason(levels: AssuranceLevels): MfaGateReason | null {
  if (levels.currentLevel === "aal2") return null;
  return levels.nextLevel === "aal2" ? "mfa_required" : "mfa_enrollment_required";
}
