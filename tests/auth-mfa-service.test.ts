import { describe, expect, it, vi } from "vitest";
import {
  confirmMfaRecovery,
  confirmTotpReplacement,
  startTotpReplacement,
  requestMfaRecoveryCode,
  startTotpEnrollment,
  verifyTotpCode,
  type MfaFactor,
  type MfaPort,
} from "@/features/auth-mfa/mfa-service";
import { memoryOtpStore } from "./helpers/otp-memory-store";

const USER = { id: "11111111-1111-4111-8111-111111111111", email: "sari@instansi.go.id" };
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
const T0 = new Date("2026-12-07T10:00:00Z");

function fakePort(options: { factors?: MfaFactor[]; user?: typeof USER | null; validCode?: string } = {}) {
  const factors: MfaFactor[] = [...(options.factors ?? [])];
  const validCode = options.validCode ?? "123456";
  let seq = 0;
  const level = () => (factors.some((f) => f.status === "verified") ? "aal2" : "aal1");
  let current: "aal1" | "aal2" = "aal1";

  const port: MfaPort = {
    getUser: vi.fn(async () => (options.user === undefined ? USER : options.user)),
    getAssurance: vi.fn(async () => ({ currentLevel: current, nextLevel: level() })),
    listFactors: vi.fn(async () => factors.map((f) => ({ ...f }))),
    enrollTotp: vi.fn(async () => {
      const id = `f${++seq}`;
      factors.push({ id, factorType: "totp", status: "unverified" });
      return { factorId: id, qrCode: SVG, secret: "JBSWY3DPEHPK3PXP" };
    }),
    challengeAndVerify: vi.fn(async (factorId: string, code: string) => {
      if (code !== validCode) return false;
      const factor = factors.find((f) => f.id === factorId)!;
      factor.status = "verified";
      current = "aal2";
      return true;
    }),
    adminDeleteFactor: vi.fn(async (_userId: string, factorId: string) => {
      factors.splice(factors.findIndex((f) => f.id === factorId), 1);
    }),
    audit: vi.fn(async () => {}),
    securityAlert: vi.fn(async () => {}),
  };
  return { port, factors };
}

describe("startTotpEnrollment", () => {
  it("returns a base64 QR image and the secret for manual entry", async () => {
    const { port } = fakePort();
    const result = await startTotpEnrollment(port, T0);

    expect(result).toMatchObject({ ok: true, factorId: "f1", secret: "JBSWY3DPEHPK3PXP" });
    expect(result.ok && result.qrSrc.startsWith("data:image/svg+xml;base64,")).toBe(true);
    expect(port.enrollTotp).toHaveBeenCalledWith(expect.objectContaining({ issuer: "GUARDIANS" }));
  });

  it("removes earlier unverified factors instead of leaving them hanging", async () => {
    const { port, factors } = fakePort({ factors: [{ id: "old", factorType: "totp", status: "unverified" }] });
    await startTotpEnrollment(port, T0);

    expect(port.adminDeleteFactor).toHaveBeenCalledWith(USER.id, "old");
    expect(factors.map((f) => f.id)).toEqual(["f1"]);
  });

  it("refuses when the account already has a verified authenticator", async () => {
    const { port } = fakePort({ factors: [{ id: "v", factorType: "totp", status: "verified" }] });
    expect(await startTotpEnrollment(port, T0)).toEqual({ ok: false, reason: "already_enrolled" });
    expect(port.enrollTotp).not.toHaveBeenCalled();
  });

  it("refuses without a session", async () => {
    const { port } = fakePort({ user: null });
    expect(await startTotpEnrollment(port, T0)).toEqual({ ok: false, reason: "no_session" });
  });
});

