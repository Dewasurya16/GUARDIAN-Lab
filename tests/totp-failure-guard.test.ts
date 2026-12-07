import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/logger", () => ({ createChildLogger: () => ({ warn: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

import { DAILY_LOCK_AT, HOURLY_LOCK_AT, lockSeconds } from "@/features/auth-mfa/totp-failure-guard";

describe("lockSeconds", () => {
  it("stays open below both thresholds", () => {
    expect(lockSeconds({ hits: HOURLY_LOCK_AT - 1, retryAfterSeconds: 900 }, { hits: DAILY_LOCK_AT - 1, retryAfterSeconds: 50_000 })).toBe(0);
  });

  it("locks until the hour rolls over at the hourly threshold", () => {
    expect(lockSeconds({ hits: HOURLY_LOCK_AT, retryAfterSeconds: 900 }, { hits: 15, retryAfterSeconds: 50_000 })).toBe(900);
  });

  it("locks until the day rolls over at the daily threshold, even when the hour is quiet", () => {
    expect(lockSeconds({ hits: 2, retryAfterSeconds: 900 }, { hits: DAILY_LOCK_AT, retryAfterSeconds: 50_000 })).toBe(50_000);
  });

  it("waits for the later of the two when both are reached", () => {
    expect(lockSeconds({ hits: 20, retryAfterSeconds: 900 }, { hits: 40, retryAfterSeconds: 300 })).toBe(900);
  });
});
