import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MfaFactor, MfaPort } from "@/features/auth-mfa/mfa-service";
import { memoryOtpStore } from "./helpers/otp-memory-store";
import { memoryRecoveryStore } from "./helpers/recovery-memory-store";

const USER = { id: "11111111-1111-4111-8111-111111111111", email: "sari@instansi.go.id", fullName: "Sari Wulandari", role: "soc_analyst" as const };

const state = vi.hoisted(() => ({
  configured: true,
  port: null as unknown,
  store: null as unknown,
  recovery: null as unknown,
  clock: { now: new Date() },
  sendCode: null as unknown as (input: unknown) => Promise<void>,
  notEnabled: false,
}));

vi.mock("@/lib/db/connection-mode", () => ({
  isSupabaseConfigured: () => state.configured,
  isSupabaseAdminConfigured: () => state.configured,
}));
vi.mock("@/features/auth-mfa/supabase-mfa-port", () => ({
  createSupabaseMfaPort: async () => {
    if (state.notEnabled) {
      const { MfaNotEnabledError } = await import("@/features/auth-mfa/mfa-errors");
      throw new MfaNotEnabledError();
    }
    return state.port;
  },
}));
vi.mock("@/features/auth-otp/supabase-store", () => ({ createSupabaseOtpStore: () => state.store }));
vi.mock("@/features/auth-mfa/supabase-recovery-store", () => ({ createSupabaseRecoveryStore: () => state.recovery }));
vi.mock("@/lib/email/config", () => ({ getEmailConfig: () => ({ appUrl: "https://guardians.example" }) }));
vi.mock("@/features/auth-otp/config", () => ({ getOtpConfig: () => ({ pepper: "p".repeat(32) }) }));
vi.mock("@/features/auth-otp/otp-code", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/features/auth-otp/otp-code")>();
  return { ...real, generateOtpCode: () => "654321" };
});
vi.mock("@/lib/email/otp-code", () => ({ sendOtpCodeEmail: (input: unknown) => state.sendCode(input) }));
vi.mock("@/lib/logger", () => ({ createChildLogger: () => ({ warn: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

import { POST as enroll } from "@/app/api/auth/mfa/enroll/route";
import { POST as recoverCancel } from "@/app/api/auth/mfa/recover/cancel/route";
import { POST as recoverComplete } from "@/app/api/auth/mfa/recover/complete/route";
import { POST as recoverConfirm } from "@/app/api/auth/mfa/recover/confirm/route";
import { GET as recoverStatus } from "@/app/api/auth/mfa/recover/status/route";
import { POST as recoverSend } from "@/app/api/auth/mfa/recover/send/route";
import { POST as verify } from "@/app/api/auth/mfa/verify/route";
import { POST as replaceConfirm } from "@/app/api/auth/mfa/replace/confirm/route";
import { POST as replaceStart } from "@/app/api/auth/mfa/replace/start/route";
import {
  mfaRecoveryCancelIpRateLimiter,
  mfaRecoveryConfirmIpRateLimiter,
  mfaRecoverySendRateLimiter,
  mfaVerifyRateLimiter,
} from "@/lib/auth/shared-rate-limiter";

let factors: MfaFactor[];
let port: MfaPort;

function post(body: unknown = {}, headers: Record<string, string> = {}) {
  return new Request("http://localhost:3000/api/auth/mfa/x", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:3000", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  mfaVerifyRateLimiter.reset();
  mfaRecoverySendRateLimiter.reset();
  mfaRecoveryConfirmIpRateLimiter.reset();
  mfaRecoveryCancelIpRateLimiter.reset();
  state.configured = true;
  state.notEnabled = false;
  state.clock = { now: new Date() };
  state.store = memoryOtpStore({ now: new Date() }).store;
  state.recovery = memoryRecoveryStore(state.clock, { [USER.id]: USER.email }).store;
  state.sendCode = vi.fn(async () => {});
  factors = [];
  port = {
    getUser: vi.fn(async () => USER),
    getAssurance: vi.fn(async () => ({ currentLevel: "aal1", nextLevel: "aal1" })),
    listFactors: vi.fn(async () => factors.map((f) => ({ ...f }))),
    enrollTotp: vi.fn(async () => {
      factors.push({ id: "f1", factorType: "totp", status: "unverified" });
      return { factorId: "f1", qrCode: '<svg xmlns="http://www.w3.org/2000/svg"></svg>', secret: "JBSWY3DPEHPK3PXP" };
    }),
    challengeAndVerify: vi.fn(async (_id: string, code: string) => code === "123456"),
    adminDeleteFactor: vi.fn(async (_u: string, id: string) => {
      factors = factors.filter((f) => f.id !== id);
    }),
    audit: vi.fn(async () => {}),
    securityAlert: vi.fn(async () => {}),
  };
  state.port = port;
});

describe("POST /api/auth/mfa/enroll", () => {
  it("returns the QR and secret with no-store", async () => {
    const response = await enroll(post());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body).toMatchObject({ ok: true, factorId: "f1", secret: "JBSWY3DPEHPK3PXP" });
    expect(body.qrSrc).toMatch(/^data:image\/svg\+xml;base64,/);
  });

  it("answers 503 with the dashboard setting to change when TOTP is switched off in Supabase", async () => {
    state.notEnabled = true;
    const response = await enroll(post());
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.error.code).toBe("MFA_NOT_ENABLED");
    expect(body.error.message).toContain("Multi-Factor");
  });

  it("refuses cross-origin calls", async () => {
    expect((await enroll(post({}, { origin: "https://evil.example" }))).status).toBe(403);
    expect(port.enrollTotp).not.toHaveBeenCalled();
  });
});

describe("POST /api/auth/mfa/verify", () => {
  it("accepts the right code for the new factor", async () => {
    factors = [{ id: "f1", factorType: "totp", status: "unverified" }];
    const response = await verify(post({ factorId: "f1", code: "123456" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, enrolled: true });
  });

  it("rejects a wrong code with 400", async () => {
    factors = [{ id: "v1", factorType: "totp", status: "verified" }];
    const response = await verify(post({ code: "000000" }));
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("MFA_CODE_INVALID");
  });

  it("stops after ten tries per user with Retry-After", async () => {
    factors = [{ id: "v1", factorType: "totp", status: "verified" }];
    for (let i = 0; i < 10; i += 1) await verify(post({ code: "000000" }));
    const response = await verify(post({ code: "123456" }));
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBeTruthy();
  });

  it("cancels a pending email recovery on sign-in, but not while enrolling", async () => {
    const recovery = state.recovery as ReturnType<typeof memoryRecoveryStore>["store"];
    await recovery.schedule({ userId: USER.id, cancelTokenHash: "h".repeat(64), ipAddress: null, device: null });

    factors = [{ id: "f1", factorType: "totp", status: "unverified" }];
    await verify(post({ factorId: "f1", code: "123456" }));
    expect(await recovery.status(USER.id)).toMatchObject({ state: "pending" });

    factors = [{ id: "v1", factorType: "totp", status: "verified" }];
    expect((await verify(post({ code: "123456" }))).status).toBe(200);
    expect(await recovery.status(USER.id)).toEqual({ state: "none" });
  });

  it("validates the body", async () => {
    expect((await verify(post("{nope"))).status).toBe(422);
    expect((await verify(post({ code: 123456 }))).status).toBe(422);
  });
});

describe("MFA recovery routes", () => {
  it("sends a recovery code to the session's address, schedules the removal, and removes it only after 24 hours", async () => {
    factors = [{ id: "v1", factorType: "totp", status: "verified" }];

    const sent = await recoverSend(post());
    expect(sent.status).toBe(202);
    expect(state.sendCode).toHaveBeenCalledWith(expect.objectContaining({ to: USER.email, code: "654321", purpose: "mfa_recovery" }));

    const confirmed = await recoverConfirm(post({ code: "654321" }));
    expect(confirmed.status).toBe(202);
    expect(await confirmed.json()).toMatchObject({ ok: true, next: "scheduled" });
    expect(factors).toHaveLength(1);

    const early = await recoverComplete(post());
    expect(early.status).toBe(409);
    expect((await early.json()).error.code).toBe("RECOVERY_NOT_READY");

    state.clock.now = new Date(state.clock.now.getTime() + 24 * 3_600_000);
    const status = await (await recoverStatus(new Request("http://localhost:3000/api/auth/mfa/recover/status"))).json();
    expect(status).toMatchObject({ state: "pending" });

    const done = await recoverComplete(post());
    expect(done.status).toBe(200);
    expect(await done.json()).toMatchObject({ ok: true, next: "enroll" });
    expect(factors).toEqual([]);
  });

  it("cancels a scheduled recovery from the emailed link, without a session", async () => {
    factors = [{ id: "v1", factorType: "totp", status: "verified" }];
    await recoverSend(post());
    await recoverConfirm(post({ code: "654321" }));
    const alert = vi.mocked(port.securityAlert).mock.calls.find(([event]) => event.kind === "recovery_scheduled")![0];
    const token = alert.action!.url.split("#token=")[1]!;

    vi.mocked(port.getUser).mockResolvedValue(null);
    const cancelled = await recoverCancel(post({ token }));
    expect(cancelled.status).toBe(200);
    expect((await recoverCancel(post({ token }))).status).toBe(404);
  });

  it("blocks email recovery for admins", async () => {
    factors = [{ id: "v1", factorType: "totp", status: "verified" }];
    vi.mocked(port.getUser).mockResolvedValue({ ...USER, role: "admin" });
    const sent = await recoverSend(post());
    expect(sent.status).toBe(409);
    expect((await sent.json()).error.code).toBe("ADMIN_RECOVERY_BLOCKED");
    expect(state.sendCode).not.toHaveBeenCalled();
  });

  it("ignores any address in the body", async () => {
    factors = [{ id: "v1", factorType: "totp", status: "verified" }];
    await recoverSend(post({ email: "victim@instansi.go.id" }));
    expect(state.sendCode).toHaveBeenCalledWith(expect.objectContaining({ to: USER.email }));
  });

  it("reports the cooldown honestly to a signed-in user", async () => {
    factors = [{ id: "v1", factorType: "totp", status: "verified" }];
    await recoverSend(post());
    const second = await recoverSend(post());
    expect(second.status).toBe(429);
    expect((await second.json()).error.code).toBe("COOLDOWN_ACTIVE");
  });

  it("answers 401 without a session", async () => {
    vi.mocked(port.getUser).mockResolvedValue(null);
    expect((await recoverSend(post())).status).toBe(401);
    expect((await recoverConfirm(post({ code: "654321" }))).status).toBe(401);
  });
});

describe("moving the authenticator to a new phone", () => {
  beforeEach(() => {
    factors = [{ id: "old", factorType: "totp", status: "verified" }];
    vi.mocked(port.getAssurance).mockResolvedValue({ currentLevel: "aal2", nextLevel: "aal2", totpVerifiedAt: new Date() });
  });

  it("starts with a new QR, then swaps the phones after the new code and tells the browser to sign in again", async () => {
    const started = await replaceStart(post());
    expect(started.status).toBe(200);
    expect(await started.json()).toMatchObject({ ok: true, factorId: "f1" });

    const confirmed = await replaceConfirm(post({ factorId: "f1", code: "123456" }));
    expect(confirmed.status).toBe(200);
    expect(await confirmed.json()).toMatchObject({ ok: true, signInAgain: true });
    expect(factors.map((f) => f.id)).toEqual(["f1"]);
  });

  it("refuses a session that has not passed the code step", async () => {
    vi.mocked(port.getAssurance).mockResolvedValue({ currentLevel: "aal1", nextLevel: "aal2" });
    const response = await replaceStart(post());
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("MFA_STEP_UP_REQUIRED");
  });

  it("keeps the old phone on a wrong code, and validates the body", async () => {
    await replaceStart(post());
    expect((await replaceConfirm(post({ factorId: "f1", code: "000000" }))).status).toBe(400);
    expect(factors.some((f) => f.id === "old")).toBe(true);
    expect((await replaceConfirm(post({ code: "123456" }))).status).toBe(422);
  });

  it("refuses cross-origin calls", async () => {
    expect((await replaceStart(post({}, { origin: "https://evil.example" }))).status).toBe(403);
    expect(port.enrollTotp).not.toHaveBeenCalled();
  });
});
