import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), get: vi.fn(), reset: vi.fn(), audit: vi.fn(), alert: vi.fn(), cancelPending: vi.fn(), readOnly: { value: false } }));
vi.mock("@/features/auth-mfa/supabase-recovery-store", () => ({ createSupabaseRecoveryStore: () => ({ cancelPending: mocks.cancelPending }) }));
vi.mock("@/lib/email/security-alert", () => ({ sendSecurityAlertEmail: mocks.alert }));
vi.mock("@/lib/auth/session", () => ({ getCurrentAnalystSession: mocks.auth }));
vi.mock("@/features/soc-workspace/repository", () => ({ getSocWorkspaceRepository: () => ({ appendAuditLog: mocks.audit }) }));
vi.mock("@/features/users/repository", () => ({
  getUsersRepository: () => ({ readOnly: mocks.readOnly.value, get: mocks.get, resetAuthenticators: mocks.reset }),
}));
vi.mock("@/lib/logger", () => ({ createChildLogger: () => ({ warn: vi.fn(), error: vi.fn() }) }));
const { DELETE } = await import("@/app/api/admin/users/[id]/mfa/route");
const { adminMfaResetRateLimiter } = await import("@/lib/auth/shared-rate-limiter");

const ADMIN = "00000000-0000-4000-8000-000000000002";
const TARGET = "00000000-0000-4000-8000-000000000003";
const asAdmin = {
  status: "authenticated",
  session: { userId: ADMIN, email: "admin@instansi.go.id", fullName: "Admin", role: "admin", isActive: true, isSimulation: false, mfaVerifiedAt: new Date() },
};
const target = { id: TARGET, email: "analis@instansi.go.id", fullName: "Analis", department: "SOC", role: "soc_analyst", isActive: true, createdAt: "2026-12-01T00:00:00Z" };

const call = (id = TARGET) =>
  DELETE(new Request(`http://localhost/api/admin/users/${id}/mfa`, { method: "DELETE" }), { params: Promise.resolve({ id }) });

beforeEach(() => {
  adminMfaResetRateLimiter.reset();
  mocks.auth.mockReset().mockResolvedValue(asAdmin);
  mocks.get.mockReset().mockResolvedValue(target);
  mocks.reset.mockReset().mockResolvedValue(1);
  mocks.audit.mockReset().mockResolvedValue({});
  mocks.alert.mockReset().mockResolvedValue(undefined);
  mocks.cancelPending.mockReset().mockResolvedValue(false);
  mocks.readOnly.value = false;
});

describe("DELETE /api/admin/users/[id]/mfa", () => {
  it("cancels a pending email recovery of the user and records why", async () => {
    mocks.cancelPending.mockResolvedValue(true);
    expect((await call()).status).toBe(200);
    expect(mocks.cancelPending).toHaveBeenCalledWith(TARGET);
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: ADMIN, action: "mfa_recovery_cancelled", resourceId: TARGET, metadata: { reason: "admin_reset" } }),
    );
  });

  it("finishes the reset even when the pending recovery could not be cancelled", async () => {
    mocks.cancelPending.mockRejectedValue(new Error("db down"));
    expect((await call()).status).toBe(200);
    expect(mocks.audit).not.toHaveBeenCalledWith(expect.objectContaining({ action: "mfa_recovery_cancelled" }));
  });

  it("removes the user's authenticators and records who did it", async () => {
    const response = await call();
    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual({ removed: 1 });
    expect(mocks.reset).toHaveBeenCalledWith(TARGET);
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: ADMIN, action: "mfa_unenrolled", resourceId: TARGET, metadata: { reason: "admin_reset", removed: 1 } }),
    );
  });

  it("asks for a fresh authenticator code when the last one is older than five minutes", async () => {
    mocks.auth.mockResolvedValue({ ...asAdmin, session: { ...asAdmin.session, mfaVerifiedAt: new Date(Date.now() - 6 * 60_000) } });
    const response = await call();
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("MFA_STEP_UP_REQUIRED");
    expect(mocks.reset).not.toHaveBeenCalled();

    mocks.auth.mockResolvedValue({ ...asAdmin, session: { ...asAdmin.session, mfaVerifiedAt: undefined } });
    expect((await call()).status).toBe(403);
  });

  it("refuses analysts and sessions still at the code step", async () => {
    mocks.auth.mockResolvedValue({ ...asAdmin, session: { ...asAdmin.session, role: "soc_analyst" } });
    expect((await call()).status).toBe(403);
    mocks.auth.mockResolvedValue({ status: "unauthenticated", reason: "mfa_required" });
    expect((await call()).status).toBe(401);
    expect(mocks.reset).not.toHaveBeenCalled();
  });

  it("refuses an admin resetting their own authenticator: they use a backup code or another admin", async () => {
    const response = await call(ADMIN);
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.error.code).toBe("SELF_RESET");
    expect(body.error.message).toContain("kode cadangan");
    expect(mocks.reset).not.toHaveBeenCalled();
  });

  it("answers 404 for a malformed or unknown id and 409 in simulation", async () => {
    expect((await call("not-a-uuid")).status).toBe(404);
    mocks.get.mockResolvedValue(null);
    expect((await call()).status).toBe(404);
    mocks.readOnly.value = true;
    expect((await call()).status).toBe(409);
    expect(mocks.reset).not.toHaveBeenCalled();
  });

  it("reports an upstream failure without leaking it", async () => {
    mocks.reset.mockRejectedValue(new Error("upstream private detail"));
    const response = await call();
    expect(response.status).toBe(502);
    expect(JSON.stringify(await response.json())).not.toContain("upstream private detail");
    expect(mocks.audit).not.toHaveBeenCalled();
  });
  it("emails the user about the reset, but not when there was nothing to remove", async () => {
    await call();
    expect(mocks.alert).toHaveBeenCalledWith({ to: target.email, kind: "authenticator_reset_by_admin", userId: TARGET });
    mocks.alert.mockClear();
    mocks.reset.mockResolvedValue(0);
    await call();
    expect(mocks.alert).not.toHaveBeenCalled();
  });
});
