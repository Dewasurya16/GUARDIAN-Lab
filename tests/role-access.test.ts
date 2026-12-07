import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), listAuditLogs: vi.fn(), users: vi.fn() }));

vi.mock("@/lib/auth/session", () => ({ getCurrentAnalystSession: mocks.auth }));
vi.mock("@/features/soc-workspace/repository", () => ({
  getSocWorkspaceRepository: () => ({ isSimulationMode: true, listAuditLogs: mocks.listAuditLogs, appendAuditLog: vi.fn().mockResolvedValue({}) }),
}));
vi.mock("@/features/users/repository", () => ({ getUsersRepository: mocks.users }));

const { accessScope, scopeAllows } = await import("@/lib/auth/access");
const { checkUserChange } = await import("@/features/users/rules");
const { createSimulationCasesRepository } = await import("@/features/cases/sim-repository");
const { appendSimulationScanJob, listSimulationScanJobs } = await import("@/features/soc-workspace/sim-store");
const auditRoute = await import("@/app/api/audit-logs/route");
const usersRoute = await import("@/app/api/admin/users/route");
const userRoute = await import("@/app/api/admin/users/[id]/route");

const ANALYST = "00000000-0000-4000-8000-000000000001";
const ADMIN = "00000000-0000-4000-8000-000000000002";
const OTHER = "00000000-0000-4000-8000-000000000003";

const session = (userId: string, role: "soc_analyst" | "admin") => ({
  status: "authenticated",
  session: { userId, email: `${role}@instansi.go.id`, fullName: role, role, isActive: true, isSimulation: false, mfaVerifiedAt: new Date() },
});

const user = (id: string, role: "soc_analyst" | "admin", isActive = true) => ({
  id, email: `${id.slice(-1)}@instansi.go.id`, fullName: `User ${id.slice(-1)}`, department: "SOC", role, isActive, createdAt: "2026-12-01T00:00:00Z",
});

describe("accessScope", () => {
  it("pins analysts to themselves whatever they ask for", () => {
    expect(accessScope({ role: "soc_analyst", userId: ANALYST }, OTHER)).toEqual({ kind: "own", userId: ANALYST });
    expect(accessScope({ role: "soc_analyst", userId: ANALYST })).toEqual({ kind: "own", userId: ANALYST });
  });

  it("gives admins everyone, or one user when the filter is a valid id", () => {
    expect(accessScope({ role: "admin", userId: ADMIN })).toEqual({ kind: "all" });
    expect(accessScope({ role: "admin", userId: ADMIN }, OTHER)).toEqual({ kind: "own", userId: OTHER });
    expect(accessScope({ role: "admin", userId: ADMIN }, "x' or 1=1")).toEqual({ kind: "all" });
  });

  it("treats unowned rows as admin-only", () => {
    expect(scopeAllows({ kind: "own", userId: ANALYST }, null)).toBe(false);
    expect(scopeAllows({ kind: "all" }, null)).toBe(true);
  });
});

describe("checkUserChange", () => {
  it("stops an admin from demoting or deactivating themselves", () => {
    const self = user(ADMIN, "admin");
    expect(checkUserChange({ actorId: ADMIN, target: self, change: { role: "soc_analyst" }, activeAdminCount: 3 })).toMatchObject({ ok: false, code: "SELF_LOCKOUT" });
    expect(checkUserChange({ actorId: ADMIN, target: self, change: { isActive: false }, activeAdminCount: 3 })).toMatchObject({ ok: false, code: "SELF_LOCKOUT" });
  });

  it("never leaves zero active admins", () => {
    const lastAdmin = user(OTHER, "admin");
    expect(checkUserChange({ actorId: ADMIN, target: lastAdmin, change: { isActive: false }, activeAdminCount: 1 })).toMatchObject({ ok: false, code: "LAST_ADMIN" });
    expect(checkUserChange({ actorId: ADMIN, target: lastAdmin, change: { isActive: false }, activeAdminCount: 2 })).toEqual({ ok: true });
  });

  it("allows promoting analysts and reactivating accounts", () => {
    expect(checkUserChange({ actorId: ADMIN, target: user(ANALYST, "soc_analyst"), change: { role: "admin" }, activeAdminCount: 1 })).toEqual({ ok: true });
    expect(checkUserChange({ actorId: ADMIN, target: user(ANALYST, "soc_analyst", false), change: { isActive: true }, activeAdminCount: 1 })).toEqual({ ok: true });
  });
});

