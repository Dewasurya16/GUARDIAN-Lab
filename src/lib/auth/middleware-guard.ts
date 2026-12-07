import { z } from "zod";
import type { AnalystRole } from "@/lib/db/database.types";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/lib/auth/password-policy";

export const SIM_SESSION_COOKIE_NAME = "guardians_sim_session";

export const AnalystRoleSchema = z.enum(["soc_analyst", "admin"]);

export const LoginRequestSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("supabase"),
    email: z
      .string()
      .trim()
      .email("Format email belum lengkap, contoh: analis@instansi.go.id"),
    password: z
      .string()
      .min(6, "Kata sandi minimal 6 karakter."),
  }),
  z.object({
    mode: z.literal("simulation"),
    role: AnalystRoleSchema.default("soc_analyst"),
  }),
]);

export type LoginRequestPayload = z.infer<typeof LoginRequestSchema>;

export const RegisterRequestSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Nama lengkap minimal 2 karakter.")
      .max(100, "Nama lengkap maksimal 100 karakter."),
    department: z.preprocess(
      (value) => {
        if (typeof value !== "string") {
          return "SOC";
        }
        const trimmed = value.trim();
        return trimmed.length > 0 ? trimmed : "SOC";
      },
      z
        .string()
        .min(1, "Unit/departemen wajib diisi.")
        .max(80, "Unit/departemen maksimal 80 karakter."),
    ),
    email: z
      .string()
      .trim()
      .email("Format email belum lengkap, contoh: analis@instansi.go.id")
      .transform((value) => value.toLowerCase()),
    password: z
      .string()
      .min(PASSWORD_MIN_LENGTH, `Kata sandi minimal ${PASSWORD_MIN_LENGTH} karakter.`)
      .max(PASSWORD_MAX_LENGTH, `Kata sandi maksimal ${PASSWORD_MAX_LENGTH} karakter.`)
      .refine(
        (value) => /[A-Za-z]/.test(value) && /\d/.test(value),
        "Kata sandi wajib memuat kombinasi huruf dan angka.",
      ),
    confirmPassword: z.string().min(1, "Konfirmasi kata sandi wajib diisi."),
  })
  .refine((value) => value.password === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "Konfirmasi kata sandi tidak sama dengan kata sandi.",
  });

export type RegisterRequestPayload = z.infer<typeof RegisterRequestSchema>;

export interface SimulationSessionPayload {
  userId: string;
  email: string;
  fullName: string;
  role: AnalystRole;
  isActive: true;
  isSimulation: true;
}

const SIM_USERS: Record<AnalystRole, SimulationSessionPayload> = {
  soc_analyst: {
    userId: "00000000-0000-4000-8000-000000000001",
    email: "analis.soc@simulasi.local",
    fullName: "Analis SOC (Simulasi Lokal)",
    role: "soc_analyst",
    isActive: true,
    isSimulation: true,
  },
  admin: {
    userId: "00000000-0000-4000-8000-000000000002",
    email: "admin.soc@simulasi.local",
    fullName: "Admin SOC (Simulasi Lokal)",
    role: "admin",
    isActive: true,
    isSimulation: true,
  },
};

/** The two fixed simulation accounts, for read-only screens that list users. */
export const SIMULATION_USERS: readonly SimulationSessionPayload[] = Object.values(SIM_USERS);

export function createSimulationCookieValue(role: AnalystRole): string {
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "Sesi simulasi lokal diblokir permanen pada lingkungan production.",
    );
  }
  const validatedRole = AnalystRoleSchema.parse(role);
  return `v1:${validatedRole}`;
}

export function parseSimulationCookieValue(
  rawCookie: string | undefined,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): SimulationSessionPayload | null {
  if (nodeEnv === "production" || !rawCookie) {
    return null;
  }

  const [version, roleCandidate] = rawCookie.split(":");
  if (version !== "v1") {
    return null;
  }

  const parsedRole = AnalystRoleSchema.safeParse(roleCandidate);
  if (!parsedRole.success) {
    return null;
  }

  return SIM_USERS[parsedRole.data];
}

export interface MiddlewareAccessInput {
  pathname: string;
  cookieNames: string[];
  simCookieValue: string | undefined;
  nodeEnv: string | undefined;
  supabaseConfigured: boolean;
}

export type MiddlewareAccessDecision =
  | { allowed: true }
  | { allowed: false; redirectTo: string };

export function resolveMiddlewareAccess(
  input: MiddlewareAccessInput,
): MiddlewareAccessDecision {
  if (!input.pathname.startsWith("/dashboard")) {
    return { allowed: true };
  }

  if (input.supabaseConfigured) {
    const hasSupabaseAuthCookie = input.cookieNames.some(
      (name) =>
        name.startsWith("sb-") &&
        (name.includes("auth-token") || name.includes("access-token")),
    );

    if (hasSupabaseAuthCookie) {
      return { allowed: true };
    }
    return { allowed: false, redirectTo: "/login" };
  }

  if (input.nodeEnv === "production") {
    return { allowed: false, redirectTo: "/login" };
  }

  const simSession = parseSimulationCookieValue(input.simCookieValue, input.nodeEnv);
  if (simSession) {
    return { allowed: true };
  }

  return { allowed: false, redirectTo: "/login" };
}
