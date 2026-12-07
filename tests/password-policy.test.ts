import { describe, expect, it } from "vitest";
import { RegisterRequestSchema } from "@/lib/auth/middleware-guard";
import {
  PASSWORD_LENGTH_MESSAGE,
  passwordLengthOk,
  registrationPasswordRules,
  resetPasswordProblem,
} from "@/lib/auth/password-policy";

const register = (password: string) =>
  RegisterRequestSchema.safeParse({ fullName: "Budi Santoso", email: "budi@instansi.go.id", password, confirmPassword: password });

describe("new password policy: 12 to 72 characters", () => {
  it("rejects an 11-character registration password and accepts 12", () => {
    const short = register("Analis12345");
    expect(short.success).toBe(false);
    expect(short.error?.issues.map((issue) => issue.message)).toContain("Kata sandi minimal 12 karakter.");
    expect(register("Analis123456").success).toBe(true);
  });

  it("uses the same bounds wherever a new password is set", () => {
    expect(passwordLengthOk("a".repeat(11))).toBe(false);
    expect(passwordLengthOk("a".repeat(12))).toBe(true);
    expect(passwordLengthOk("a".repeat(72))).toBe(true);
    expect(passwordLengthOk("a".repeat(73))).toBe(false);
    expect(PASSWORD_LENGTH_MESSAGE).toBe("Kata sandi harus terdiri dari 12 sampai 72 karakter.");
  });

  it("shows 12 in the registration checklist", () => {
    const [length] = registrationPasswordRules("Analis12345", "Analis12345");
    expect(length).toEqual({ id: "length", label: "12 sampai 72 karakter", ok: false });
    expect(registrationPasswordRules("Analis123456", "Analis123456").every((rule) => rule.ok)).toBe(true);
  });

  it("gives the password reset form the same 12-character rule", () => {
    expect(resetPasswordProblem("Analis12345", "Analis12345")).toBe(PASSWORD_LENGTH_MESSAGE);
    expect(resetPasswordProblem("Analis123456", "Analis123457")).toBe("Konfirmasi kata sandi belum sama.");
    expect(resetPasswordProblem("Analis123456", "Analis123456")).toBeNull();
  });
});
