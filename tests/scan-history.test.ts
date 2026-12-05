import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  supabaseConfigured: false,
  insertResult: { data: { id: "row-1" } as { id: string } | null, error: null as { message: string } | null },
  appendSimulationScanJob: vi.fn(() => ({ id: "sim-1" })),
  fileFinding: vi.fn(async () => ({ caseId: "case-1", created: true })),
}));

vi.mock("@/features/cases/file-finding", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/cases/file-finding")>()),
  fileFinding: mocks.fileFinding,
}));

vi.mock("@/lib/db/connection-mode", () => ({ isSupabaseConfigured: () => mocks.supabaseConfigured }));
vi.mock("@/features/soc-workspace/sim-store", () => ({ appendSimulationScanJob: mocks.appendSimulationScanJob }));
vi.mock("@/lib/db/supabase-admin", () => ({
  createSupabaseAdminClient: () => ({
    from: () => ({ insert: () => ({ select: () => ({ single: async () => mocks.insertResult }) }) }),
  }),
}));

const { recordCompletedScanJob } = await import("@/features/soc-workspace/scan-history");

const input = {
  module: "web_security" as const,
  queueName: "guardians-qr",
  jobId: "qr-1",
  requestedBy: "u1",
  payload: { url: "https://contoh.go.id" },
  result: { verdict: "benign" },
};

beforeEach(() => {
  mocks.supabaseConfigured = false;
  mocks.insertResult = { data: { id: "row-1" }, error: null };
  mocks.appendSimulationScanJob.mockClear();
  mocks.fileFinding.mockReset();
  mocks.fileFinding.mockResolvedValue({ caseId: "case-1", created: true });
});

const dangerous = {
  ...input,
  payload: { scanType: "qr_link", url: "https://a.bank-x-login.com/1" },
  result: { qrReport: { inputUrl: "https://a.bank-x-login.com/1", finalUrl: "https://a.bank-x-login.com/1", verdict: "malicious", riskScore: 92 } },
};

describe("recordCompletedScanJob filing into cases", () => {
  it("files a dangerous finding automatically with the saved row id", async () => {
    expect(await recordCompletedScanJob(dangerous)).toEqual({ id: "sim-1" });
    expect(mocks.fileFinding).toHaveBeenCalledWith({
      scanJobId: "sim-1",
      summary: expect.objectContaining({ indicator: "bank-x-login.com", severity: "critical" }),
      actorId: "u1",
      manual: false,
    });
  });

  it("does not file harmless findings", async () => {
    await recordCompletedScanJob(input);
    expect(mocks.fileFinding).not.toHaveBeenCalled();
  });

  it("keeps the history row when filing fails", async () => {
    mocks.fileFinding.mockRejectedValue(new Error("db down"));
    expect(await recordCompletedScanJob(dangerous)).toEqual({ id: "sim-1" });
  });
});

describe("recordCompletedScanJob", () => {
  it("returns the id of the saved history row in simulation mode", async () => {
    expect(await recordCompletedScanJob(input)).toEqual({ id: "sim-1" });
    expect(mocks.appendSimulationScanJob).toHaveBeenCalledWith(expect.objectContaining({ module: "web_security", status: "completed" }));
  });

  it("returns the id of the inserted Supabase row", async () => {
    mocks.supabaseConfigured = true;
    expect(await recordCompletedScanJob(input)).toEqual({ id: "row-1" });
  });

  it("returns null instead of throwing when Supabase refuses the row", async () => {
    mocks.supabaseConfigured = true;
    mocks.insertResult = { data: null, error: { message: "violates not-null constraint" } };
    expect(await recordCompletedScanJob(input)).toBeNull();
  });
});
