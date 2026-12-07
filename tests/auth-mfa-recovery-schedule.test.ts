import { describe, expect, it, vi } from "vitest";
import {
  cancelOwnRecovery,
  cancelRecoveryByToken,
  completeMfaRecovery,
  confirmMfaRecovery,
  recoveryStatus,
  requestMfaRecoveryCode,
  type MfaFactor,
  type MfaPort,
  type MfaUser,
} from "@/features/auth-mfa/mfa-service";
import { cancelRecoveryUrl, hashCancelToken, newCancelToken } from "@/features/auth-mfa/recovery-schedule";
import { memoryOtpStore } from "./helpers/otp-memory-store";
import { memoryRecoveryStore } from "./helpers/recovery-memory-store";

const T0 = new Date("2026-12-08T10:00:00Z");
const DAY = 24 * 3_600_000;
const ANALYST: MfaUser = { id: "11111111-1111-4111-8111-111111111111", email: "sari@instansi.go.id", fullName: "Sari", role: "soc_analyst" };
const ADMIN: MfaUser = { ...ANALYST, role: "admin" };

function setup(user: MfaUser | null = ANALYST) {
  const factors: MfaFactor[] = [{ id: "v1", factorType: "totp", status: "verified" }];
  const port: MfaPort = {
    getUser: vi.fn(async () => user),
    getAssurance: vi.fn(async () => ({ currentLevel: "aal1", nextLevel: "aal2" })),
    listFactors: vi.fn(async () => factors.map((f) => ({ ...f }))),
    enrollTotp: vi.fn(),
    challengeAndVerify: vi.fn(),
    adminDeleteFactor: vi.fn(async (_userId: string, factorId: string) => {
      factors.splice(factors.findIndex((f) => f.id === factorId), 1);
    }),
    audit: vi.fn(async () => {}),
    securityAlert: vi.fn(async () => {}),
  };
  const clock = { now: T0 };
  const recovery = memoryRecoveryStore(clock, { [ANALYST.id]: ANALYST.email });
  const sendCode = vi.fn(async () => {});
  const deps = {
    port,
    otp: { store: memoryOtpStore(clock).store, pepper: "p".repeat(32), now: () => clock.now, generateCode: () => "654321" },
    sendCode,
    recovery: recovery.store,
    cancelUrl: (token: string) => cancelRecoveryUrl("https://guardians.example", token),
    context: { ipAddress: "203.0.113.7", device: "Chrome di Windows" },
  };
  return { port, factors, clock, deps, sendCode, rows: recovery.rows };
}

async function scheduled(env = setup()) {
  await requestMfaRecoveryCode(env.deps, { ipAddress: null });
  await confirmMfaRecovery(env.deps, { rawCode: "654321" });
  return env;
}

describe("cancel tokens", () => {
  it("are 43 base64url characters, stored only as a SHA-256 hash", () => {
    const { token, hash } = newCancelToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashCancelToken(token)).toBe(hash);
    expect(hashCancelToken("short")).toBeNull();
  });

  it("travel in the URL fragment, which browsers never send to the server", () => {
    expect(cancelRecoveryUrl("https://guardians.example/", "abc")).toBe("https://guardians.example/login/otp/batal-pemulihan#token=abc");
  });
});

describe("admins cannot recover by email", () => {
  it("refuses before any code is issued or sent", async () => {
    const env = setup(ADMIN);
    expect(await requestMfaRecoveryCode(env.deps, { ipAddress: null })).toEqual({ status: "admin_blocked" });
    expect(env.sendCode).not.toHaveBeenCalled();
    expect(await recoveryStatus(env.deps)).toEqual({ state: "admin_blocked" });
    expect(await completeMfaRecovery(env.deps)).toEqual({ outcome: "admin_blocked" });
  });
});

