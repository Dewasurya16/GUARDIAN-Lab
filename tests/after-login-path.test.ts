import { describe, expect, it } from "vitest";
import { afterLoginPath } from "@/app/login/after-login";

describe("afterLoginPath", () => {
  it("routes the login answer to the authenticator screen it names, keeping the destination", () => {
    expect(afterLoginPath("verify_mfa", "/dashboard/cases")).toBe("/login/otp?next=%2Fdashboard%2Fcases");
    expect(afterLoginPath("enroll_mfa", "/dashboard")).toBe("/login/otp/daftar?next=%2Fdashboard");
  });

  it("goes to the destination for the dashboard step and for answers without a step (simulation)", () => {
    expect(afterLoginPath("dashboard", "/dashboard/cases")).toBe("/dashboard/cases");
    expect(afterLoginPath(undefined, "/dashboard")).toBe("/dashboard");
  });
});
