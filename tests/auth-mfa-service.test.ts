import { describe, expect, it, vi } from "vitest";
import { hashBackupCode, type BackupCodeStore } from "@/features/auth-mfa/backup-codes";
import {
  confirmMfaRecovery,
  redeemBackupCode,
  regenerateBackupCodes,
  confirmTotpReplacement,
  startTotpReplacement,
  requestMfaRecoveryCode,
  startTotpEnrollment,
  verifyTotpCode,
  type MfaFactor,
  type MfaPort,
  type TotpFailureGuard,
} from "@/features/auth-mfa/mfa-service";
import { memoryOtpStore } from "./helpers/otp-memory-store";
import { memoryRecoveryStore } from "./helpers/recovery-memory-store";

const USER = { id: "11111111-1111-4111-8111-111111111111", email: "sari@instansi.go.id", fullName: "Sari Wulandari", role: "soc_analyst" as const };
const ALERT_TO = { userId: USER.id, email: USER.email };

/** Never locked; counts failures so a test can push the account to a threshold. */
function failureGuard(start = 0, lockedAfter = Infinity) {
  let failures = start;
  const guard: TotpFailureGuard = {
    lockedFor: vi.fn(async () => (failures >= lockedAfter ? 600 : 0)),
    record: vi.fn(async () => ({ hourlyFailures: ++failures })),
    notifySoc: vi.fn(async () => {}),
  };
  return guard;
}
const open = failureGuard();

function backupStore() {
  const store: BackupCodeStore = { replaceAll: vi.fn(async () => {}), redeem: vi.fn(async () => false), remaining: vi.fn(async () => 10) };
  return { store, pepper: "p".repeat(32) };
}
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
const T0 = new Date("2026-12-07T10:00:00Z");

