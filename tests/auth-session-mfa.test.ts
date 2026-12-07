import { beforeEach, describe, expect, it, vi } from "vitest";
import { STEP_UP_MAX_AGE_SECONDS, assuranceLevels, isStepUpFresh, readAalClaim, readTotpVerifiedAt } from "@/lib/auth/assurance";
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

function signedIn(aal: string | undefined, factors: unknown[], extra: Record<string, unknown> = {}) {
  const token = fakeAccessToken(aal ? { sub: "user-1", aal, ...extra } : { sub: "user-1", ...extra });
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
    expect(assuranceLevels(aal1, verified)).toEqual({ currentLevel: "aal1", nextLevel: "aal2", totpVerifiedAt: null });
    expect(assuranceLevels(aal1, [{ status: "unverified" }])).toEqual({ currentLevel: "aal1", nextLevel: "aal1", totpVerifiedAt: null });
    expect(assuranceLevels(aal1, undefined)).toEqual({ currentLevel: "aal1", nextLevel: "aal1", totpVerifiedAt: null });
  });
});

describe("readTotpVerifiedAt", () => {
  it("takes the newest totp entry from the amr claim", () => {
    const token = fakeAccessToken({
      amr: [
        { method: "totp", timestamp: 1_796_664_850 },
        { method: "password", timestamp: 1_796_664_900 },
        { method: "totp", timestamp: 1_796_664_873 },
      ],
    });
    expect(readTotpVerifiedAt(token)).toEqual(new Date(1_796_664_873_000));
  });

  it("is null for a password-only session and for anything malformed", () => {
    expect(readTotpVerifiedAt(fakeAccessToken({ amr: [{ method: "password", timestamp: 1 }] }))).toBeNull();
    expect(readTotpVerifiedAt(fakeAccessToken({}))).toBeNull();
    expect(readTotpVerifiedAt(fakeAccessToken({ amr: "totp" }))).toBeNull();
    expect(readTotpVerifiedAt(fakeAccessToken({ amr: [{ method: "totp", timestamp: "now" }] }))).toBeNull();
    expect(readTotpVerifiedAt("not-a-jwt")).toBeNull();
  });
});

describe("isStepUpFresh", () => {
  const now = new Date("2026-12-08T10:00:00Z");
  const ago = (seconds: number) => new Date(now.getTime() - seconds * 1_000);

  it("accepts a code entered within the window and refuses one just past it", () => {
    expect(isStepUpFresh(ago(STEP_UP_MAX_AGE_SECONDS - 1), now)).toBe(true);
    expect(isStepUpFresh(ago(STEP_UP_MAX_AGE_SECONDS + 1), now)).toBe(false);
  });

  it("fails closed without a time, and tolerates only a small clock skew into the future", () => {
    expect(isStepUpFresh(null, now)).toBe(false);
    expect(isStepUpFresh(undefined, now)).toBe(false);
    expect(isStepUpFresh(ago(-30), now)).toBe(true);
    expect(isStepUpFresh(ago(-600), now)).toBe(false);
  });
});

describe("getCurrentAnalystSession with two-step verification", () => {
  it("lets an aal2 session in", async () => {
    signedIn("aal2", verified);
    expect(await getCurrentAnalystSession()).toMatchObject({ status: "authenticated", session: { userId: "user-1" } });
  });

  it("carries the time of the last authenticator check, for step-up", async () => {
    signedIn("aal2", verified, { amr: [{ method: "totp", timestamp: 1_796_664_873 }] });
    expect(await getCurrentAnalystSession()).toMatchObject({ session: { mfaVerifiedAt: new Date(1_796_664_873_000) } });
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
