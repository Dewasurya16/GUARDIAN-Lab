import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), listJobs: vi.fn(), listCases: vi.fn() }));

vi.mock("@/lib/auth/session", () => ({ getCurrentAnalystSession: mocks.auth }));
vi.mock("@/lib/db/connection-mode", () => ({ isSupabaseConfigured: () => false }));
vi.mock("@/features/soc-workspace/sim-store", () => ({ listSimulationScanJobs: mocks.listJobs }));
vi.mock("@/features/cases/repository", () => ({ getCasesRepository: () => ({ list: mocks.listCases }) }));

const { GET } = await import("@/app/api/dashboard/command/route");
const get = (query = "") => GET(new Request(`http://localhost/api/dashboard/command${query}`));

beforeEach(() => {
  mocks.auth.mockResolvedValue({ status: "authenticated", session: { userId: "u1", role: "soc_analyst" } });
  mocks.listJobs.mockReset();
  mocks.listJobs.mockReturnValue([
    {
      module: "malware_scan",
      payload: {},
      result: { report: { sha256: "b".repeat(64), fileName: "a.exe", verdict: "malicious", riskScore: 92 } },
      created_at: new Date().toISOString(),
      completed_at: new Date().toISOString(),
    },
  ]);
  mocks.listCases.mockReset();
  mocks.listCases.mockResolvedValue([]);
});

describe("GET /api/dashboard/command", () => {
  it("requires an analyst session", async () => {
    mocks.auth.mockResolvedValue({ status: "unauthenticated" });
    expect((await get()).status).toBe(401);
  });

  it("accepts only the 7, 14 and 30 day ranges", async () => {
    expect((await get("?days=5")).status).toBe(422);
    expect((await get("?days=30")).status).toBe(200);
  });

  it("returns stats for the default 7 day range and asks for open and investigating cases", async () => {
    const response = await get();
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = await response.json();
    expect(body.data.daily).toHaveLength(7);
    expect(body.data.totals).toMatchObject({ scans: 1, dangerous: 1 });
    expect(mocks.listCases).toHaveBeenCalledWith({ status: "open", limit: 100 });
    expect(mocks.listCases).toHaveBeenCalledWith({ status: "investigating", limit: 100 });
  });

  it("hides storage errors behind a fixed message", async () => {
    mocks.listCases.mockRejectedValue(new Error('relation "secret" does not exist'));
    const response = await get();
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("secret");
  });
});