function fakePort(options: { factors?: MfaFactor[]; user?: typeof USER | null; validCode?: string } = {}) {
  const factors: MfaFactor[] = [...(options.factors ?? [])];
  const validCode = options.validCode ?? "123456";
  let seq = 0;
  const level = () => (factors.some((f) => f.status === "verified") ? "aal2" : "aal1");
  let current: "aal1" | "aal2" = "aal1";
  let totpVerifiedAt: Date | null = null;

  const port: MfaPort = {
    getUser: vi.fn(async () => (options.user === undefined ? USER : options.user)),
    getAssurance: vi.fn(async () => ({ currentLevel: current, nextLevel: level(), totpVerifiedAt })),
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
      totpVerifiedAt = T0;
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
    expect(await verifyTotpCode(port, { factorId: "f9", rawCode: "123 456", rateLimit: allow, failures: open })).toEqual({ outcome: "verified", enrolled: true });
    expect(port.audit).toHaveBeenCalledWith({ action: "mfa_enrolled", userId: USER.id, metadata: { factorId: "f9" } });
  });

  it("hands out the first set of backup codes when an authenticator is enrolled, not at sign-in", async () => {
    const { port } = fakePort({ factors: [{ id: "f9", factorType: "totp", status: "unverified" }] });
    const backupCodes = backupStore();
    const enrolled = await verifyTotpCode(port, { factorId: "f9", rawCode: "123456", rateLimit: allow, failures: open, backupCodes });
    expect(enrolled).toMatchObject({ outcome: "verified", enrolled: true });
    expect(enrolled.outcome === "verified" && enrolled.backupCodes).toHaveLength(10);
    expect(backupCodes.store.replaceAll).toHaveBeenCalledTimes(1);

    const signIn = await verifyTotpCode(port, { rawCode: "123456", rateLimit: allow, failures: open, backupCodes });
    expect(signIn).toEqual({ outcome: "verified", enrolled: false });
    expect(backupCodes.store.replaceAll).toHaveBeenCalledTimes(1);
  });

  it("still completes enrolment when the backup codes cannot be stored", async () => {
    const { port } = fakePort({ factors: [{ id: "f9", factorType: "totp", status: "unverified" }] });
    const backupCodes = backupStore();
    vi.mocked(backupCodes.store.replaceAll).mockRejectedValueOnce(new Error("db down"));
    expect(await verifyTotpCode(port, { factorId: "f9", rawCode: "123456", rateLimit: allow, failures: open, backupCodes })).toEqual({
      outcome: "verified",
      enrolled: true,
    });
  });

  it("uses the verified factor at sign-in and audits the verification", async () => {
    const { port } = fakePort({ factors: [{ id: "v1", factorType: "totp", status: "verified" }] });
    expect(await verifyTotpCode(port, { rawCode: "123456", rateLimit: allow, failures: open })).toEqual({ outcome: "verified", enrolled: false });
    expect(port.challengeAndVerify).toHaveBeenCalledWith("v1", "123456");
    expect(port.audit).toHaveBeenCalledWith({ action: "mfa_verified", userId: USER.id, metadata: { factorId: "v1" } });
  });

  it("audits a wrong code as a failure", async () => {
    const { port } = fakePort({ factors: [{ id: "v1", factorType: "totp", status: "verified" }] });
    expect(await verifyTotpCode(port, { rawCode: "000000", rateLimit: allow, failures: open })).toEqual({ outcome: "invalid" });
    expect(port.audit).toHaveBeenCalledWith({ action: "mfa_failed", userId: USER.id, metadata: { factorId: "v1" } });
  });

  it("will not verify a factor id that is not this user's", async () => {
    const { port } = fakePort({ factors: [{ id: "v1", factorType: "totp", status: "verified" }] });
    expect(await verifyTotpCode(port, { factorId: "someone-else", rawCode: "123456", rateLimit: allow, failures: open })).toEqual({ outcome: "no_factor" });
    expect(port.challengeAndVerify).not.toHaveBeenCalled();
  });

  it("checks the format before spending a rate-limit slot or calling Supabase", async () => {
    const { port } = fakePort({ factors: [{ id: "v1", factorType: "totp", status: "verified" }] });
    const rateLimit = vi.fn(allow);
    expect(await verifyTotpCode(port, { rawCode: "12ab", rateLimit, failures: open })).toEqual({ outcome: "malformed" });
    expect(rateLimit).not.toHaveBeenCalled();
    expect(port.challengeAndVerify).not.toHaveBeenCalled();
  });

  it("stops at the per-user rate limit", async () => {
    const { port } = fakePort({ factors: [{ id: "v1", factorType: "totp", status: "verified" }] });
    const result = await verifyTotpCode(port, { rawCode: "123456", rateLimit: () => ({ allowed: false, retryAfterSeconds: 90 }), failures: open });
    expect(result).toEqual({ outcome: "rate_limited", retryAfterSeconds: 90 });
    expect(port.challengeAndVerify).not.toHaveBeenCalled();
  });

  it("refuses while locked, without spending a rate-limit slot or asking Supabase", async () => {
    const { port } = fakePort({ factors: [{ id: "v1", factorType: "totp", status: "verified" }] });
    const rateLimit = vi.fn(allow);
    const locked = failureGuard(15, 15);
    expect(await verifyTotpCode(port, { rawCode: "123456", rateLimit, failures: locked })).toEqual({ outcome: "locked", retryAfterSeconds: 600 });
    expect(rateLimit).not.toHaveBeenCalled();
    expect(port.challengeAndVerify).not.toHaveBeenCalled();
  });

  it("alerts the owner, the audit log and the SOC chat exactly once, at the fifth failure", async () => {
    const { port } = fakePort({ factors: [{ id: "v1", factorType: "totp", status: "verified" }] });
    const guard = failureGuard(3);

    await verifyTotpCode(port, { rawCode: "000000", rateLimit: allow, failures: guard });
    expect(port.securityAlert).not.toHaveBeenCalled();

    await verifyTotpCode(port, { rawCode: "000000", rateLimit: allow, failures: guard });
    expect(port.securityAlert).toHaveBeenCalledWith({ kind: "totp_failures", ...ALERT_TO });
    expect(port.audit).toHaveBeenCalledWith({ action: "mfa_failure_alert", userId: USER.id, metadata: { failures: "5" } });
    expect(guard.notifySoc).toHaveBeenCalledWith({ fullName: USER.fullName, email: USER.email }, 5);

    await verifyTotpCode(port, { rawCode: "000000", rateLimit: allow, failures: guard });
    expect(port.securityAlert).toHaveBeenCalledTimes(1);
    expect(guard.notifySoc).toHaveBeenCalledTimes(1);
  });

  it("audits the failure that locks the account", async () => {
    const { port } = fakePort({ factors: [{ id: "v1", factorType: "totp", status: "verified" }] });
    const guard = failureGuard(14, 15);
    expect(await verifyTotpCode(port, { rawCode: "000000", rateLimit: allow, failures: guard })).toEqual({ outcome: "invalid" });
    expect(port.audit).toHaveBeenCalledWith({ action: "mfa_locked", userId: USER.id, metadata: { retryAfterSeconds: "600" } });
  });

  it("does not count a right code as a failure", async () => {
    const { port } = fakePort({ factors: [{ id: "v1", factorType: "totp", status: "verified" }] });
    const guard = failureGuard();
    await verifyTotpCode(port, { rawCode: "123456", rateLimit: allow, failures: guard });
    expect(guard.record).not.toHaveBeenCalled();
  });

  it("reports a missing session or a missing factor", async () => {
    expect(await verifyTotpCode(fakePort({ user: null }).port, { rawCode: "123456", rateLimit: allow, failures: open })).toEqual({ outcome: "no_session" });
    expect(await verifyTotpCode(fakePort().port, { rawCode: "123456", rateLimit: allow, failures: open })).toEqual({ outcome: "no_factor" });
  });
});

