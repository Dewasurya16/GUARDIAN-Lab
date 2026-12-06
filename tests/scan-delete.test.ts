import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ScanDeletionStore, StoredScan } from "@/features/scan-history/delete-scan";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), deleteScan: vi.fn(), audit: vi.fn() }));

vi.mock("@/lib/auth/session", () => ({ getCurrentAnalystSession: mocks.auth }));
vi.mock("@/features/soc-workspace/repository", () => ({ getSocWorkspaceRepository: () => ({ appendAuditLog: mocks.audit }) }));

const { deleteScan } = await import("@/features/scan-history/delete-scan");

const ANALYST = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-000000000003";
const SCAN_ID = "11111111-1111-4111-8111-111111111111";

function fakeStore(rows: StoredScan[]): ScanDeletionStore & { removed: string[] } {
  const removed: string[] = [];
  return {
    removed,
    async find(id) {
      return rows.find((row) => row.id === id && !removed.includes(id)) ?? null;
    },
    async remove(id) {
      removed.push(id);
    },
    async caseCode() {
      return "KS-2026-0007";
    },
  };
}

const scan = (over: Partial<StoredScan> = {}): StoredScan => ({ id: SCAN_ID, requestedBy: ANALYST, caseId: null, module: "web_security", ...over });

describe("deleteScan", () => {
  it("lets an analyst delete their own scan", async () => {
    const store = fakeStore([scan()]);
    expect(await deleteScan(SCAN_ID, { kind: "own", userId: ANALYST }, store)).toMatchObject({ ok: true });
    expect(store.removed).toEqual([SCAN_ID]);
  });

  it("answers someone else's scan as not found and leaves it in place", async () => {
    const store = fakeStore([scan({ requestedBy: OTHER })]);
    expect(await deleteScan(SCAN_ID, { kind: "own", userId: ANALYST }, store)).toMatchObject({ ok: false, status: 404 });
    expect(store.removed).toEqual([]);
  });

  it("lets an admin delete anyone's scan, including unowned system scans", async () => {
    const store = fakeStore([scan({ requestedBy: null })]);
    expect(await deleteScan(SCAN_ID, { kind: "all" }, store)).toMatchObject({ ok: true });
  });

  it("keeps scans that are evidence in a case, even for an admin", async () => {
    const store = fakeStore([scan({ caseId: "case-1" })]);
    const result = await deleteScan(SCAN_ID, { kind: "all" }, store);
    expect(result).toMatchObject({ ok: false, status: 409, code: "SCAN_IN_CASE", caseId: "case-1" });
    expect(!result.ok && result.message).toContain("KS-2026-0007");
    expect(store.removed).toEqual([]);
  });
});

describe("DELETE /api/modules/jobs/[id]", () => {
  vi.doMock("@/features/scan-history/delete-scan", () => ({ deleteScan: mocks.deleteScan }));

  const call = async (id: string, origin = "http://localhost") => {
    const { DELETE } = await import("@/app/api/modules/jobs/[id]/route");
    return DELETE(new Request(`http://localhost/api/modules/jobs/${id}`, { method: "DELETE", headers: { origin, host: "localhost" } }), {
      params: Promise.resolve({ id }),
    });
  };

  beforeEach(() => {
    mocks.deleteScan.mockReset();
    mocks.audit.mockReset().mockResolvedValue({});
    mocks.auth.mockResolvedValue({ status: "authenticated", session: { userId: ANALYST, role: "soc_analyst" } });
  });

  it("pins an analyst to their own scans, audits the deletion and answers 200", async () => {
    mocks.deleteScan.mockResolvedValue({ ok: true, scan: scan() });
    const response = await call(SCAN_ID);
    expect(response.status).toBe(200);
    expect(mocks.deleteScan).toHaveBeenCalledWith(SCAN_ID, { kind: "own", userId: ANALYST });
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "scan_deleted", resourceId: SCAN_ID }));
  });

  it("gives an admin the full scope", async () => {
    mocks.auth.mockResolvedValue({ status: "authenticated", session: { userId: OTHER, role: "admin" } });
    mocks.deleteScan.mockResolvedValue({ ok: true, scan: scan() });
    await call(SCAN_ID);
    expect(mocks.deleteScan).toHaveBeenCalledWith(SCAN_ID, { kind: "all" });
  });

  it("passes on refusals and rejects bad ids, foreign origins and missing sessions", async () => {
    mocks.deleteScan.mockResolvedValue({ ok: false, status: 409, code: "SCAN_IN_CASE", message: "bukti kasus", caseId: "case-1" });
    const refused = await call(SCAN_ID);
    expect(refused.status).toBe(409);
    expect((await refused.json()).error).toMatchObject({ code: "SCAN_IN_CASE", caseId: "case-1" });
    expect(mocks.audit).not.toHaveBeenCalled();

    expect((await call("not-a-uuid")).status).toBe(404);
    expect((await call(SCAN_ID, "https://evil.example")).status).toBe(403);
    mocks.auth.mockResolvedValueOnce({ status: "unauthenticated" });
    expect((await call(SCAN_ID)).status).toBe(401);
  });
});
