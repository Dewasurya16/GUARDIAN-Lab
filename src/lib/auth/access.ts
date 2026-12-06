import { z } from "zod";
import type { AnalystSession } from "@/lib/auth/session";

/**
 * Whose rows a request may read. Analysts are always pinned to themselves; only admins may read
 * everyone's rows or narrow to one user. The client never decides this for an analyst.
 */
export type AccessScope = { kind: "all" } | { kind: "own"; userId: string };

const UserIdSchema = z.string().uuid();

export function isAdmin(session: Pick<AnalystSession, "role">): boolean {
  return session.role === "admin";
}

/**
 * `requestedUser` is the optional `?user=` filter. Analysts get their own scope whatever they ask
 * for; an admin gets everyone, or one user when the filter is a valid id.
 */
export function accessScope(session: Pick<AnalystSession, "role" | "userId">, requestedUser?: string | null): AccessScope {
  if (!isAdmin(session)) return { kind: "own", userId: session.userId };
  const parsed = UserIdSchema.safeParse(requestedUser?.trim());
  return parsed.success ? { kind: "own", userId: parsed.data } : { kind: "all" };
}

/** True when a row owned by `ownerId` is readable under `scope`. Unowned rows are admin-only. */
export function scopeAllows(scope: AccessScope, ownerId: string | null | undefined): boolean {
  return scope.kind === "all" || (Boolean(ownerId) && ownerId === scope.userId);
}