describe("MFA recovery by email", () => {
  function recoveryDeps(port: MfaPort) {
    const clock = { now: T0 };
    const { store } = memoryOtpStore(clock);
    const sendCode = vi.fn(async () => {});
    const recovery = memoryRecoveryStore(clock).store;
    return {
      clock,
      sendCode,
      deps: {
        port,
        otp: { store, pepper: "p".repeat(32), now: () => clock.now, generateCode: () => "654321" },
        sendCode,
        recovery,
        cancelUrl: (token: string) => `https://guardians.example/login/otp/batal-pemulihan#token=${token}`,
        context: { ipAddress: "203.0.113.7", device: "Chrome di Windows" },
      },
    };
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

  it("schedules the removal 24 hours out after the right code, and keeps the authenticator until then", async () => {
    const { port, factors } = fakePort({ factors: [{ id: "v1", factorType: "totp", status: "verified" }] });
    const { deps } = recoveryDeps(port);
    await requestMfaRecoveryCode(deps, { ipAddress: null });

    expect(await confirmMfaRecovery(deps, { rawCode: "654321" })).toEqual({
      outcome: "scheduled",
      executeAfter: new Date(T0.getTime() + 24 * 3_600_000),
    });
    expect(factors).toHaveLength(1);
    expect(port.adminDeleteFactor).not.toHaveBeenCalled();
    expect(port.audit).toHaveBeenCalledWith({ action: "mfa_recovery_scheduled", userId: USER.id });
    expect(port.securityAlert).toHaveBeenCalledWith({
      kind: "recovery_scheduled",
      ...ALERT_TO,
      action: { label: "Batalkan Pemulihan", url: expect.stringMatching(/batal-pemulihan#token=[A-Za-z0-9_-]{43}$/) },
    });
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
    await verifyTotpCode(port, { factorId: started.ok ? started.factorId : "", rawCode: "123456", rateLimit: () => ({ allowed: true, retryAfterSeconds: 0 }), failures: open });
    expect(port.securityAlert).toHaveBeenCalledWith({ kind: "authenticator_added", ...ALERT_TO });

    vi.mocked(port.securityAlert).mockClear();
    await verifyTotpCode(port, { rawCode: "123456", rateLimit: () => ({ allowed: true, retryAfterSeconds: 0 }), failures: open });
    expect(port.securityAlert).not.toHaveBeenCalled();
  });

  it("tells the owner when email recovery schedules a removal", async () => {
    const { port } = fakePort({ factors: [{ id: "f9", factorType: "totp", status: "verified" }] });
    const clock = { now: T0 };
    const deps = {
      port,
      otp: { store: memoryOtpStore(clock).store, pepper: "p".repeat(32), now: () => T0, generateCode: () => "654321" },
      sendCode: vi.fn(async () => {}),
      recovery: memoryRecoveryStore(clock).store,
      cancelUrl: () => null,
      context: { ipAddress: null, device: "Perangkat tidak dikenali" },
    };
    await requestMfaRecoveryCode(deps, { ipAddress: null });
    await confirmMfaRecovery(deps, { rawCode: "654321" });
    expect(port.securityAlert).toHaveBeenCalledWith({ kind: "recovery_scheduled", ...ALERT_TO });
  });
});

describe("replacing the authenticator with a new phone", () => {
  const allow = () => ({ allowed: true, retryAfterSeconds: 0 });

  async function signedInAtAal2() {
    const env = fakePort({ factors: [{ id: "old", factorType: "totp", status: "verified" }] });
    await verifyTotpCode(env.port, { rawCode: "123456", rateLimit: allow, failures: open });
    return env;
  }

  it("only starts from a session that has already passed the code step", async () => {
    const { port } = fakePort({ factors: [{ id: "old", factorType: "totp", status: "verified" }] });
    expect(await startTotpReplacement(port, T0)).toEqual({ ok: false, reason: "step_up_required" });
    expect(port.enrollTotp).not.toHaveBeenCalled();
  });

  it("asks for a fresh code when the last one is more than five minutes old", async () => {
    const { port } = await signedInAtAal2();
    const sixMinutesLater = new Date(T0.getTime() + 6 * 60_000);
    expect(await startTotpReplacement(port, sixMinutesLater)).toEqual({ ok: false, reason: "step_up_required" });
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
    expect(await confirmTotpReplacement(port, { factorId: "f1", rawCode: "000000", rateLimit: allow, failures: open })).toEqual({ outcome: "invalid" });
    expect(factors.find((f) => f.id === "old")).toBeDefined();
    expect(port.adminDeleteFactor).not.toHaveBeenCalled();
  });

  it("removes the old phone only after the new one proves itself, then audits and alerts", async () => {
    const { port, factors } = await signedInAtAal2();
    await startTotpReplacement(port, T0);
    expect(await confirmTotpReplacement(port, { factorId: "f1", rawCode: "123 456", rateLimit: allow, failures: open })).toEqual({ outcome: "replaced" });
    expect(factors.map((f) => f.id)).toEqual(["f1"]);
    expect(port.adminDeleteFactor).toHaveBeenCalledWith(USER.id, "old");
    expect(port.audit).toHaveBeenCalledWith({ action: "mfa_unenrolled", userId: USER.id, metadata: { factorId: "old", reason: "device_replaced" } });
    expect(port.securityAlert).toHaveBeenCalledWith({ kind: "authenticator_replaced", ...ALERT_TO });
  });

  it("refuses a factor id that is not this replacement's pending factor", async () => {
    const { port } = await signedInAtAal2();
    expect(await confirmTotpReplacement(port, { factorId: "old", rawCode: "123456", rateLimit: allow, failures: open })).toEqual({ outcome: "no_factor" });
    expect(await confirmTotpReplacement(port, { factorId: "f1", rawCode: "12", rateLimit: allow, failures: open })).toEqual({ outcome: "malformed" });
  });

  it("counts a wrong new-phone code toward the failure lock, and honours the lock", async () => {
    const { port } = await signedInAtAal2();
    await startTotpReplacement(port, T0);
    const guard = failureGuard();
    await confirmTotpReplacement(port, { factorId: "f1", rawCode: "000000", rateLimit: allow, failures: guard });
    expect(guard.record).toHaveBeenCalledWith(USER.id);

    const locked = failureGuard(15, 15);
    expect(await confirmTotpReplacement(port, { factorId: "f1", rawCode: "123456", rateLimit: allow, failures: locked })).toEqual({ outcome: "locked", retryAfterSeconds: 600 });
  });

  it("is rate limited like any other code check", async () => {
    const { port } = await signedInAtAal2();
    await startTotpReplacement(port, T0);
    const denied = () => ({ allowed: false, retryAfterSeconds: 30 });
    expect(await confirmTotpReplacement(port, { factorId: "f1", rawCode: "123456", rateLimit: denied, failures: open })).toEqual({ outcome: "rate_limited", retryAfterSeconds: 30 });
  });
});

describe("regenerateBackupCodes", () => {
  const allow = () => ({ allowed: true, retryAfterSeconds: 0 });

  async function signedInAtAal2() {
    const env = fakePort({ factors: [{ id: "v1", factorType: "totp", status: "verified" }] });
    await verifyTotpCode(env.port, { rawCode: "123456", rateLimit: allow, failures: open });
    return env;
  }

  it("replaces the set, audits it and tells the owner", async () => {
    const { port } = await signedInAtAal2();
    const deps = backupStore();
    const result = await regenerateBackupCodes(port, deps, { now: T0, rateLimit: allow });
    expect(result.ok && result.codes).toHaveLength(10);
    expect(deps.store.replaceAll).toHaveBeenCalledWith(USER.id, expect.any(Array));
    expect(port.audit).toHaveBeenCalledWith({ action: "mfa_backup_codes_generated", userId: USER.id });
    expect(port.securityAlert).toHaveBeenCalledWith({ kind: "backup_codes_generated", ...ALERT_TO });
  });

  it("asks for a fresh code first, and refuses without an authenticator or a session", async () => {
    const { port } = await signedInAtAal2();
    const deps = backupStore();
    expect(await regenerateBackupCodes(port, deps, { now: new Date(T0.getTime() + 6 * 60_000), rateLimit: allow })).toEqual({
      ok: false,
      reason: "step_up_required",
    });
    expect(await regenerateBackupCodes(fakePort().port, deps, { now: T0, rateLimit: allow })).toEqual({ ok: false, reason: "not_enrolled" });
    expect(await regenerateBackupCodes(fakePort({ user: null }).port, deps, { now: T0, rateLimit: allow })).toEqual({ ok: false, reason: "no_session" });
    expect(deps.store.replaceAll).not.toHaveBeenCalled();
  });

  it("is rate limited per user", async () => {
    const { port } = await signedInAtAal2();
    const deps = backupStore();
    expect(await regenerateBackupCodes(port, deps, { now: T0, rateLimit: () => ({ allowed: false, retryAfterSeconds: 120 }) })).toEqual({
      ok: false,
      reason: "rate_limited",
      retryAfterSeconds: 120,
    });
  });
});

describe("redeemBackupCode", () => {
  const allow = () => ({ allowed: true, retryAfterSeconds: 0 });
  const PEPPER = "p".repeat(32);
  const GOOD = "ABCDE-FGHJK";

  /** A store holding one unused code, with the same atomic "only once" rule as the database. */
  function oneCodeStore() {
    const unused = new Set([hashBackupCode(USER.id, "ABCDEFGHJK", PEPPER)]);
    const store: BackupCodeStore = {
      replaceAll: vi.fn(async () => {}),
      redeem: vi.fn(async (_userId: string, hash: string) => unused.delete(hash)),
      remaining: vi.fn(async () => unused.size),
    };
    return store;
  }

  const enrolled = () => fakePort({ factors: [{ id: "v1", factorType: "totp", status: "verified" }, { id: "u1", factorType: "totp", status: "unverified" }] });

  it("removes every authenticator, audits and alerts, then sends the person to enrol a new one", async () => {
    const { port, factors } = enrolled();
    const store = oneCodeStore();
    expect(await redeemBackupCode({ port, store, pepper: PEPPER }, { rawCode: "abcde fghjk", rateLimit: allow })).toEqual({ outcome: "recovered" });
    expect(factors).toEqual([]);
    expect(port.audit).toHaveBeenCalledWith({ action: "mfa_backup_code_used", userId: USER.id });
    expect(port.audit).toHaveBeenCalledWith({ action: "mfa_unenrolled", userId: USER.id, metadata: { factorId: "v1", reason: "backup_code" } });
    expect(port.securityAlert).toHaveBeenCalledWith({ kind: "backup_code_used", ...ALERT_TO });
  });

  it("accepts each code once, even when two requests race", async () => {
    const store = oneCodeStore();
    const deps = { port: enrolled().port, store, pepper: PEPPER };
    const results = await Promise.all([
      redeemBackupCode(deps, { rawCode: GOOD, rateLimit: allow }),
      redeemBackupCode(deps, { rawCode: GOOD, rateLimit: allow }),
    ]);
    expect(results.map((r) => r.outcome).sort()).toEqual(["invalid", "recovered"]);
  });

  it("keeps the authenticator on a wrong code and audits the failure", async () => {
    const { port, factors } = enrolled();
    expect(await redeemBackupCode({ port, store: oneCodeStore(), pepper: PEPPER }, { rawCode: "ZZZZZ-ZZZZZ", rateLimit: allow })).toEqual({
      outcome: "invalid",
    });
    expect(factors).toHaveLength(2);
    expect(port.adminDeleteFactor).not.toHaveBeenCalled();
    expect(port.audit).toHaveBeenCalledWith({ action: "mfa_failed", userId: USER.id, metadata: { method: "backup_code" } });
  });

  it("checks the format before spending a rate-limit slot, and honours the limit", async () => {
    const store = oneCodeStore();
    const rateLimit = vi.fn(allow);
    expect(await redeemBackupCode({ port: enrolled().port, store, pepper: PEPPER }, { rawCode: "123456", rateLimit })).toEqual({ outcome: "malformed" });
    expect(rateLimit).not.toHaveBeenCalled();
    expect(
      await redeemBackupCode({ port: enrolled().port, store, pepper: PEPPER }, { rawCode: GOOD, rateLimit: () => ({ allowed: false, retryAfterSeconds: 300 }) }),
    ).toEqual({ outcome: "rate_limited", retryAfterSeconds: 300 });
    expect(store.redeem).not.toHaveBeenCalled();
  });

  it("needs a session and an authenticator to recover", async () => {
    const store = oneCodeStore();
    expect(await redeemBackupCode({ port: fakePort({ user: null }).port, store, pepper: PEPPER }, { rawCode: GOOD, rateLimit: allow })).toEqual({
      outcome: "no_session",
    });
    expect(await redeemBackupCode({ port: fakePort().port, store, pepper: PEPPER }, { rawCode: GOOD, rateLimit: allow })).toEqual({
      outcome: "not_enrolled",
    });
    expect(store.redeem).not.toHaveBeenCalled();
  });
});

describe("a pending email recovery ends when the owner proves access", () => {
  const allow = () => ({ allowed: true, retryAfterSeconds: 0 });
  const verified = () => fakePort({ factors: [{ id: "v1", factorType: "totp", status: "verified" }] });

  async function withPending() {
    const env = memoryRecoveryStore({ now: T0 });
    await env.store.schedule({ userId: USER.id, cancelTokenHash: "h".repeat(64), ipAddress: null, device: null });
    return env;
  }

  it("cancels it on a sign-in with the authenticator, with an audit reason and an email", async () => {
    const { port } = verified();
    const { store, rows } = await withPending();
    expect(await verifyTotpCode(port, { rawCode: "123456", rateLimit: allow, failures: open, recovery: store })).toEqual({
      outcome: "verified",
      enrolled: false,
    });
    expect(rows[0]?.status).toBe("cancelled");
    expect(port.audit).toHaveBeenCalledWith({ action: "mfa_recovery_cancelled", userId: USER.id, metadata: { reason: "totp_verified" } });
    expect(port.securityAlert).toHaveBeenCalledWith({ kind: "recovery_cancelled", ...ALERT_TO });
  });

  it("leaves it alone on a wrong code", async () => {
    const { port } = verified();
    const { store, rows } = await withPending();
    await verifyTotpCode(port, { rawCode: "000000", rateLimit: allow, failures: failureGuard(), recovery: store });
    expect(rows[0]?.status).toBe("pending");
  });

  it("says nothing when no recovery was pending", async () => {
    const { port } = verified();
    const { store } = memoryRecoveryStore({ now: T0 });
    await verifyTotpCode(port, { rawCode: "123456", rateLimit: allow, failures: open, recovery: store });
    expect(port.securityAlert).not.toHaveBeenCalled();
    expect(port.audit).not.toHaveBeenCalledWith(expect.objectContaining({ action: "mfa_recovery_cancelled" }));
  });

  it("still signs the person in when the recovery store is down", async () => {
    const { port } = verified();
    const recovery = { cancelPending: vi.fn(async () => Promise.reject(new Error("db down"))) };
    expect(await verifyTotpCode(port, { rawCode: "123456", rateLimit: allow, failures: open, recovery })).toEqual({
      outcome: "verified",
      enrolled: false,
    });
  });

  it("cancels it when a backup code is redeemed", async () => {
    const { port } = verified();
    const { store: recovery, rows } = await withPending();
    const PEPPER = "p".repeat(32);
    const store: BackupCodeStore = {
      replaceAll: vi.fn(async () => {}),
      redeem: vi.fn(async (_userId: string, hash: string) => hash === hashBackupCode(USER.id, "ABCDEFGHJK", PEPPER)),
      remaining: vi.fn(async () => 9),
    };
    expect(await redeemBackupCode({ port, store, pepper: PEPPER, recovery }, { rawCode: "ABCDE-FGHJK", rateLimit: allow })).toEqual({
      outcome: "recovered",
    });
    expect(rows[0]?.status).toBe("cancelled");
    expect(port.audit).toHaveBeenCalledWith({ action: "mfa_recovery_cancelled", userId: USER.id, metadata: { reason: "backup_code" } });
  });
});
