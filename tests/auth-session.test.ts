import { describe, expect, it } from "vitest";
import {
  LoginRequestSchema,
  RegisterRequestSchema,
  createSimulationCookieValue,
  parseSimulationCookieValue,
  resolveMiddlewareAccess,
} from "@/lib/auth/session";
import { isSupabaseAdminConfigured } from "@/lib/db/connection-mode";

describe("Auth Session & Production Guard (src/lib/auth/session.ts)", () => {
  it("validates Supabase login credentials and simulation login payload", () => {
    const livePayload = LoginRequestSchema.parse({
      mode: "supabase",
      email: "analyst@instansi.go.id",
      password: "PasswordAman123!",
    });
    expect(livePayload.mode).toBe("supabase");

    expect(() =>
      LoginRequestSchema.parse({
        mode: "supabase",
        email: "bukan-email",
        password: "123",
      }),
    ).toThrow();

    const simPayload = LoginRequestSchema.parse({
      mode: "simulation",
      role: "admin",
    });
    expect(simPayload.mode).toBe("simulation");
  });

  it("serializes and parses simulation cookie strictly outside production", () => {
    const raw = createSimulationCookieValue("soc_analyst");
    const parsed = parseSimulationCookieValue(raw);

    expect(parsed).toMatchObject({
      role: "soc_analyst",
      isActive: true,
      isSimulation: true,
    });
  });

  it("hard-blocks simulation cookie creation and parsing when NODE_ENV is production", () => {
    const originalEnv = process.env.NODE_ENV;
    try {
      const devCookie = createSimulationCookieValue("admin");
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";

      expect(() => createSimulationCookieValue("soc_analyst")).toThrow(/production/i);
      expect(parseSimulationCookieValue(devCookie)).toBeNull();
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = originalEnv;
    }
  });

  it("enforces middleware route protection for /dashboard paths", () => {
    const unauthDev = resolveMiddlewareAccess({
      pathname: "/dashboard/audit-logs",
      cookieNames: [],
      simCookieValue: undefined,
      nodeEnv: "development",
      supabaseConfigured: false,
    });
    expect(unauthDev).toEqual({ allowed: false, redirectTo: "/login" });

    const simCookie = createSimulationCookieValue("soc_analyst");
    const authSimDev = resolveMiddlewareAccess({
      pathname: "/dashboard/audit-logs",
      cookieNames: ["guardians_sim_session"],
      simCookieValue: simCookie,
      nodeEnv: "development",
      supabaseConfigured: false,
    });
    expect(authSimDev).toEqual({ allowed: true });

    // In production, simulation cookie MUST be rejected even if present
    const blockedSimProd = resolveMiddlewareAccess({
      pathname: "/dashboard/audit-logs",
      cookieNames: ["guardians_sim_session"],
      simCookieValue: simCookie,
      nodeEnv: "production",
      supabaseConfigured: false,
    });
    expect(blockedSimProd).toEqual({ allowed: false, redirectTo: "/login" });

    // Live Supabase session cookie passes middleware lightweight check
    const liveSupabase = resolveMiddlewareAccess({
      pathname: "/dashboard",
      cookieNames: ["sb-xyz-auth-token"],
      simCookieValue: undefined,
      nodeEnv: "production",
      supabaseConfigured: true,
    });
    expect(liveSupabase).toEqual({ allowed: true });
  });

  it("validates RegisterRequestSchema, normalizes email, preserves password spaces, and strips privileged fields", () => {
    const parsed = RegisterRequestSchema.parse({
      fullName: "  Budi Santoso  ",
      department: "  ",
      email: "  Budi.SOC@Instansi.GO.ID  ",
      password: "Password 123 ",
      confirmPassword: "Password 123 ",
      role: "admin",
      is_active: false,
    });

    expect(parsed).toEqual({
      fullName: "Budi Santoso",
      department: "SOC",
      email: "budi.soc@instansi.go.id",
      password: "Password 123 ",
      confirmPassword: "Password 123 ",
    });
    expect("role" in parsed).toBe(false);
    expect("is_active" in parsed).toBe(false);

    // Reject weak passwords (missing digit, missing letter, too short, >72 chars)
    expect(() =>
      RegisterRequestSchema.parse({
        fullName: "Budi Santoso",
        email: "budi@instansi.go.id",
        password: "PasswordOnly",
        confirmPassword: "PasswordOnly",
      }),
    ).toThrow();

    expect(() =>
      RegisterRequestSchema.parse({
        fullName: "Budi Santoso",
        email: "budi@instansi.go.id",
        password: "12345678",
        confirmPassword: "12345678",
      }),
    ).toThrow();

    expect(() =>
      RegisterRequestSchema.parse({
        fullName: "Budi Santoso",
        email: "budi@instansi.go.id",
        password: "Abc123",
        confirmPassword: "Abc123",
      }),
    ).toThrow();

    expect(() =>
      RegisterRequestSchema.parse({
        fullName: "Budi Santoso",
        email: "budi@instansi.go.id",
        password: `${"A1".repeat(37)}`,
        confirmPassword: `${"A1".repeat(37)}`,
      }),
    ).toThrow();

    // Reject mismatched password confirmation
    expect(() =>
      RegisterRequestSchema.parse({
        fullName: "Budi Santoso",
        email: "budi@instansi.go.id",
        password: "Password1234",
        confirmPassword: "Password1235",
      }),
    ).toThrow();
  });

  it("detects valid vs placeholder Supabase service role configuration", () => {
    expect(
      isSupabaseAdminConfigured({
        NEXT_PUBLIC_SUPABASE_URL: "https://realproject.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.anon",
        SUPABASE_SERVICE_ROLE_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.service",
      }),
    ).toBe(true);

    expect(
      isSupabaseAdminConfigured({
        NEXT_PUBLIC_SUPABASE_URL: "https://realproject.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.anon",
        SUPABASE_SERVICE_ROLE_KEY: "your-supabase-service-role-key-placeholder",
      }),
    ).toBe(false);

    expect(
      isSupabaseAdminConfigured({
        NEXT_PUBLIC_SUPABASE_URL: "https://realproject.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.anon",
        SUPABASE_SERVICE_ROLE_KEY: "   ",
      }),
    ).toBe(false);

    expect(
      isSupabaseAdminConfigured({
        NEXT_PUBLIC_SUPABASE_URL: "https://your-project-ref.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.anon",
        SUPABASE_SERVICE_ROLE_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.service",
      }),
    ).toBe(false);
  });
});
