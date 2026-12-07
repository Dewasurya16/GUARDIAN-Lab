import { describe, expect, it } from "vitest";
import { classifyLoginError } from "@/lib/auth/login-error";

describe("classifyLoginError: unverified email", () => {
  it("points to the emailed code, not to a Supabase link that is never sent", () => {
    const failure = classifyLoginError({ code: "email_not_confirmed", status: 400 });
    expect(failure).toMatchObject({ status: 403, code: "EMAIL_NOT_CONFIRMED" });
    expect(failure.message).toContain("kode");
    expect(failure.message).not.toMatch(/tautan|Supabase/);
  });
});
