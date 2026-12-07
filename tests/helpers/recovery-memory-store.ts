import { RECOVERY_DELAY_SECONDS, type RecoveryStore } from "@/features/auth-mfa/recovery-schedule";

interface Row {
  id: string;
  userId: string;
  status: "pending" | "cancelled" | "completed";
  executeAfter: Date;
  tokenHash: string;
}

/** Mirrors 0010_auth_mfa_hardening.sql: one pending request per user, a new one restarts the clock. */
export function memoryRecoveryStore(clock: { now: Date }, emails: Record<string, string> = {}) {
  const rows: Row[] = [];
  let seq = 0;
  const pending = (userId: string) => rows.find((row) => row.userId === userId && row.status === "pending");

  const store: RecoveryStore = {
    async schedule(input) {
      const old = pending(input.userId);
      if (old) old.status = "cancelled";
      const row: Row = {
        id: `r${++seq}`,
        userId: input.userId,
        status: "pending",
        executeAfter: new Date(clock.now.getTime() + RECOVERY_DELAY_SECONDS * 1_000),
        tokenHash: input.cancelTokenHash,
      };
      rows.push(row);
      return { id: row.id, executeAfter: row.executeAfter };
    },
    async status(userId) {
      const row = pending(userId);
      return row ? { state: "pending", executeAfter: row.executeAfter } : { state: "none" };
    },
    async complete(userId) {
      const row = pending(userId);
      if (!row) return "none";
      if (row.executeAfter.getTime() > clock.now.getTime()) return "not_ready";
      row.status = "completed";
      return "completed";
    },
    async cancelPending(userId) {
      const row = pending(userId);
      if (!row) return false;
      row.status = "cancelled";
      return true;
    },
    async cancelByToken(tokenHash) {
      const row = rows.find((candidate) => candidate.tokenHash === tokenHash && candidate.status === "pending");
      if (!row) return null;
      row.status = "cancelled";
      return { userId: row.userId, email: emails[row.userId] ?? null };
    },
  };
  return { store, rows };
}
