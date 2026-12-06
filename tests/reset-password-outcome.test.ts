import { describe, expect, it } from "vitest";
import { describeResetFailure } from "@/app/login/atur-sandi/reset-outcome";

describe("describeResetFailure", () => {
  it("lets the user continue when the new password equals the saved one (an earlier save already worked)", () => {
    const outcome = describeResetFailure("same_password");
    expect(outcome.canContinue).toBe(true);
    expect(outcome.message).toMatch(/sudah/i);
  });

  it("asks for a stronger password without offering to continue", () => {
    const outcome = describeResetFailure("weak_password");
    expect(outcome.canContinue).toBe(false);
    expect(outcome.message).toMatch(/lemah/i);
  });

  it("falls back to requesting a new link for any other error", () => {
    for (const code of ["session_not_found", undefined]) {
      const outcome = describeResetFailure(code);
      expect(outcome.canContinue).toBe(false);
      expect(outcome.message).toMatch(/tautan baru/i);
    }
  });
});
