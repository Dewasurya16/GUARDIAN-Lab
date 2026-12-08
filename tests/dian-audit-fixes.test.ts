import { beforeEach, describe, expect, it, vi } from "vitest";
import { ASSISTANT_PAGES } from "@/features/assistant/catalog";
import { resultJobQueryFor } from "@/features/assistant/dian-speech";
import { instantCommand } from "@/lib/assistant/engine";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  loadCommandStats: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({ getCurrentAnalystSession: mocks.auth }));
vi.mock("@/features/command-center/load-stats", () => ({
  loadCommandStats: mocks.loadCommandStats,
}));
vi.mock("@/lib/ai/command-briefing", () => ({
  briefingChatText: () => "Ringkasan",
  cachedBriefing: () => null,
  freshBriefing: vi.fn().mockResolvedValue(null),
}));

const { socAiBriefing } = await import("@/lib/mcp/tools/soc");
const { GET: getJobRoute } = await import("@/app/api/assistant/jobs/[id]/route");

beforeEach(() => {
  mocks.loadCommandStats.mockReset().mockResolvedValue({
    range: { days: 7, from: "2026-11-30", to: "2026-12-06" },
    totals: { scans: 0, dangerous: 0, activeCases: 0, criticalCases: 0 },
    previous: null,
    daily: [],
    modules: [],
    verdicts: { malicious: 0, suspicious: 0, benign: 0, unknown: 0 },
    orbit: [],
    truncated: false,
  });
  mocks.auth.mockReset();
});

describe("Dian Bug #1: role-scoped soc_ai_briefing & inactive 403 on jobs route", () => {
  it("scopes soc_ai_briefing to the analyst's own userId, while admins read team-wide stats", async () => {
    await socAiBriefing.run({ days: 7 }, {
      userId: "analyst-42",
      role: "soc_analyst",
      entry: "voice",
    });
    expect(mocks.loadCommandStats).toHaveBeenCalledWith(7, "service", "analyst-42");

    mocks.loadCommandStats.mockClear();
    await socAiBriefing.run({ days: 14 }, {
      userId: "admin-1",
      role: "admin",
      entry: "voice",
    });
    expect(mocks.loadCommandStats).toHaveBeenCalledWith(14, "service", undefined);
  });

  it("returns 403 (not 401) when an inactive analyst polls /api/assistant/jobs/[id]", async () => {
    mocks.auth.mockResolvedValue({ status: "inactive", message: "Akun dinonaktifkan." });
    const res = await getJobRoute(new Request("http://localhost/api/assistant/jobs/job_abcdef123"), {
      params: Promise.resolve({ id: "job_abcdef123" }),
    });
    expect(res.status).toBe(403);
  });
});

describe("Dian Bug #4: catalog has no dead landing anchors and supports QR, Users, and MCP", () => {
  it("removes dead #act-manifesto and #act-command anchors and updates 8 Modul title", () => {
    const hrefs = ASSISTANT_PAGES.map((p) => p.href);
    expect(hrefs).not.toContain("/#act-manifesto");
    expect(hrefs).not.toContain("/#act-command");
    const modulesPage = ASSISTANT_PAGES.find((p) => p.id === "landing-modules");
    expect(modulesPage?.title).toContain("8 Modul");
  });

  it("opens QR Phishing, Manajemen User, and Akses MCP via instantCommand", () => {
    expect(instantCommand("buka QR phishing", null)?.action?.href).toBe("/dashboard/qr-phising");
    expect(instantCommand("buka manajemen user", null)?.action?.href).toBe("/dashboard/users");
    expect(instantCommand("buka akses mcp", null)?.action?.href).toBe("/dashboard/mcp");
  });
});

describe("Dian Bug #5: resultJobQueryFor scopes each module to its own queue/module", () => {
  it("separates web-security from qr-phising and phishing from osint/data-breach", () => {
    expect(resultJobQueryFor("/dashboard/modules/web-security")).toBe(
      "queue=guardians-web-security&limit=1",
    );
    expect(resultJobQueryFor("/dashboard/qr-phising")).toBe(
      "queue=guardians-qr-phishing&limit=1",
    );
    expect(resultJobQueryFor("/dashboard/modules/phishing")).toBe(
      "queue=guardians-osint&limit=1",
    );
    // OSINT lookups are not kept as scan jobs, so there is nothing to look up.
    expect(resultJobQueryFor("/dashboard/modules/osint")).toBeNull();
    expect(resultJobQueryFor("/dashboard/modules/data-breach")).toBe(
      "queue=guardians-data-breach&limit=1",
    );
    expect(resultJobQueryFor("/dashboard/modules/malware-scan")).toBe(
      "module=malware_scan&limit=1",
    );
    expect(resultJobQueryFor("/dashboard/modules/os-hardening")).toBe(
      "module=os_hardening&limit=1",
    );
    expect(resultJobQueryFor("/dashboard/riwayat")).toBeNull();
  });
});