describe("per-user history and cases in simulation", () => {
  let dir: string;
  let store: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "guardians-access-"));
    store = path.join(dir, "sim-store.json");
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const scan = (requestedBy: string) =>
    appendSimulationScanJob(
      { queue_name: "guardians-qr", bullmq_job_id: `j-${requestedBy}-${Math.random()}`, module: "web_security", status: "completed", payload: {}, result: {}, completed_at: new Date().toISOString(), requested_by: requestedBy },
      store,
    );

  it("lists only the requester's scans when filtered", () => {
    scan(ANALYST);
    scan(OTHER);
    expect(listSimulationScanJobs({ requestedBy: ANALYST }, store).map((job) => job.requested_by)).toEqual([ANALYST]);
    expect(listSimulationScanJobs({}, store)).toHaveLength(2);
  });

  it("shows a case to its opener and to analysts holding a scan in it, and to no one else", async () => {
    const repo = createSimulationCasesRepository(store);
    const mine = await repo.create({ title: "A", indicator: "a.test", severity: "high", sourceModule: "web_security", actorId: ANALYST });
    const theirs = await repo.create({ title: "B", indicator: "b.test", severity: "high", sourceModule: "web_security", actorId: OTHER });
    const shared = await repo.create({ title: "C", indicator: "c.test", severity: "high", sourceModule: "web_security", actorId: OTHER });
    await repo.attachScan(shared.id, scan(ANALYST).id, ANALYST);

    const visible = (await repo.list({ limit: 10, visibleTo: ANALYST })).map((record) => record.id).sort();
    expect(visible).toEqual([mine.id, shared.id].sort());
    expect(await repo.isVisibleTo(theirs.id, ANALYST)).toBe(false);
    expect(await repo.isVisibleTo(shared.id, ANALYST)).toBe(true);
    expect(await repo.list({ limit: 10 })).toHaveLength(3);
  });
});

describe("GET /api/audit-logs", () => {
  beforeEach(() => mocks.listAuditLogs.mockReset().mockResolvedValue([]));

  it("filters an analyst to their own entries even when they ask for someone else", async () => {
    mocks.auth.mockResolvedValue(session(ANALYST, "soc_analyst"));
    await auditRoute.GET(new Request(`http://localhost/api/audit-logs?user=${OTHER}`));
    expect(mocks.listAuditLogs).toHaveBeenCalledWith(expect.objectContaining({ actorId: ANALYST }));
  });

  it("lets an admin read everything or narrow to one user", async () => {
    mocks.auth.mockResolvedValue(session(ADMIN, "admin"));
    await auditRoute.GET(new Request("http://localhost/api/audit-logs"));
    expect(mocks.listAuditLogs).toHaveBeenLastCalledWith(expect.objectContaining({ actorId: undefined }));
    await auditRoute.GET(new Request(`http://localhost/api/audit-logs?user=${OTHER}`));
    expect(mocks.listAuditLogs).toHaveBeenLastCalledWith(expect.objectContaining({ actorId: OTHER }));
  });
});

describe("/api/admin/users", () => {
  const repo = {
    readOnly: false,
    list: vi.fn(),
    get: vi.fn(),
    countActiveAdmins: vi.fn(),
    update: vi.fn(),
    sendPasswordReset: vi.fn(),
  };
  const patch = (id: string, body: unknown) =>
    userRoute.PATCH(
      new Request(`http://localhost/api/admin/users/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      { params: Promise.resolve({ id }) },
    );

  beforeEach(() => {
    Object.values(repo).forEach((value) => typeof value === "function" && value.mockReset());
    mocks.users.mockReturnValue(repo);
  });

  it("refuses analysts", async () => {
    mocks.auth.mockResolvedValue(session(ANALYST, "soc_analyst"));
    expect((await usersRoute.GET(new Request("http://localhost/api/admin/users"))).status).toBe(403);
    expect((await patch(OTHER, { role: "admin" })).status).toBe(403);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it("lists users for an admin", async () => {
    mocks.auth.mockResolvedValue(session(ADMIN, "admin"));
    repo.list.mockResolvedValue([user(ADMIN, "admin"), user(ANALYST, "soc_analyst")]);
    const response = await usersRoute.GET(new Request("http://localhost/api/admin/users"));
    expect(response.status).toBe(200);
    expect((await response.json()).data).toMatchObject({ selfId: ADMIN, readOnly: false });
  });

  it("asks for a fresh authenticator code before changing a user", async () => {
    const stale = session(ADMIN, "admin");
    mocks.auth.mockResolvedValue({ ...stale, session: { ...stale.session, mfaVerifiedAt: new Date(Date.now() - 10 * 60_000) } });
    const response = await patch(ANALYST, { role: "admin" });
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("MFA_STEP_UP_REQUIRED");
    expect(repo.update).not.toHaveBeenCalled();
  });

  it("applies a role change and refuses self-lockout", async () => {
    mocks.auth.mockResolvedValue(session(ADMIN, "admin"));
    repo.countActiveAdmins.mockResolvedValue(2);
    repo.get.mockImplementation(async (id: string) => (id === ADMIN ? user(ADMIN, "admin") : user(ANALYST, "soc_analyst")));
    repo.update.mockResolvedValue(user(ANALYST, "admin"));

    expect((await patch(ANALYST, { role: "admin" })).status).toBe(200);
    expect(repo.update).toHaveBeenCalledWith(ANALYST, { role: "admin" });

    const self = await patch(ADMIN, { isActive: false });
    expect(self.status).toBe(409);
    expect((await self.json()).error.code).toBe("SELF_LOCKOUT");
  });

  it("rejects unknown fields and empty changes", async () => {
    mocks.auth.mockResolvedValue(session(ADMIN, "admin"));
    expect((await patch(ANALYST, { email: "x@y.z" })).status).toBe(422);
    expect((await patch(ANALYST, {})).status).toBe(422);
  });
});