describe("verifyTotpCode", () => {
  const allow = () => ({ allowed: true, retryAfterSeconds: 0 });

  it("activates a new factor and audits the enrolment", async () => {
    const { port } = fakePort({ factors: [{ id: "f9", factorType: "totp", status: "unverified" }] });
    expect(await verifyTotpCode(port, { factorId: "f9", rawCode: "123 456", rateLimit: allow })).toEqual({ outcome: "verified", enrolled: true });
    expect(port.audit).toHaveBeenCalledWith({ action: "mfa_enrolled", userId: USER.id, metadata: { factorId: "f9" } });
  });

  it("uses the verified factor at sign-in and audits the verification", async () => {
    const { port } = fakePort({ factors: [{ id: "v1", factorType: "totp", status: "verified" }] });
    expect(await verifyTotpCode(port, { rawCode: "123456", rateLimit: allow })).toEqual({ outcome: "verified", enrolled: false });
    expect(port.challengeAndVerify).toHaveBeenCalledWith("v1", "123456");
    expect(port.audit).toHaveBeenCalledWith({ action: "mfa_verified", userId: USER.id, metadata: { factorId: "v1" } });
  });

  it("audits a wrong code as a failure", async () => {
    const { port } = fakePort({ factors: [{ id: "v1", factorType: "totp", status: "verified" }] });
    expect(await verifyTotpCode(port, { rawCode: "000000", rateLimit: allow })).toEqual({ outcome: "invalid" });
    expect(port.audit).toHaveBeenCalledWith({ action: "mfa_failed", userId: USER.id, metadata: { factorId: "v1" } });
  });

  it("will not verify a factor id that is not this user's", async () => {
    const { port } = fakePort({ factors: [{ id: "v1", factorType: "totp", status: "verified" }] });
    expect(await verifyTotpCode(port, { factorId: "someone-else", rawCode: "123456", rateLimit: allow })).toEqual({ outcome: "no_factor" });
    expect(port.challengeAndVerify).not.toHaveBeenCalled();
  });

  it("checks the format before spending a rate-limit slot or calling Supabase", async () => {
    const { port } = fakePort({ factors: [{ id: "v1", factorType: "totp", status: "verified" }] });
    const rateLimit = vi.fn(allow);
    expect(await verifyTotpCode(port, { rawCode: "12ab", rateLimit })).toEqual({ outcome: "malformed" });
    expect(rateLimit).not.toHaveBeenCalled();
    expect(port.challengeAndVerify).not.toHaveBeenCalled();
  });

  it("stops at the per-user rate limit", async () => {
    const { port } = fakePort({ factors: [{ id: "v1", factorType: "totp", status: "verified" }] });
    const result = await verifyTotpCode(port, { rawCode: "123456", rateLimit: () => ({ allowed: false, retryAfterSeconds: 90 }) });
    expect(result).toEqual({ outcome: "rate_limited", retryAfterSeconds: 90 });
    expect(port.challengeAndVerify).not.toHaveBeenCalled();
  });

  it("reports a missing session or a missing factor", async () => {
    expect(await verifyTotpCode(fakePort({ user: null }).port, { rawCode: "123456", rateLimit: allow })).toEqual({ outcome: "no_session" });
    expect(await verifyTotpCode(fakePort().port, { rawCode: "123456", rateLimit: allow })).toEqual({ outcome: "no_factor" });
  });
});

