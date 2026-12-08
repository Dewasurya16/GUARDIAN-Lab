import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), listJobs: vi.fn(), codesByIds: vi.fn() }));

vi.mock("@/lib/auth/session", () => ({ getCurrentAnalystSession: mocks.auth }));
vi.mock("@/lib/db/connection-mode", () => ({ isSupabaseConfigured: () => false }));
vi.mock("@/features/soc-workspace/sim-store", () => ({ listSimulationScanJobs: mocks.listJobs }));
vi.mock("@/features/cases/repository", () => ({ getCasesRepository: () => ({ codesByIds: mocks.codesByIds }) }));

const { GET } = await import("@/app/api/modules/jobs/route");

const SHA = "c".repeat(64);
const row = (id: string, riskScore: number, verdict: string, incidentId: string | null = null) => ({
  id,
  incident_id: incidentId,
  queue_name: "guardians-malware",
  bullmq_job_id: id,
  module: "malware_scan",
  status: "completed",
  payload: {},
  result: { module: "malware_scan", report: { sha256: SHA, fileName: `${id}.exe`, verdict, riskScore } },
  created_at: "2026-12-05T10:00:00.000Z",
  completed_at: "2026-12-05T10:00:01.000Z",
});

const get = (query = "") => GET(new Request(`http://localhost/api/modules/jobs${query}`));

beforeEach(() => {
  mocks.auth.mockResolvedValue({ status: "authenticated", session: { userId: "u1", role: "soc_analyst" } });
  mocks.listJobs.mockReset();
  mocks.codesByIds.mockReset();
  mocks.codesByIds.mockResolvedValue({ "case-1": "KS-20261205-AB12" });
  mocks.listJobs.mockReturnValue([
    row("a", 95, "malicious", "case-1"),
    row("b", 75, "suspicious"),
    row("c", 10, "benign"),
    row("d", 80, "malicious"),
  ]);
});

describe("GET /api/modules/jobs", () => {
  it("leaves identity OSINT lookups out of the history, including ones stored before they stopped being kept", async () => {
    mocks.listJobs.mockReturnValue([{ ...row("osint", 10, "benign"), queue_name: "guardians-identity", module: "osint_phishing" }, row("a", 95, "malicious")]);
    const body = await (await get()).json();
    expect(body.data.map((job: { id: string }) => job.id)).toEqual(["a"]);
  });

  it("requires an analyst session", async () => {
    mocks.auth.mockResolvedValue({ status: "unauthenticated" });
    expect((await get()).status).toBe(401);
  });

  it("rejects an unknown severity and a limit above 200", async () => {
    expect((await get("?severity=abc")).status).toBe(422);
    expect((await get("?limit=201")).status).toBe(422);
  });

  it("adds a summary and the linked case id to every row", async () => {
    const body = await (await get()).json();
    expect(body.data).toHaveLength(4);
    expect(body.data[0]).toMatchObject({ id: "a", caseId: "case-1", caseCode: "KS-20261205-AB12", summary: { severity: "critical", indicator: SHA } });
    expect(body.data[2]).toMatchObject({ caseId: null, caseCode: null, summary: { severity: "low", verdict: "benign" } });
  });

  it("still returns rows when case codes cannot be read", async () => {
    mocks.codesByIds.mockRejectedValue(new Error("db down"));
    const response = await get();
    expect(response.status).toBe(200);
    expect((await response.json()).data[0]).toMatchObject({ caseId: "case-1", caseCode: null });
  });

  it("filters by severity after summarizing and then applies the limit", async () => {
    const body = await (await get("?severity=high&limit=1")).json();
    expect(body.data.map((r: { id: string }) => r.id)).toEqual(["b"]);
    expect(mocks.listJobs).toHaveBeenCalledWith(expect.objectContaining({ limit: 500 }));

    const all = await (await get("?severity=high")).json();
    expect(all.data.map((r: { id: string }) => r.id)).toEqual(["b", "d"]);
  });
});
