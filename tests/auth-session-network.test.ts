import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthRetryableFetchError, AuthSessionMissingError } from "@supabase/supabase-js";

// The Supabase server client is replaced by a fake with the same call shape; only its answers vary.
const mocks = vi.hoisted(() => ({ getSession: vi.fn(), getUser: vi.fn(), profile: vi.fn() }));
vi.mock("@/lib/db/connection-mode", () => ({ isSupabaseConfigured: () => true }));
vi.mock("@/lib/db/supabase-server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getSession: mocks.getSession, getUser: mocks.getUser },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mocks.profile }) }) }),
  }),
}));
import { INACTIVE_ACCOUNT_MESSAGE, getCurrentAnalystSession } from "@/lib/auth/session";
import { fakeAccessToken } from "./helpers/fake-jwt";

// A session that has passed two-step verification, so these tests stay about the network.
const user = { id: "user-1", email: "analis@instansi.example", factors: [{ id: "f1", status: "verified", factor_type: "totp" }] };
const activeProfile = { data: { email: user.email, full_name: "Analis", role: "soc_analyst", is_active: true }, error: null, status: 200 };

beforeEach(() => {
  mocks.getSession.mockResolvedValue({ data: { session: { access_token: fakeAccessToken({ sub: "user-1", aal: "aal2" }) } }, error: null });
  mocks.getUser.mockResolvedValue({ data: { user }, error: null });
  mocks.profile.mockResolvedValue(activeProfile);
});

describe("session check when the network to Supabase fails", () => {
  it("reports an unreachable auth server as unavailable, not as a logged-out analyst", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: new AuthRetryableFetchError("fetch failed", 0) });
    expect(await getCurrentAnalystSession()).toEqual({ status: "unauthenticated", reason: "unavailable" });
  });
  it("still treats a missing or invalid session as logged out", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: new AuthSessionMissingError() });
    expect(await getCurrentAnalystSession()).toEqual({ status: "unauthenticated" });
  });
  it("never calls an account inactive because the profile lookup failed on the network", async () => {
    mocks.profile.mockResolvedValue({ data: null, error: { message: "TypeError: fetch failed", details: "", hint: "", code: "" }, status: 0 });
    expect(await getCurrentAnalystSession()).toEqual({ status: "unauthenticated", reason: "unavailable" });
  });
  it("still reports a deactivated profile as inactive and an active one as authenticated", async () => {
    mocks.profile.mockResolvedValueOnce({ ...activeProfile, data: { ...activeProfile.data, is_active: false } });
    expect(await getCurrentAnalystSession()).toEqual({ status: "inactive", message: INACTIVE_ACCOUNT_MESSAGE });
    expect(await getCurrentAnalystSession()).toMatchObject({ status: "authenticated", session: { userId: "user-1", role: "soc_analyst" } });
  });
});
