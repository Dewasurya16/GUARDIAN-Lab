import { SIMULATION_USERS } from "@/lib/auth/middleware-guard";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import type { Database } from "@/lib/db/database.types";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import type { ManagedUser, UserChange } from "./rules";

type ProfileRow = Database["public"]["Tables"]["user_profiles"]["Row"];

const COLUMNS = "id, email, full_name, department, role, is_active, created_at";

export interface UsersRepository {
  /** Simulation has two fixed accounts and no mailbox: it lists, but never changes anything. */
  readonly readOnly: boolean;
  list(): Promise<ManagedUser[]>;
  get(id: string): Promise<ManagedUser | null>;
  countActiveAdmins(): Promise<number>;
  update(id: string, change: UserChange): Promise<ManagedUser | null>;
  /** Sends Supabase's recovery email (through the SMTP set up for Resend) to the user's address. */
  sendPasswordReset(email: string, redirectTo: string): Promise<void>;
  /** Deletes every authenticator of the user; returns how many were removed. */
  resetAuthenticators(userId: string): Promise<number>;
}

function toUser(row: Pick<ProfileRow, "id" | "email" | "full_name" | "department" | "role" | "is_active" | "created_at">): ManagedUser {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    department: row.department,
    role: row.role,
    isActive: row.is_active,
    createdAt: row.created_at,
  };
}

// The admin client is required: analysts cannot read other profiles under RLS, and the API route
// has already checked that the caller is an admin before any of these run.
function createSupabaseUsersRepository(): UsersRepository {
  const admin = createSupabaseAdminClient();
  return {
    readOnly: false,
    async list() {
      const { data, error } = await admin.from("user_profiles").select(COLUMNS).order("created_at", { ascending: true }).limit(500);
      if (error) throw new Error(`Gagal memuat user: ${error.message}`);
      return (data ?? []).map(toUser);
    },
    async get(id) {
      const { data, error } = await admin.from("user_profiles").select(COLUMNS).eq("id", id).maybeSingle();
      if (error) throw new Error(`Gagal membaca user: ${error.message}`);
      return data ? toUser(data) : null;
    },
    async countActiveAdmins() {
      const { count, error } = await admin
        .from("user_profiles")
        .select("id", { count: "exact", head: true })
        .eq("role", "admin")
        .eq("is_active", true);
      if (error) throw new Error(`Gagal menghitung admin: ${error.message}`);
      return count ?? 0;
    },
    async update(id, change) {
      const patch: Database["public"]["Tables"]["user_profiles"]["Update"] = {};
      if (change.role !== undefined) patch.role = change.role;
      if (change.isActive !== undefined) patch.is_active = change.isActive;
      const { data, error } = await admin.from("user_profiles").update(patch).eq("id", id).select(COLUMNS).maybeSingle();
      if (error) throw new Error(`Gagal mengubah user: ${error.message}`);
      return data ? toUser(data) : null;
    },
    async sendPasswordReset(email, redirectTo) {
      const { error } = await admin.auth.resetPasswordForEmail(email, { redirectTo });
      if (error) throw new Error(`Gagal mengirim reset sandi: ${error.message}`);
    },
    async resetAuthenticators(userId) {
      const { data, error } = await admin.auth.admin.mfa.listFactors({ userId });
      if (error) throw new Error(`Gagal membaca authenticator: ${error.message}`);
      for (const factor of data.factors) {
        const { error: deleteError } = await admin.auth.admin.mfa.deleteFactor({ id: factor.id, userId });
        if (deleteError) throw new Error(`Gagal menghapus authenticator: ${deleteError.message}`);
      }
      return data.factors.length;
    },
  };
}

function createSimulationUsersRepository(): UsersRepository {
  const users = SIMULATION_USERS.map((user) => ({
    id: user.userId,
    email: user.email,
    fullName: user.fullName,
    department: "SOC",
    role: user.role,
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
  }));
  const refuse = async (): Promise<never> => {
    throw new Error("Mode simulasi tidak mendukung perubahan user.");
  };
  return {
    readOnly: true,
    async list() {
      return users;
    },
    async get(id) {
      return users.find((user) => user.id === id) ?? null;
    },
    async countActiveAdmins() {
      return users.filter((user) => user.role === "admin").length;
    },
    update: refuse,
    sendPasswordReset: refuse,
    resetAuthenticators: refuse,
  };
}

export function getUsersRepository(): UsersRepository {
  if (isSupabaseConfigured()) return createSupabaseUsersRepository();
  if (process.env.NODE_ENV === "production") {
    throw new Error("Supabase belum dikonfigurasi pada lingkungan production.");
  }
  return createSimulationUsersRepository();
}
