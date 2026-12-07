import { vi } from "vitest";
import type { OtpAttemptSnapshot, OtpPurpose } from "@/features/auth-otp/otp-code";
import type { OtpStore } from "@/features/auth-otp/service";

export interface OtpRow {
  id: string;
  userId: string;
  purpose: OtpPurpose;
  codeHash: string;
  expiresAt: Date;
  createdAt: Date;
  consumedAt: Date | null;
  attemptCount: number;
}

/** Mirrors 0008_auth_otp_codes.sql: one live code per user and purpose, attempts claimed before comparing. */
export function memoryOtpStore(clock: { now: Date }) {
  const rows: OtpRow[] = [];
  let seq = 0;
  const live = (userId: string, purpose: OtpPurpose) =>
    rows
      .filter((row) => row.userId === userId && row.purpose === purpose && !row.consumedAt)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];

  const store: OtpStore = {
    async latestIssuedAt(userId, purpose) {
      const mine = rows.filter((row) => row.userId === userId && row.purpose === purpose);
      return mine.length ? new Date(Math.max(...mine.map((row) => row.createdAt.getTime()))) : null;
    },
    async replaceLiveCode(input) {
      for (const row of rows) {
        if (row.userId === input.userId && row.purpose === input.purpose && !row.consumedAt) row.consumedAt = clock.now;
      }
      rows.push({ id: `c${++seq}`, ...input, createdAt: clock.now, consumedAt: null, attemptCount: 0 });
    },
    async claimAttempt(userId, purpose, maxAttempts): Promise<OtpAttemptSnapshot | null> {
      const row = live(userId, purpose);
      if (!row) return null;
      const base = { id: row.id, codeHash: row.codeHash };
      if (row.expiresAt <= clock.now) return { ...base, attemptCount: row.attemptCount, status: "expired" };
      if (row.attemptCount >= maxAttempts) return { ...base, attemptCount: row.attemptCount, status: "exhausted" };
      row.attemptCount += 1;
      return { ...base, attemptCount: row.attemptCount, status: "claimed" };
    },
    async consume(codeId) {
      const row = rows.find((candidate) => candidate.id === codeId);
      if (!row || row.consumedAt) return false;
      row.consumedAt = clock.now;
      return true;
    },
    purgeStale: vi.fn(async () => {}),
  };
  return { store, rows };
}