describe("MFA recovery by email", () => {
  function recoveryDeps(port: MfaPort) {
    const clock = { now: T0 };
    const { store } = memoryOtpStore(clock);
    const sendCode = vi.fn(async () => {});
    return { clock, sendCode, deps: { port, otp: { store, pepper: "p".repeat(32), now: () => clock.now, generateCode: () => "654321" }, sendCode } };
  }

  it("sends the code to the signed-in account's own address", async () => {
    const { port } = fakePort({ factors: [{ id: "v1", factorType: "totp", status: "verified" }] });
    const { deps, sendCode } = recoveryDeps(port);

    expect(await requestMfaRecoveryCode(deps, { ipAddress: null })).toEqual({ status: "sent", cooldownSeconds: 60 });
    expect(sendCode).toHaveBeenCalledWith(expect.objectContaining({ to: USER.email, code: "654321" }));
  });

  it("says how long to wait during the cooldown, since the caller is already signed in", async () => {
    const { port } = fakePort({ factors: [{ id: "v1", factorType: "totp", status: "verified" }] });
    const { deps } = recoveryDeps(port);
    await requestMfaRecoveryCode(deps, { ipAddress: null });
    expect(await requestMfaRecoveryCode(deps, { ipAddress: null })).toEqual({ status: "cooldown", retryAfterSeconds: 60 });
  });

  it("has nothing to recover when no authenticator is set up", async () => {
    const { deps } = recoveryDeps(fakePort().port);
    expect(await requestMfaRecoveryCode(deps, { ipAddress: null })).toEqual({ status: "not_enrolled" });
  });

  it("reports a failed email", async () => {
    const { port } = fakePort({ factors: [{ id: "v1", factorType: "totp", status: "verified" }] });
    const { deps, sendCode } = recoveryDeps(port);
    sendCode.mockRejectedValueOnce(new Error("down"));
    expect(await requestMfaRecoveryCode(deps, { ipAddress: null })).toEqual({ status: "send_failed" });
  });

  it("removes every authenticator with the service role after the right code, and audits it", async () => {
    const { port, factors } = fakePort({
      factors: [
        { id: "v1", factorType: "totp", status: "verified" },
        { id: "u1", factorType: "totp", status: "unverified" },
      ],
    });
    const { deps } = recoveryDeps(port);
    await requestMfaRecoveryCode(deps, { ipAddress: null });

    expect(await confirmMfaRecovery(deps, { rawCode: "654321" })).toEqual({ outcome: "recovered" });
    expect(factors).toEqual([]);
    expect(port.adminDeleteFactor).toHaveBeenCalledWith(USER.id, "v1");
    expect(port.audit).toHaveBeenCalledWith({ action: "mfa_recovery_used", userId: USER.id });
    expect(port.audit).toHaveBeenCalledWith({ action: "mfa_unenrolled", userId: USER.id, metadata: { factorId: "v1", reason: "email_recovery" } });
  });

  it("keeps the authenticator when the recovery code is wrong", async () => {
    const { port, factors } = fakePort({ factors: [{ id: "v1", factorType: "totp", status: "verified" }] });
    const { deps } = recoveryDeps(port);
    await requestMfaRecoveryCode(deps, { ipAddress: null });

    expect(await confirmMfaRecovery(deps, { rawCode: "000000" })).toEqual({ outcome: "invalid", attemptsRemaining: 4 });
    expect(factors).toHaveLength(1);
    expect(port.adminDeleteFactor).not.toHaveBeenCalled();
  });

  it("does not accept an email verification code as a recovery code", async () => {
    const { port } = fakePort({ factors: [{ id: "v1", factorType: "totp", status: "verified" }] });
    const { deps } = recoveryDeps(port);
    expect(await confirmMfaRecovery(deps, { rawCode: "654321" })).toEqual({ outcome: "not_found" });
  });

  it("requires a session", async () => {
    const { deps } = recoveryDeps(fakePort({ user: null }).port);
    expect(await confirmMfaRecovery(deps, { rawCode: "654321" })).toEqual({ outcome: "no_session" });
    expect(await requestMfaRecoveryCode(deps, { ipAddress: null })).toEqual({ status: "no_session" });
  });
});

describe("security alert emails", () => {
  it("tells the owner when an authenticator is added, not on every sign-in", async () => {
    const { port } = fakePort();
    const started = await startTotpEnrollment(port, T0);
    await verifyTotpCode(port, { factorId: started.ok ? started.factorId : "", rawCode: "123456", rateLimit: () => ({ allowed: true, retryAfterSeconds: 0 }) });
    expect(port.securityAlert).toHaveBeenCalledWith({ kind: "authenticator_added", userId: USER.id, email: USER.email });

    vi.mocked(port.securityAlert).mockClear();
    await verifyTotpCode(port, { rawCode: "123456", rateLimit: () => ({ allowed: true, retryAfterSeconds: 0 }) });
    expect(port.securityAlert).not.toHaveBeenCalled();
  });

  it("tells the owner when email recovery removed the authenticator", async () => {
    const { port } = fakePort({ factors: [{ id: "f9", factorType: "totp", status: "verified" }] });
    const { store } = memoryOtpStore({ now: T0 });
    const deps = { port, otp: { store, pepper: "p".repeat(32), now: () => T0, generateCode: () => "654321" }, sendCode: vi.fn(async () => {}) };
    await requestMfaRecoveryCode(deps, { ipAddress: null });
    await confirmMfaRecovery(deps, { rawCode: "654321" });
    expect(port.securityAlert).toHaveBeenCalledWith({ kind: "authenticator_recovered", userId: USER.id, email: USER.email });
  });
});

