import { beforeEach, describe, expect, it, vi } from "vitest";
import { assuranceLevels, readAalClaim } from "@/lib/auth/assurance";
import { fakeAccessToken } from "./helpers/fake-jwt";

const mocks = vi.hoisted(() => ({ getSession: vi.fn(), getUser: vi.fn(), profile: vi.fn() }));
vi.mock("@/lib/db/connection-mode", () => ({ isSupabaseConfigured: () => true }));
vi.mock("@/lib/db/supabase-server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getSession: mocks.getSession, getUser: mocks.getUser },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mocks.profile }) }) }),
  }),
}));
import { INACTIVE_ACCOUNT_MESSAGE, getCurrentAnalystSession } from "@/lib/auth/session";

const verified = [{ id: "f1", status: "verified", factor_type: "totp" }];
const activeProfile = { data: { email: "a@instansi.go.id", full_name: "Analis", role: "soc_analyst", is_active: true }, error: null, status: 200 };

function signedIn(aal: string | undefined, factors: unknown[]) {
  const token = fakeAccessToken(aal ? { sub: "user-1", aal } : { sub: "user-1" });
  mocks.getSession.mockResolvedValue({ data: { session: { access_token: token } }, error: null });
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1", email: "a@instansi.go.id", factors } }, error: null });
  return token;
}

beforeEach(() => {
  mocks.getSession.mockReset();
  mocks.getUser.mockReset();
  mocks.profile.mockReset().mockResolvedValue(activeProfile);
});

describe("readAalClaim", () => {
  it("reads the aal claim and fails closed on anything malformed", () => {
    expect(readAalClaim(fakeAccessToken({ aal: "aal2" }))).toBe("aal2");
    expect(readAalClaim(fakeAccessToken({}))).toBeNull();
    expect(readAalClaim("not-a-jwt")).toBeNull();
    expect(readAalClaim("a.%%%.c")).toBeNull();
    expect(readAalClaim(`a.${Buffer.from("[1,2]").toString("base64url")}.c`)).toBeNull();
  });
});

describe("assuranceLevels", () => {
  it("raises the next level only for verified factors", () => {
    const aal1 = fakeAccessToken({ aal: "aal1" });
    expect(assuranceLevels(aal1, verified)).toEqual({ currentLevel: "aal1", nextLevel: "aal2" });
    expect(assuranceLevels(aal1, [{ status: "unverified" }])).toEqual({ currentLevel: "aal1", nextLevel: "aal1" });
    expect(assuranceLevels(aal1, undefined)).toEqual({ currentLevel: "aal1", nextLevel: "aal1" });
  });
});

describe("getCurrentAnalystSession with two-step verification", () => {
  it("lets an aal2 session in", async () => {
    signedIn("aal2", verified);
    expect(await getCurrentAnalystSession()).toMatchObject({ status: "authenticated", session: { userId: "user-1" } });
  });

  it("holds an aal1 session with an authenticator at the code step", async () => {
    signedIn("aal1", verified);
    expect(await getCurrentAnalystSession()).toEqual({ status: "unauthenticated", reason: "mfa_required" });
  });

  it("sends an account without an authenticator to enrolment, unverified factors included", async () => {
    signedIn("aal1", []);
    expect(await getCurrentAnalystSession()).toEqual({ status: "unauthenticated", reason: "mfa_enrollment_required" });
    signedIn("aal1", [{ id: "u", status: "unverified", factor_type: "totp" }]);
    expect(await getCurrentAnalystSession()).toEqual({ status: "unauthenticated", reason: "mfa_enrollment_required" });
  });

  it("fails closed when the token carries no aal claim", async () => {
    signedIn(undefined, verified);
    expect(await getCurrentAnalystSession()).toEqual({ status: "unauthenticated", reason: "mfa_required" });
  });

  it("asks the auth server about the exact token it decodes, so the claim and the factors are both fresh", async () => {
    const token = signedIn("aal2", verified);
    await getCurrentAnalystSession();
    expect(mocks.getUser).toHaveBeenCalledWith(token);
  });

  it("reports a deactivated account as inactive before asking for any code", async () => {
    signedIn("aal1", []);
    mocks.profile.mockResolvedValue({ ...activeProfile, data: { ...activeProfile.data, is_active: false } });
    expect(await getCurrentAnalystSession()).toEqual({ status: "inactive", message: INACTIVE_ACCOUNT_MESSAGE });
  });

  it("treats a missing session as logged out without calling the auth server", async () => {
    mocks.getSession.mockResolvedValue({ data: { session: null }, error: null });
    expect(await getCurrentAnalystSession()).toEqual({ status: "unauthenticated" });
    expect(mocks.getUser).not.toHaveBeenCalled();
  });
});
