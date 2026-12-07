import { z } from "zod";
import type { AnalystRole } from "@/lib/db/database.types";

export interface ManagedUser {
  id: string;
  email: string;
  fullName: string;
  department: string;
  role: AnalystRole;
  isActive: boolean;
  createdAt: string;
}

export const UserChangeSchema = z
  .object({
    role: z.enum(["soc_analyst", "admin"]).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((change) => change.role !== undefined || change.isActive !== undefined, {
    message: "Tidak ada perubahan yang dikirim.",
  });
export type UserChange = z.infer<typeof UserChangeSchema>;

export type UserChangeCheck =
  | { ok: true }
  | { ok: false; status: 409; code: "SELF_LOCKOUT" | "LAST_ADMIN"; message: string };

/** True when the change takes the user out of the set of active admins. */
function removesAdmin(target: ManagedUser, change: UserChange): boolean {
  const wasActiveAdmin = target.role === "admin" && target.isActive;
  const staysAdmin = (change.role ?? target.role) === "admin" && (change.isActive ?? target.isActive);
  return wasActiveAdmin && !staysAdmin;
}

/**
 * Spec R6: an admin cannot demote or deactivate themselves, and no change may leave zero active
 * admins, or nobody could manage users again without database access.
 */
export function checkUserChange(input: {
  actorId: string;
  target: ManagedUser;
  change: UserChange;
  activeAdminCount: number;
}): UserChangeCheck {
  const { actorId, target, change, activeAdminCount } = input;
  if (target.id === actorId && removesAdmin(target, change)) {
    return { ok: false, status: 409, code: "SELF_LOCKOUT", message: "Anda tidak bisa menurunkan peran atau menonaktifkan akun Anda sendiri." };
  }
  if (removesAdmin(target, change) && activeAdminCount <= 1) {
    return { ok: false, status: 409, code: "LAST_ADMIN", message: "Minimal harus ada satu admin aktif. Jadikan user lain admin terlebih dahulu." };
  }
  return { ok: true };
}

/**
 * An admin who loses both the phone and the mailbox can only be let back in by another admin's
 * Reset Authenticator, so one active admin is a single point of lock-out.
 */
export function needsBackupAdmin(users: ManagedUser[]): boolean {
  return users.filter((user) => user.role === "admin" && user.isActive).length < 2;
}
