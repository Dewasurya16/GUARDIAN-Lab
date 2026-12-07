import { mfaFailureDaily, mfaFailureHourly } from "@/lib/auth/shared-rate-limiter";
import { notifySecurityChannel } from "@/lib/telegram/security-notify";
import type { TotpFailureGuard } from "./mfa-service";

export const HOURLY_LOCK_AT = 15;
export const DAILY_LOCK_AT = 30;

type WindowCount = { hits: number; retryAfterSeconds: number };

/** Seconds until every window that has reached its lock threshold has rolled over; 0 when none has. */
export function lockSeconds(hour: WindowCount, day: WindowCount): number {
  return Math.max(hour.hits >= HOURLY_LOCK_AT ? hour.retryAfterSeconds : 0, day.hits >= DAILY_LOCK_AT ? day.retryAfterSeconds : 0);
}

export function createTotpFailureGuard(): TotpFailureGuard {
  return {
    async lockedFor(userId) {
      const [hour, day] = await Promise.all([mfaFailureHourly.peek(userId), mfaFailureDaily.peek(userId)]);
      return lockSeconds(hour, day);
    },
    async record(userId) {
      const [hour] = await Promise.all([mfaFailureHourly.check(userId), mfaFailureDaily.check(userId)]);
      // check() reports what is left, not what was counted; below the limit the two add up to it.
      return { hourlyFailures: hour.limit - hour.remaining };
    },
    notifySoc(user, failures) {
      return notifySecurityChannel({
        title: "Kode authenticator salah berulang",
        fullName: user.fullName,
        email: user.email,
        detail: `${failures} kode salah dalam 1 jam setelah kata sandi benar. Kata sandi akun ini mungkin sudah bocor.`,
      });
    },
  };
}
