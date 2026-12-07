import { describe, expect, it, vi } from "vitest";
import { OTP_POLICY, hashOtpCode } from "@/features/auth-otp/otp-code";
import { issueOtp, verifyOtp } from "@/features/auth-otp/service";
import { memoryOtpStore } from "./helpers/otp-memory-store";

const PEPPER = "p".repeat(32);
const USER = "11111111-1111-4111-8111-111111111111";
const T0 = new Date("2026-12-07T10:00:00Z");

function setup(codes: string[] = ["123456"]) {
  const clock = { now: T0 };
  const { store, rows } = memoryOtpStore(clock);
  const queue = [...codes];
  const deps = {
    store,
    pepper: PEPPER,
    now: () => clock.now,
    generateCode: () => queue.shift() ?? "999999",
  };
  return { clock, store, rows, deps };
}

describe("issueOtp", () => {
  it("stores only the hash, with a ten-minute expiry, and returns the plain code for the email", async () => {
    const { rows, deps } = setup();
    const result = await issueOtp(deps, { userId: USER, purpose: "email_verify", ipAddress: "203.0.113.9" });

    expect(result).toEqual({
      ok: true,
      code: "123456",
      expiresAt: new Date(T0.getTime() + OTP_POLICY.ttlMs),
      cooldownSeconds: 60,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.codeHash).toBe(hashOtpCode({ userId: USER, purpose: "email_verify", code: "123456" }, PEPPER));
    expect(JSON.stringify(rows)).not.toContain("123456");
  });

  it("refuses a second send inside the cooldown and says how long to wait", async () => {
    const { clock, deps } = setup(["111111", "222222"]);
    await issueOtp(deps, { userId: USER, purpose: "email_verify", ipAddress: null });
    clock.now = new Date(T0.getTime() + 20_000);

    expect(await issueOtp(deps, { userId: USER, purpose: "email_verify", ipAddress: null })).toEqual({
      ok: false,
      reason: "cooldown",
      retryAfterSeconds: 40,
    });
  });

  it("keeps cooldowns separate per purpose", async () => {
    const { deps } = setup(["111111", "222222"]);
    await issueOtp(deps, { userId: USER, purpose: "email_verify", ipAddress: null });
    const recovery = await issueOtp(deps, { userId: USER, purpose: "mfa_recovery", ipAddress: null });
    expect(recovery.ok).toBe(true);
  });

  it("a new code makes the previous one unusable", async () => {
    const { clock, deps } = setup(["111111", "222222"]);
    await issueOtp(deps, { userId: USER, purpose: "email_verify", ipAddress: null });
    clock.now = new Date(T0.getTime() + 61_000);
    await issueOtp(deps, { userId: USER, purpose: "email_verify", ipAddress: null });

    expect(await verifyOtp(deps, { userId: USER, purpose: "email_verify", rawCode: "111111" })).toMatchObject({ outcome: "invalid" });
    expect(await verifyOtp(deps, { userId: USER, purpose: "email_verify", rawCode: "222222" })).toMatchObject({ outcome: "valid" });
  });

  it("sweeps stale codes older than a day, and a failing sweep never blocks the send", async () => {
    const { store, deps } = setup();
    vi.mocked(store.purgeStale).mockRejectedValueOnce(new Error("db down"));
    const result = await issueOtp(deps, { userId: USER, purpose: "email_verify", ipAddress: null });
    expect(result.ok).toBe(true);
    expect(store.purgeStale).toHaveBeenCalledWith(new Date(T0.getTime() - 24 * 60 * 60_000));
  });
});

describe("verifyOtp", () => {
  it("accepts the right code once, then treats it as used", async () => {
    const { deps } = setup();
    await issueOtp(deps, { userId: USER, purpose: "email_verify", ipAddress: null });

    expect(await verifyOtp(deps, { userId: USER, purpose: "email_verify", rawCode: "123 456" })).toEqual({ outcome: "valid", codeId: "c1" });
    expect(await verifyOtp(deps, { userId: USER, purpose: "email_verify", rawCode: "123456" })).toEqual({ outcome: "not_found" });
  });

  it("does not spend an attempt on input that is not six digits", async () => {
    const { rows, deps } = setup();
    await issueOtp(deps, { userId: USER, purpose: "email_verify", ipAddress: null });

    expect(await verifyOtp(deps, { userId: USER, purpose: "email_verify", rawCode: "12ab56" })).toEqual({ outcome: "malformed" });
    expect(rows[0]!.attemptCount).toBe(0);
  });

  it("locks the code after five wrong attempts, even if the sixth is right", async () => {
    const { deps } = setup();
    await issueOtp(deps, { userId: USER, purpose: "email_verify", ipAddress: null });

    const remaining: number[] = [];
    for (let i = 0; i < OTP_POLICY.maxAttempts; i += 1) {
      const result = await verifyOtp(deps, { userId: USER, purpose: "email_verify", rawCode: "000000" });
      if (result.outcome === "invalid") remaining.push(result.attemptsRemaining);
    }
    expect(remaining).toEqual([4, 3, 2, 1, 0]);
    expect(await verifyOtp(deps, { userId: USER, purpose: "email_verify", rawCode: "123456" })).toEqual({ outcome: "attempts_exceeded" });
  });

  it("caps parallel guesses at the attempt limit", async () => {
    const { deps } = setup();
    await issueOtp(deps, { userId: USER, purpose: "email_verify", ipAddress: null });

    const guesses = Array.from({ length: 50 }, (_, i) => String(i).padStart(6, "0"));
    const results = await Promise.all(guesses.map((rawCode) => verifyOtp(deps, { userId: USER, purpose: "email_verify", rawCode })));
    const compared = results.filter((result) => result.outcome === "invalid" || result.outcome === "valid");
    expect(compared).toHaveLength(OTP_POLICY.maxAttempts);
  });

  it("reports an expired code without comparing it", async () => {
    const { clock, deps } = setup();
    await issueOtp(deps, { userId: USER, purpose: "email_verify", ipAddress: null });
    clock.now = new Date(T0.getTime() + OTP_POLICY.ttlMs);

    expect(await verifyOtp(deps, { userId: USER, purpose: "email_verify", rawCode: "123456" })).toEqual({ outcome: "expired" });
  });

  it("does not accept a code issued for another purpose", async () => {
    const { deps } = setup();
    await issueOtp(deps, { userId: USER, purpose: "email_verify", ipAddress: null });

    expect(await verifyOtp(deps, { userId: USER, purpose: "mfa_recovery", rawCode: "123456" })).toEqual({ outcome: "not_found" });
  });

  it("lets only one of two simultaneous correct submissions through", async () => {
    const { deps } = setup();
    await issueOtp(deps, { userId: USER, purpose: "email_verify", ipAddress: null });

    const [a, b] = await Promise.all([
      verifyOtp(deps, { userId: USER, purpose: "email_verify", rawCode: "123456" }),
      verifyOtp(deps, { userId: USER, purpose: "email_verify", rawCode: "123456" }),
    ]);
    expect([a.outcome, b.outcome].filter((outcome) => outcome === "valid")).toHaveLength(1);
  });
});