describe("completing a scheduled recovery", () => {
  it("refuses before the 24 hours are up, and keeps the authenticator", async () => {
    const env = await scheduled();
    env.clock.now = new Date(T0.getTime() + DAY - 1_000);
    expect(await completeMfaRecovery(env.deps)).toEqual({ outcome: "not_ready" });
    expect(env.factors).toHaveLength(1);
  });

  it("removes every authenticator once the delay has passed, audits it and tells the owner", async () => {
    const env = await scheduled();
    env.clock.now = new Date(T0.getTime() + DAY);
    expect(await completeMfaRecovery(env.deps)).toEqual({ outcome: "recovered" });
    expect(env.factors).toEqual([]);
    expect(env.port.audit).toHaveBeenCalledWith({ action: "mfa_recovery_used", userId: ANALYST.id });
    expect(env.port.audit).toHaveBeenCalledWith({ action: "mfa_unenrolled", userId: ANALYST.id, metadata: { factorId: "v1", reason: "email_recovery" } });
    expect(env.port.securityAlert).toHaveBeenCalledWith({ kind: "authenticator_recovered", userId: ANALYST.id, email: ANALYST.email });
    expect(await completeMfaRecovery(env.deps)).toEqual({ outcome: "none" });
  });

  it("has nothing to complete without a request, or without a session", async () => {
    expect(await completeMfaRecovery(setup().deps)).toEqual({ outcome: "none" });
    expect(await completeMfaRecovery(setup(null).deps)).toEqual({ outcome: "no_session" });
  });
});

describe("recoveryStatus", () => {
  it("reports none, then pending with the time, then ready", async () => {
    const env = setup();
    expect(await recoveryStatus(env.deps)).toEqual({ state: "none" });
    await scheduled(env);
    const executeAfter = new Date(T0.getTime() + DAY);
    expect(await recoveryStatus(env.deps)).toEqual({ state: "pending", executeAfter, ready: false });
    env.clock.now = executeAfter;
    expect(await recoveryStatus(env.deps, executeAfter)).toEqual({ state: "pending", executeAfter, ready: true });
  });
});

describe("cancelling", () => {
  it("cancels by the emailed token without a session, once, and tells the owner", async () => {
    const env = await scheduled();
    const url = vi.mocked(env.port.securityAlert).mock.calls[0]![0].action!.url;
    const token = url.split("#token=")[1]!;

    expect(await cancelRecoveryByToken(env.deps, token)).toBe("cancelled");
    expect(env.port.audit).toHaveBeenCalledWith({ action: "mfa_recovery_cancelled", userId: ANALYST.id, metadata: { reason: "token" } });
    expect(env.port.securityAlert).toHaveBeenCalledWith({ kind: "recovery_cancelled", userId: ANALYST.id, email: ANALYST.email });
    expect(await cancelRecoveryByToken(env.deps, token)).toBe("not_found");

    env.clock.now = new Date(T0.getTime() + DAY);
    expect(await completeMfaRecovery(env.deps)).toEqual({ outcome: "none" });
    expect(env.factors).toHaveLength(1);
  });

  it("answers a wrong or malformed token the same way", async () => {
    const env = await scheduled();
    expect(await cancelRecoveryByToken(env.deps, "x".repeat(43))).toBe("not_found");
    expect(await cancelRecoveryByToken(env.deps, "not-a-token")).toBe("not_found");
  });

  it("lets the signed-in person cancel their own request", async () => {
    const env = await scheduled();
    expect(await cancelOwnRecovery(env.deps)).toBe("cancelled");
    expect(await cancelOwnRecovery(env.deps)).toBe("not_found");
    expect(await cancelOwnRecovery(setup(null).deps)).toBe("no_session");
  });

  it("restarts the clock when a new code is confirmed, so the newest request always gets the full delay", async () => {
    const env = await scheduled();
    env.clock.now = new Date(T0.getTime() + 20 * 3_600_000);
    await requestMfaRecoveryCode(env.deps, { ipAddress: null });
    await confirmMfaRecovery(env.deps, { rawCode: "654321" });
    env.clock.now = new Date(T0.getTime() + DAY);
    expect(await completeMfaRecovery(env.deps)).toEqual({ outcome: "not_ready" });
    expect(env.rows.filter((row) => row.status === "pending")).toHaveLength(1);
  });
});
