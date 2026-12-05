import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  supabaseConfigured: false,
  insertResult: { data: { id: "row-1" } as { id: string } | null, error: null as { message: string } | null },
  appendSimulationScanJob: vi.fn(() => ({ id: "sim-1" })),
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
