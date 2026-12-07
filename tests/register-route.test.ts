import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  configured: vi.fn(),
  adminConfigured: vi.fn(),
  createUser: vi.fn(),
  deleteUser: vi.fn(),
  insertProfile: vi.fn(),
  insertAuditLog: vi.fn(),
  signIn: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  rateDenied: false,
  emailConfigured: false,
  sendCode: vi.fn(),
  welcome: vi.fn(),
  alert: vi.fn(),
  findOwner: vi.fn(),
  info: vi.fn(),
}));

vi.mock("@/lib/email/security-alert", () => ({ sendSecurityAlertEmail: mocks.alert }));

vi.mock("@/lib/email/config", () => ({
  isEmailConfigured: () => mocks.emailConfigured,
}));

vi.mock("@/lib/email/welcome", () => ({
  sendWelcomeEmail: mocks.welcome,
}));

vi.mock("@/features/auth-otp/email-verification-adapter", async () => {
  const { memoryOtpStore } = await import("./helpers/otp-memory-store");
  return {
    createEmailVerificationDeps: () => ({
      otp: { store: memoryOtpStore({ now: new Date("2026-12-07T10:00:00Z") }).store, pepper: "p".repeat(32), generateCode: () => "123456" },
      ports: {
        findAccount: vi.fn(),
        markEmailConfirmed: vi.fn(),
        sendCode: mocks.sendCode,
        audit: vi.fn(async () => {}),
        sendWelcome: vi.fn(),
      },
    }),
  };
});

vi.mock("@/lib/db/connection-mode", () => ({
  isSupabaseConfigured: mocks.configured,
  isSupabaseAdminConfigured: mocks.adminConfigured,
}));

vi.mock("@/lib/db/supabase-admin", () => ({
  createSupabaseAdminClient: () => ({
    auth: {
      admin: {
        createUser: mocks.createUser,
        deleteUser: mocks.deleteUser,
      },
    },
    from: (table: string) => ({
      insert: table === "user_profiles" ? mocks.insertProfile : mocks.insertAuditLog,
      select: () => ({ eq: (_column: string, email: string) => ({ maybeSingle: () => mocks.findOwner(email) }) }),
    }),
  }),
}));

vi.mock("@/lib/db/supabase-server", () => ({
  createSupabaseServerClient: async () => ({
    auth: {
      signInWithPassword: mocks.signIn,
    },
  }),
}));

vi.mock("@/lib/logger", () => ({
  createChildLogger: () => ({
    warn: mocks.warn,
    error: mocks.error,
    info: mocks.info,
  }),
}));

vi.mock("@/lib/auth/shared-rate-limiter", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/auth/shared-rate-limiter")>();
  return {
    ...real,
    authRegisterRateLimiter: {
      check: (...args: Parameters<typeof real.authRegisterRateLimiter.check>) =>
        mocks.rateDenied
          ? Promise.resolve({ allowed: false, limit: 5, remaining: 0, retryAfterSeconds: 120 })
          : real.authRegisterRateLimiter.check(...args),
      reset: () => real.authRegisterRateLimiter.reset(),
    },
  };
});

import { POST } from "@/app/api/auth/register/route";
import { authRegisterRateLimiter, emailCodeSendAddressRateLimiter } from "@/lib/auth/shared-rate-limiter";

const validPayload = {
  fullName: "Budi Santoso",
  department: "DFIR",
  email: "Budi@Instansi.GO.ID",
  password: "Password 123!",
  confirmPassword: "Password 123!",
};

function makeRequest(
  body: unknown = validPayload,
  headers: Record<string, string> = {},
): Request {
  return new Request("http://localhost:3000/api/auth/register", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://localhost:3000",
      "x-forwarded-for": "203.0.113.10",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  authRegisterRateLimiter.reset();
  emailCodeSendAddressRateLimiter.reset();
  mocks.alert.mockReset().mockResolvedValue(undefined);
  mocks.findOwner.mockReset().mockResolvedValue({ data: { id: "owner-1" }, error: null });
  mocks.rateDenied = false;
  mocks.configured.mockReset().mockReturnValue(true);
  mocks.adminConfigured.mockReset().mockReturnValue(true);
  mocks.createUser.mockReset().mockResolvedValue({
    data: { user: { id: "user-123" } },
    error: null,
  });
  mocks.deleteUser.mockReset().mockResolvedValue({ data: { user: null }, error: null });
  mocks.insertProfile.mockReset().mockResolvedValue({ error: null });
  mocks.insertAuditLog.mockReset().mockResolvedValue({ error: null });
  mocks.signIn.mockReset().mockResolvedValue({
    data: { user: { id: "user-123" } },
    error: null,
  });
  mocks.warn.mockReset();
  mocks.error.mockReset();
  mocks.emailConfigured = false;
  mocks.sendCode.mockReset().mockResolvedValue(undefined);
  mocks.welcome.mockReset().mockResolvedValue(undefined);
  vi.unstubAllEnvs();
});

