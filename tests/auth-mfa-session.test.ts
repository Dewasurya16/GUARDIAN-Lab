import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";

// The Supabase server client is a fake with the same call shape; only its answers vary.
const mocks = vi.hoisted(() => ({ getUser: vi.fn(), profile: vi.fn(), aal: vi.fn(), supabase: true }));
vi.mock("@/lib/db/connection-mode", () => ({ isSupabaseConfigured: () => mocks.supabase }));
vi.mock("@/lib/db/supabase-server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: mocks.getUser, mfa: { getAuthenticatorAssuranceLevel: mocks.aal } },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mocks.profile }) }) }),
  }),
}));
const cookie = vi.hoisted(() => ({ value: undefined as string | undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => (cookie.value ? { value: cookie.value } : undefined) }) }));

const { getCurrentAnalystSession, createSimulationCookieValue } = await import("@/lib/auth/session");
const { mfaSatisfied, resolveMfaState } = await import("@/lib/auth/mfa");
const { MfaPendingBanner } = await import("@/components/layout/mfa-banner");

const verifiedFactor = { id: "f1", status: "verified", factor_type: "totp" };
const user = (factors: unknown[] = []) => ({ id: "user-1", email: "admin@instansi.example", factors });
const profile = (role: "admin" | "soc_analyst") => ({ data: { email: "admin@instansi.example", full_name: "Admin", role, is_active: true }, error: null, status: 200 });

beforeEach(() => {
  mocks.supabase = true;
  cookie.value = undefined;
  mocks.getUser.mockResolvedValue({ data: { user: user() }, error: null });
  mocks.profile.mockResolvedValue(profile("soc_analyst"));
  mocks.aal.mockResolvedValue({ data: { currentLevel: "aal1", nextLevel: "aal1", currentAuthenticationMethods: [] }, error: null });
});

describe("MFA state", () => {
  it("resolves the level and whether a verified factor exists", () => {
    expect(resolveMfaState({ currentLevel: "aal2", verifiedFactors: 1 })).toEqual({ level: "aal2", enrolled: true });
    expect(resolveMfaState({ currentLevel: "aal1", verifiedFactors: 0 })).toEqual({ level: "aal1", enrolled: false });
    expect(resolveMfaState({ currentLevel: null, verifiedFactors: 2 })).toEqual({ level: "aal1", enrolled: true });
  });

  it("gives an admin who has not verified MFA in this session analyst rights only", async () => {
    mocks.profile.mockResolvedValue(profile("admin"));
    mocks.getUser.mockResolvedValue({ data: { user: user([verifiedFactor]) }, error: null });
    mocks.aal.mockResolvedValue({ data: { currentLevel: "aal1", nextLevel: "aal2", currentAuthenticationMethods: [] }, error: null });
    const check = await getCurrentAnalystSession();
    expect(check).toMatchObject({ status: "authenticated", session: { role: "soc_analyst", adminPendingMfa: true, mfa: { level: "aal1", enrolled: true } } });
  });

  it("keeps admin rights once the session reached aal2", async () => {
    mocks.profile.mockResolvedValue(profile("admin"));
    mocks.getUser.mockResolvedValue({ data: { user: user([verifiedFactor]) }, error: null });
    mocks.aal.mockResolvedValue({ data: { currentLevel: "aal2", nextLevel: "aal2", currentAuthenticationMethods: [] }, error: null });
    const check = await getCurrentAnalystSession();
    expect(check).toMatchObject({ status: "authenticated", session: { role: "admin", adminPendingMfa: false, mfa: { level: "aal2" } } });
    if (check.status === "authenticated") expect(mfaSatisfied(check.session)).toBe(true);
  });

  it("treats an unreadable assurance level as aal1, never as verified", async () => {
    mocks.profile.mockResolvedValue(profile("admin"));
    mocks.aal.mockRejectedValue(new Error("session missing"));
    const check = await getCurrentAnalystSession();
    expect(check).toMatchObject({ status: "authenticated", session: { role: "soc_analyst", adminPendingMfa: true, mfa: { level: "aal1", enrolled: false } } });
    if (check.status === "authenticated") expect(mfaSatisfied(check.session)).toBe(false);
  });

  it("leaves analysts' role alone and reports their MFA level", async () => {
    const check = await getCurrentAnalystSession();
    expect(check).toMatchObject({ status: "authenticated", session: { role: "soc_analyst", adminPendingMfa: false, mfa: { level: "aal1", enrolled: false } } });
  });

  it("counts local simulation sessions as satisfying MFA (no Supabase, never in production)", async () => {
    mocks.supabase = false;
    cookie.value = createSimulationCookieValue("admin");
    const check = await getCurrentAnalystSession();
    expect(check).toMatchObject({ status: "authenticated", session: { role: "admin", isSimulation: true, adminPendingMfa: false, mfa: { level: "aal2" } } });
    if (check.status === "authenticated") expect(mfaSatisfied(check.session)).toBe(true);
  });
});

describe("pending admin banner", () => {
  it("explains that admin rights wait for MFA and links to Keamanan Akun", () => {
    const html = renderToStaticMarkup(React.createElement(MfaPendingBanner, { enrolled: false }));
    expect(html).toContain("Hak Admin");
    expect(html).toContain('href="/dashboard/keamanan"');
    expect(html).toContain("Daftarkan MFA");
    expect(renderToStaticMarkup(React.createElement(MfaPendingBanner, { enrolled: true }))).toContain("Verifikasi MFA");
  });
});
