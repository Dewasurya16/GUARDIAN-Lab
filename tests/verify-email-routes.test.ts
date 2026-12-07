import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EmailVerificationPorts, VerificationAccount } from "@/features/auth-otp/email-verification";
import { memoryOtpStore } from "./helpers/otp-memory-store";

const pending: VerificationAccount = {
  userId: "11111111-1111-4111-8111-111111111111",
  email: "sari@instansi.go.id",
  fullName: "Sari",
  department: "SOC",
  role: "soc_analyst",
  emailConfirmed: false,
};

const state = vi.hoisted(() => ({
  configured: true,
  deps: null as unknown,
}));

vi.mock("@/lib/db/connection-mode", () => ({
  isSupabaseConfigured: () => state.configured,
  isSupabaseAdminConfigured: () => state.configured,
}));
vi.mock("@/features/auth-otp/email-verification-adapter", () => ({
  createEmailVerificationDeps: () => state.deps,
}));
vi.mock("@/lib/logger", () => ({ createChildLogger: () => ({ warn: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

import { POST as confirm } from "@/app/api/auth/verify-email/confirm/route";
import { POST as send } from "@/app/api/auth/verify-email/send/route";
import {
  emailCodeConfirmIpRateLimiter,
  emailCodeSendAddressRateLimiter,
  emailCodeSendIpRateLimiter,
} from "@/lib/auth/shared-rate-limiter";

let ports: EmailVerificationPorts;
let sentCodes: string[];

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request("http://localhost:3000/api/auth/verify-email/x", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:3000", "x-forwarded-for": "203.0.113.7", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  emailCodeSendIpRateLimiter.reset();
  emailCodeSendAddressRateLimiter.reset();
  emailCodeConfirmIpRateLimiter.reset();
  state.configured = true;
  sentCodes = [];
  const clock = { now: new Date("2026-12-07T10:00:00Z") };
  const { store } = memoryOtpStore(clock);
  const directory = new Map([[pending.email, { ...pending }]]);
  ports = {
    findAccount: vi.fn(async (email: string) => directory.get(email) ?? null),
    markEmailConfirmed: vi.fn(async () => {}),
    sendCode: vi.fn(async ({ code }: { code: string }) => {
      sentCodes.push(code);
    }),
    audit: vi.fn(async () => {}),
    sendWelcome: vi.fn(async () => {}),
  };
  state.deps = { otp: { store, pepper: "p".repeat(32), now: () => clock.now, generateCode: () => "123456" }, ports };
});

describe("POST /api/auth/verify-email/send", () => {
  it("answers 202 with the same body for a pending and an unknown address", async () => {
    const known = await send(post({ email: "  Sari@Instansi.GO.ID " }));
    const unknown = await send(post({ email: "nobody@instansi.go.id" }));

    expect(known.status).toBe(202);
    expect(unknown.status).toBe(202);
    const strip = (body: Record<string, unknown>) => ({ ...body, requestId: undefined });
    expect(strip(await known.json())).toEqual(strip(await unknown.json()));
    expect(known.headers.get("cache-control")).toBe("no-store");
    expect(ports.findAccount).toHaveBeenCalledWith("sari@instansi.go.id");
    expect(sentCodes).toEqual(["123456"]);
  });

  it("reports an email outage as 503 so the reader is not left waiting", async () => {
    vi.mocked(ports.sendCode).mockRejectedValueOnce(new Error("down"));
    const response = await send(post({ email: pending.email }));
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("EMAIL_SEND_FAILED");
  });

  it("caps requests per address at five per hour", async () => {
    for (let i = 0; i < 5; i += 1) expect((await send(post({ email: "nobody@instansi.go.id" }))).status).toBe(202);
    const sixth = await send(post({ email: "nobody@instansi.go.id" }));
    expect(sixth.status).toBe(429);
    expect(sixth.headers.get("retry-after")).toBeTruthy();
  });

  it("refuses cross-origin calls, bad JSON and a bad address before touching accounts", async () => {
    expect((await send(post({ email: pending.email }, { origin: "https://evil.example" }))).status).toBe(403);
    expect((await send(post("{nope"))).status).toBe(422);
    expect((await send(post({ email: "not-an-email" }))).status).toBe(422);
    expect(ports.findAccount).not.toHaveBeenCalled();
  });

  it("answers 503 when Supabase is not configured", async () => {
    state.configured = false;
    expect((await send(post({ email: pending.email }))).status).toBe(503);
  });
});

describe("POST /api/auth/verify-email/confirm", () => {
  it("verifies the right code", async () => {
    await send(post({ email: pending.email }));
    const response = await confirm(post({ email: "SARI@instansi.go.id", code: "123 456" }));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, outcome: "verified" });
    expect(ports.markEmailConfirmed).toHaveBeenCalledWith(pending.userId);
  });

  it("returns the remaining attempts and a request id on a wrong code", async () => {
    await send(post({ email: pending.email }));
    const response = await confirm(post({ email: pending.email, code: "000000" }));

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toMatchObject({ code: "OTP_INVALID", attemptsRemaining: 4 });
    expect(body.error.requestId).toMatch(/^req_/);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("refuses cross-origin calls and malformed bodies", async () => {
    expect((await confirm(post({ email: pending.email, code: "123456" }, { origin: "https://evil.example" }))).status).toBe(403);
    expect((await confirm(post("{nope"))).status).toBe(422);
    expect((await confirm(post({ email: pending.email, code: "1".repeat(50) }))).status).toBe(422);
  });
});
