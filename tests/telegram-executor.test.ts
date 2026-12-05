import { beforeEach, describe, expect, it, vi } from "vitest";

const incidents = [
  { id: "i1", code: "INC-2026-001", title: "Phishing ke bagian keuangan", description: "", severity: "high", status: "open", dataClassification: "internal_sensitive", sourceModule: "phishing", summary: null, createdBy: null, createdAt: "2026-12-01T00:00:00Z", updatedAt: "" },
  { id: "i2", code: "INC-2026-002", title: "Malware di laptop", description: "", severity: "low", status: "resolved", dataClassification: "internal_sensitive", sourceModule: "malware_scan", summary: null, createdBy: null, createdAt: "2026-12-02T00:00:00Z", updatedAt: "" },
];
const listIncidents = vi.fn(async (filters: { search?: string }) => incidents.filter(i => !filters.search || i.title.toLowerCase().includes(filters.search.toLowerCase())));
vi.mock("@/features/soc-workspace/repository", () => {
  const repo = {
    appendAuditLog: async () => ({}),
    listIncidents,
    listApprovals: async () => [{ id: "a1", incidentId: "i1", incidentCode: "INC-2026-001", actionType: "block_domain", actionSummary: "Blokir domain phishing", targetResource: "x", riskLevel: "high", status: "pending", requestedBy: null, decidedBy: null, decisionReason: null, decidedAt: null }],
    listAuditLogs: async () => [{ id: "l1", action: "telegram_linked", actorType: "user", resourceType: "telegram", createdAt: "2026-12-03T10:15:00Z" }],
    getOverviewMetrics: async () => ({ openIncidents: 3, criticalIncidents: 1, pendingApprovals: 1, totalAuditLogs: 12, isSimulationMode: false }),
  };
  return { getSocWorkspaceRepository: () => repo, getServiceSocWorkspaceRepository: () => repo };
});

const { executeTelegramFeature } = await import("@/lib/telegram/executor");
const { resetPolicyState } = await import("@/lib/mcp/policy");
const analyst = { userId: "user-1", role: "soc_analyst" as const };
beforeEach(() => resetPolicyState());

describe("Telegram SOC menu runs the GUARDIAN tools", () => {
  it("summarises the SOC workspace", async () => {
    expect(await executeTelegramFeature("overview", "", analyst)).toContain("Insiden terbuka: 3");
  });

  it("lists recent incidents and says how to open one", async () => {
    const reply = await executeTelegramFeature("incidents", "", analyst);
    expect(reply).toContain("INC-2026-001");
    expect(reply).toContain("INC-2026-002");
    expect(reply).toContain("Kirim kode insiden");
  });

  it("shows the incident whose code appears in the message", async () => {
    const reply = await executeTelegramFeature("incidents", "detail inc-2026-002 dong", analyst);
    expect(reply).toContain("Malware di laptop");
    expect(reply).toContain("Status: selesai");
    expect(reply).not.toContain("INC-2026-001");
  });

  it("searches incidents by keyword when no code is given", async () => {
    const reply = await executeTelegramFeature("incidents", "phishing", analyst);
    expect(listIncidents).toHaveBeenLastCalledWith({ search: "phishing" });
    expect(reply).toContain("INC-2026-001");
    expect(reply).not.toContain("INC-2026-002");
  });

  it("lists pending approvals without deciding them", async () => {
    const reply = await executeTelegramFeature("approvals", "", analyst);
    expect(reply).toContain("Blokir domain phishing");
    expect(reply).toContain("halaman Persetujuan");
  });

  it("shows the audit log to admins only", async () => {
    expect(await executeTelegramFeature("audit", "", analyst)).toBe("Fitur ini hanya untuk Admin SOC.");
    expect(await executeTelegramFeature("audit", "", { ...analyst, role: "admin" })).toContain("telegram linked");
  });
});