describe("replacing the authenticator with a new phone", () => {
  const allow = () => ({ allowed: true, retryAfterSeconds: 0 });

  async function signedInAtAal2() {
    const env = fakePort({ factors: [{ id: "old", factorType: "totp", status: "verified" }] });
    await verifyTotpCode(env.port, { rawCode: "123456", rateLimit: allow });
    return env;
  }

  it("only starts from a session that has already passed the code step", async () => {
    const { port } = fakePort({ factors: [{ id: "old", factorType: "totp", status: "verified" }] });
    expect(await startTotpReplacement(port, T0)).toEqual({ ok: false, reason: "step_up_required" });
    expect(port.enrollTotp).not.toHaveBeenCalled();
  });

  it("has nothing to replace without an authenticator", async () => {
    expect(await startTotpReplacement(fakePort().port, T0)).toEqual({ ok: false, reason: "not_enrolled" });
  });

  it("adds the new factor beside the old one, so cancelling halfway leaves the old phone working", async () => {
    const { port, factors } = await signedInAtAal2();
    const started = await startTotpReplacement(port, T0);
    expect(started).toMatchObject({ ok: true, factorId: "f1" });
    expect(factors.map((f) => [f.id, f.status])).toEqual([["old", "verified"], ["f1", "unverified"]]);
  });

  it("keeps the old phone when the new code is wrong", async () => {
    const { port, factors } = await signedInAtAal2();
    await startTotpReplacement(port, T0);
    expect(await confirmTotpReplacement(port, { factorId: "f1", rawCode: "000000", rateLimit: allow })).toEqual({ outcome: "invalid" });
    expect(factors.find((f) => f.id === "old")).toBeDefined();
    expect(port.adminDeleteFactor).not.toHaveBeenCalled();
  });

  it("removes the old phone only after the new one proves itself, then audits and alerts", async () => {
    const { port, factors } = await signedInAtAal2();
    await startTotpReplacement(port, T0);
    expect(await confirmTotpReplacement(port, { factorId: "f1", rawCode: "123 456", rateLimit: allow })).toEqual({ outcome: "replaced" });
    expect(factors.map((f) => f.id)).toEqual(["f1"]);
    expect(port.adminDeleteFactor).toHaveBeenCalledWith(USER.id, "old");
    expect(port.audit).toHaveBeenCalledWith({ action: "mfa_unenrolled", userId: USER.id, metadata: { factorId: "old", reason: "device_replaced" } });
    expect(port.securityAlert).toHaveBeenCalledWith({ kind: "authenticator_replaced", userId: USER.id, email: USER.email });
  });

  it("refuses a factor id that is not this replacement's pending factor", async () => {
    const { port } = await signedInAtAal2();
    expect(await confirmTotpReplacement(port, { factorId: "old", rawCode: "123456", rateLimit: allow })).toEqual({ outcome: "no_factor" });
    expect(await confirmTotpReplacement(port, { factorId: "f1", rawCode: "12", rateLimit: allow })).toEqual({ outcome: "malformed" });
  });

  it("is rate limited like any other code check", async () => {
    const { port } = await signedInAtAal2();
    await startTotpReplacement(port, T0);
    const denied = () => ({ allowed: false, retryAfterSeconds: 30 });
    expect(await confirmTotpReplacement(port, { factorId: "f1", rawCode: "123456", rateLimit: denied })).toEqual({ outcome: "rate_limited", retryAfterSeconds: 30 });
  });
});
