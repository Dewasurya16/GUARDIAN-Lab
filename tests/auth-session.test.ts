import { describe, expect, it } from "vitest";
import {
  LoginRequestSchema,
  createSimulationCookieValue,
  parseSimulationCookieValue,
  resolveMiddlewareAccess,
} from "@/lib/auth/session";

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
});
