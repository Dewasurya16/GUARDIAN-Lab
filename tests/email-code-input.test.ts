import { describe, expect, it } from "vitest";
import { formatCooldown, sanitizeCodeInput } from "@/app/login/email-code-input";

describe("sanitizeCodeInput", () => {
  it("keeps digits from pasted codes with spaces or hyphens", () => {
    expect(sanitizeCodeInput("123 456")).toBe("123456");
    expect(sanitizeCodeInput("123-456")).toBe("123456");
    expect(sanitizeCodeInput(" 1 2 3 4 5 6 ")).toBe("123456");
  });

  it("caps at six digits after removing separators, not before", () => {
    expect(sanitizeCodeInput("123 4567")).toBe("123456");
  });

  it("drops letters and look-alike numerals", () => {
    expect(sanitizeCodeInput("12a4")).toBe("124");
    expect(sanitizeCodeInput("١٢٣")).toBe("");
  });
});

describe("formatCooldown", () => {
  it("shows minutes and two-digit seconds", () => {
    expect(formatCooldown(60)).toBe("1:00");
    expect(formatCooldown(42)).toBe("0:42");
    expect(formatCooldown(5)).toBe("0:05");
    expect(formatCooldown(0)).toBe("0:00");
  });
});
