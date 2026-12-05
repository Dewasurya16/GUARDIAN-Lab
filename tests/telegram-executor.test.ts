import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/soc-workspace/repository", () => {
  const repo = {
    appendAuditLog: async () => ({}),
    listAuditLogs: async () => [{ id: "l1", action: "telegram_linked", actorType: "user", resourceType: "telegram", createdAt: "2026-12-03T10:15:00Z" }],
    getOverviewMetrics: async () => ({ scansLast7Days: 4, totalAuditLogs: 12, isSimulationMode: false }),
  };
  return { getSocWorkspaceRepository: () => repo, getServiceSocWorkspaceRepository: () => repo };
});

const { executeTelegramFeature } = await import("@/lib/telegram/executor");
const { resetPolicyState } = await import("@/lib/mcp/policy");
const analyst = { userId: "user-1", role: "soc_analyst" as const };
beforeEach(() => resetPolicyState());

describe("Telegram SOC menu runs the GUARDIAN tools", () => {
  it("summarises the SOC workspace", async () => {
    expect(await executeTelegramFeature("overview", "", analyst)).toContain("Scan 7 hari terakhir: 4");
  });

  it("shows the audit log to admins only", async () => {
    expect(await executeTelegramFeature("audit", "", analyst)).toBe("Fitur ini hanya untuk Admin SOC.");
    expect(await executeTelegramFeature("audit", "", { ...analyst, role: "admin" })).toContain("telegram linked");
  });
});
