import { describe, expect, it } from "vitest";
import { needsBackupAdmin, type ManagedUser } from "@/features/users/rules";

const user = (role: "admin" | "soc_analyst", isActive = true): ManagedUser => ({
  id: `${role}-${Math.random()}`, email: "x@instansi.go.id", fullName: "X", department: "SOC", role, isActive, createdAt: "2026-12-01T00:00:00Z",
});

describe("needsBackupAdmin", () => {
  it("warns while fewer than two active admins could reset each other's authenticator", () => {
    expect(needsBackupAdmin([user("admin"), user("soc_analyst")])).toBe(true);
    expect(needsBackupAdmin([user("admin"), user("admin", false)])).toBe(true);
    expect(needsBackupAdmin([user("admin"), user("admin")])).toBe(false);
  });
});