describe("POST /api/auth/register", () => {
  it("creates confirmed Supabase user, active soc_analyst profile, audit log, and auto-signs in", async () => {
    const response = await POST(
      makeRequest({
        ...validPayload,
        role: "admin",
        is_active: false,
      }),
    );

    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");

    const body = await response.json();
    expect(body).toMatchObject({
      ok: true,
      mode: "supabase",
      role: "soc_analyst",
      signedIn: true,
      nextStep: "dashboard",
      user: {
        id: "user-123",
        email: "budi@instansi.go.id",
        fullName: "Budi Santoso",
        department: "DFIR",
      },
    });

    expect(mocks.createUser).toHaveBeenCalledWith({
      email: "budi@instansi.go.id",
      password: "Password 123!",
      email_confirm: true,
      user_metadata: {
        full_name: "Budi Santoso",
        department: "DFIR",
      },
    });

    expect(mocks.insertProfile).toHaveBeenCalledWith({
      id: "user-123",
      email: "budi@instansi.go.id",
      full_name: "Budi Santoso",
      department: "DFIR",
      role: "soc_analyst",
      is_active: true,
    });

    expect(mocks.insertAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        actor_id: "user-123",
        actor_type: "user",
        action: "analyst_registered",
        resource_type: "user_profile",
        resource_id: "user-123",
        ip_address: "203.0.113.10",
      }),
    );

    expect(mocks.signIn).toHaveBeenCalledWith({
      email: "budi@instansi.go.id",
      password: "Password 123!",
    });
  });

  it("sanitizes invalid forwarded IP to null before writing audit_logs INET column", async () => {
    const response = await POST(
      makeRequest(validPayload, { "x-forwarded-for": "not-an-ip-address" }),
    );

    expect(response.status).toBe(201);
    expect(mocks.insertAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        ip_address: null,
      }),
    );
  });

  const taken = () =>
    mocks.createUser.mockResolvedValue({
      data: { user: null },
      error: { code: "email_exists", status: 422, message: "A user with this email address has already been registered" },
    });

  it("answers a taken address exactly like a new one when verification is on, and emails the owner instead", async () => {
    mocks.emailConfigured = true;
    const fresh = await (await POST(makeRequest())).json();
    taken();
    const response = await POST(makeRequest(validPayload, { "user-agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/120.0" }));

    expect(response.status).toBe(201);
    const body = await response.json();
    const shape = (b: Record<string, unknown>) => ({ ...b, requestId: undefined, user: { ...(b.user as object), id: undefined } });
    expect(shape(body)).toEqual(shape(fresh));
    expect(body.user.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(mocks.findOwner).toHaveBeenCalledWith("budi@instansi.go.id");
    expect(mocks.alert).toHaveBeenCalledWith(
      expect.objectContaining({ to: "budi@instansi.go.id", kind: "registration_attempt", userId: "owner-1", context: expect.objectContaining({ ipAddress: "203.0.113.10" }) }),
    );
    expect(mocks.sendCode).toHaveBeenCalledTimes(1);
  });

  it("emails the owner at most five times an hour, while the answer stays the same", async () => {
    mocks.emailConfigured = true;
    taken();
    for (let i = 0; i < 7; i += 1) {
      authRegisterRateLimiter.reset();
      expect((await POST(makeRequest())).status).toBe(201);
    }
    expect(mocks.alert).toHaveBeenCalledTimes(5);
  });

  it("still answers like a new address when the owner cannot be looked up", async () => {
    mocks.emailConfigured = true;
    taken();
    mocks.findOwner.mockResolvedValue({ data: null, error: { code: "PGRST000" } });
    expect((await POST(makeRequest())).status).toBe(201);
    expect(mocks.alert).not.toHaveBeenCalled();
  });

  it("maps duplicate email to 409 EMAIL_ALREADY_REGISTERED without leaking upstream details", async () => {
    mocks.createUser.mockResolvedValue({
      data: { user: null },
      error: {
        code: "email_exists",
        status: 422,
        message: "A user with this email address has already been registered (secret detail)",
      },
    });

    const response = await POST(makeRequest());
    expect(response.status).toBe(409);
    expect(response.headers.get("cache-control")).toBe("no-store");

    const body = await response.json();
    expect(body.error.code).toBe("EMAIL_ALREADY_REGISTERED");
    expect(JSON.stringify(body)).not.toContain("secret detail");
    expect(mocks.insertProfile).not.toHaveBeenCalled();
    expect(mocks.signIn).not.toHaveBeenCalled();
  });

  it("rolls back auth.users via deleteUser when user_profiles insert fails", async () => {
    mocks.insertProfile.mockResolvedValue({
      error: { code: "42501", message: "internal postgres relation error" },
    });

    const response = await POST(makeRequest());
    expect(response.status).toBe(500);
    expect(response.headers.get("cache-control")).toBe("no-store");

    const body = await response.json();
    expect(body.error.code).toBe("PROFILE_CREATION_FAILED");
    expect(JSON.stringify(body)).not.toContain("internal postgres");
    expect(mocks.deleteUser).toHaveBeenCalledWith("user-123");
    expect(mocks.signIn).not.toHaveBeenCalled();
  });

  it("returns 201 with signedIn=false and keeps account when auto sign-in fails transiently", async () => {
    mocks.signIn.mockResolvedValue({
      data: { user: null },
      error: { name: "AuthRetryableFetchError", status: 503, message: "timeout" },
    });

    const response = await POST(makeRequest());
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");

    const body = await response.json();
    expect(body).toMatchObject({
      ok: true,
      signedIn: false,
      role: "soc_analyst",
    });
    expect(mocks.deleteUser).not.toHaveBeenCalled();
  });

  it("blocks cross-origin requests with 403 FORBIDDEN_ORIGIN", async () => {
    const response = await POST(
      makeRequest(validPayload, { origin: "https://evil.example" }),
    );
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("FORBIDDEN_ORIGIN");
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON and invalid payload with 422 VALIDATION_ERROR", async () => {
    const malformed = await POST(makeRequest("{broken-json"));
    expect(malformed.status).toBe(422);
    expect((await malformed.json()).error.code).toBe("VALIDATION_ERROR");

    const weak = await POST(
      makeRequest({
        ...validPayload,
        password: "short",
        confirmPassword: "short",
      }),
    );
    expect(weak.status).toBe(422);
    expect((await weak.json()).error.code).toBe("VALIDATION_ERROR");
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it("enforces registration rate limit with 429 and Retry-After header", async () => {
    mocks.rateDenied = true;
    const response = await POST(makeRequest());
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("120");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await response.json()).error.code).toBe("RATE_LIMITED");
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it("returns 503 when Supabase public or service role credentials are missing", async () => {
    mocks.configured.mockReturnValue(false);
    const noSupabase = await POST(makeRequest());
    expect(noSupabase.status).toBe(503);
    expect((await noSupabase.json()).error.code).toBe("SUPABASE_NOT_CONFIGURED");

    mocks.configured.mockReturnValue(true);
    mocks.adminConfigured.mockReturnValue(false);
    const noAdmin = await POST(makeRequest());
    expect(noAdmin.status).toBe(503);
    expect((await noAdmin.json()).error.code).toBe("SUPABASE_ADMIN_NOT_CONFIGURED");
    expect(mocks.createUser).not.toHaveBeenCalled();
  });
});

describe("POST /api/auth/register with email verification", () => {
  it("creates an unconfirmed account, emails a code and does not sign in", async () => {
    mocks.emailConfigured = true;
    const response = await POST(makeRequest());

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).toMatchObject({ ok: true, signedIn: false, nextStep: "verify_email", codeSent: true });
    expect(body).not.toHaveProperty("welcomeEmail");
    expect(mocks.createUser).toHaveBeenCalledWith(expect.objectContaining({ email_confirm: false }));
    expect(mocks.signIn).not.toHaveBeenCalled();
    expect(mocks.sendCode).toHaveBeenCalledWith(expect.objectContaining({ to: "budi@instansi.go.id", code: "123456" }));
    expect(mocks.welcome).not.toHaveBeenCalled();
  });

  it("keeps the account when the code email fails, and says so", async () => {
    mocks.emailConfigured = true;
    mocks.sendCode.mockRejectedValueOnce(new Error("resend down"));
    const response = await POST(makeRequest());

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ nextStep: "verify_email", codeSent: false });
    expect(mocks.deleteUser).not.toHaveBeenCalled();
  });

  it("skips verification outside production when email is not set up, and says so", async () => {
    const response = await POST(makeRequest());

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ nextStep: "dashboard", signedIn: true });
    expect(mocks.createUser).toHaveBeenCalledWith(expect.objectContaining({ email_confirm: true }));
    expect(mocks.sendCode).not.toHaveBeenCalled();
  });

  it("refuses to register in production when no email can be sent", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const response = await POST(makeRequest());

    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("EMAIL_NOT_CONFIGURED");
    expect(mocks.createUser).not.toHaveBeenCalled();
  });
});
