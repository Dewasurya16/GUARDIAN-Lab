import { describe, expect, it } from "vitest";
import { parseClaimRows } from "@/features/auth-otp/supabase-store";

const HASH = "a".repeat(64);

describe("parseClaimRows", () => {
  it("returns null when the function found no live code", () => {
    expect(parseClaimRows([])).toBeNull();
    expect(parseClaimRows(null)).toBeNull();
  });

  it("maps the database row to a snapshot", () => {
    expect(
      parseClaimRows([{ id: "8c1d7c43-3f6e-4b1a-9a52-0d6a3f1b2c4d", code_hash: HASH, attempt_count: 2, status: "claimed" }]),
    ).toEqual({ id: "8c1d7c43-3f6e-4b1a-9a52-0d6a3f1b2c4d", codeHash: HASH, attemptCount: 2, status: "claimed" });
  });

  it("refuses a status it does not know instead of treating it as a claim", () => {
    expect(() =>
      parseClaimRows([{ id: "8c1d7c43-3f6e-4b1a-9a52-0d6a3f1b2c4d", code_hash: HASH, attempt_count: 1, status: "granted" }]),
    ).toThrow(/claim_auth_otp_attempt/);
  });

  it("refuses a malformed row", () => {
    expect(() => parseClaimRows([{ id: "not-a-uuid", code_hash: HASH, attempt_count: 1, status: "claimed" }])).toThrow();
    expect(() => parseClaimRows([{ id: "8c1d7c43-3f6e-4b1a-9a52-0d6a3f1b2c4d", code_hash: "short", attempt_count: 1, status: "claimed" }])).toThrow();
    expect(() => parseClaimRows([{ id: "8c1d7c43-3f6e-4b1a-9a52-0d6a3f1b2c4d", code_hash: HASH, attempt_count: -1, status: "claimed" }])).toThrow();
  });

  it("refuses more than one row, which would mean the function is broken", () => {
    const row = { id: "8c1d7c43-3f6e-4b1a-9a52-0d6a3f1b2c4d", code_hash: HASH, attempt_count: 1, status: "claimed" };
    expect(() => parseClaimRows([row, row])).toThrow(/claim_auth_otp_attempt/);
  });
});
