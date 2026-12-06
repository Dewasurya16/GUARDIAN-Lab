import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), store: "" }));

vi.mock("@/lib/auth/session", () => ({ getCurrentAnalystSession: mocks.auth }));
vi.mock("@/features/cases/repository", async () => {
  const { createSimulationCasesRepository } = await import("@/features/cases/sim-repository");
  return { getCasesRepository: () => createSimulationCasesRepository(mocks.store) };
});

const { appendSimulationScanJob } = await import("@/features/soc-workspace/sim-store");
const casesRoute = await import("@/app/api/cases/route");
const caseRoute = await import("@/app/api/cases/[id]/route");

let dir: string;

const json = (method: string, url: string, body?: unknown, origin = "http://localhost") =>
  new Request(url, { method, headers: { "content-type": "application/json", origin, host: "localhost" }, body: body === undefined ? undefined : JSON.stringify(body) });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

function saveScan(verdict = "benign", riskScore = 5, requestedBy = "u1") {
  return appendSimulationScanJob(
    {
      queue_name: "guardians-qr",
      bullmq_job_id: crypto.randomUUID(),
      module: "web_security",
      status: "completed",
      payload: { scanType: "qr_link", url: "https://contoh.go.id/" },
      result: { qrReport: { inputUrl: "https://contoh.go.id/", finalUrl: "https://contoh.go.id/", verdict, riskScore } },
      completed_at: new Date().toISOString(),
      requested_by: requestedBy,
    },
    mocks.store,
  );
}

async function fileCase() {
  const scan = saveScan();
  const response = await casesRoute.POST(json("POST", "http://localhost/api/cases", { scanJobId: scan.id }));
  return { scan, response, body: await response.json() };
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "guardians-case-routes-"));
  mocks.store = path.join(dir, "sim-store.json");
  mocks.auth.mockResolvedValue({ status: "authenticated", session: { userId: "u1", role: "soc_analyst" } });
});

afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("cases API", () => {
  it("requires an active analyst session", async () => {
    mocks.auth.mockResolvedValue({ status: "unauthenticated" });
    expect((await casesRoute.GET(json("GET", "http://localhost/api/cases"))).status).toBe(401);
    mocks.auth.mockResolvedValue({ status: "inactive", message: "Akun nonaktif." });
    expect((await caseRoute.PATCH(json("PATCH", "http://localhost/api/cases/x", { status: "investigating" }), params(crypto.randomUUID()))).status).toBe(403);
  });

  it("rejects writes from another origin", async () => {
    const scan = saveScan();
    const response = await casesRoute.POST(json("POST", "http://localhost/api/cases", { scanJobId: scan.id }, "https://evil.example"));
    expect(response.status).toBe(403);
  });

  it("files any scan by hand once (AC8) and refuses a second time", async () => {
    const { scan, response, body } = await fileCase();
    expect(response.status).toBe(201);
    expect(body.data).toMatchObject({ created: true, caseId: expect.any(String) });

    const again = await casesRoute.POST(json("POST", "http://localhost/api/cases", { scanJobId: scan.id }));
    expect(again.status).toBe(409);
    expect((await again.json()).error.caseId).toBe(body.data.caseId);

    const missing = await casesRoute.POST(json("POST", "http://localhost/api/cases", { scanJobId: crypto.randomUUID() }));
    expect(missing.status).toBe(404);
    expect((await casesRoute.POST(json("POST", "http://localhost/api/cases", { scanJobId: "abc" }))).status).toBe(422);
  });

  it("lists cases and shows one with its timeline", async () => {
    const { body } = await fileCase();
    const list = await (await casesRoute.GET(json("GET", "http://localhost/api/cases?status=open"))).json();
    expect(list.data).toHaveLength(1);
    expect(list.data[0]).toMatchObject({ id: body.data.caseId, status: "open", code: expect.stringMatching(/^KS-/) });
    expect((await casesRoute.GET(json("GET", "http://localhost/api/cases?status=abc"))).status).toBe(422);

    const detail = await (await caseRoute.GET(json("GET", "http://localhost/api/cases/x"), params(body.data.caseId))).json();
    expect(detail.data.case.id).toBe(body.data.caseId);
    expect(detail.data.timeline.map((item: { kind: string }) => item.kind)).toContain("scan");
    expect(detail.data.allowedNext).toEqual(["investigating", "resolved", "false_positive"]);

    expect((await caseRoute.GET(json("GET", "http://localhost/api/cases/x"), params(crypto.randomUUID()))).status).toBe(404);
    expect((await caseRoute.GET(json("GET", "http://localhost/api/cases/x"), params("not-a-uuid"))).status).toBe(404);
  });

  it("needs a note to close a case (AC7) and refuses moves out of a closed case", async () => {
    const { body } = await fileCase();
    const id = body.data.caseId;
    const patch = (payload: unknown) => caseRoute.PATCH(json("PATCH", "http://localhost/api/cases/x", payload), params(id));

    expect((await patch({ status: "resolved" })).status).toBe(422);
    expect((await patch({ status: "resolved", note: "  " })).status).toBe(422);

    const resolved = await patch({ status: "resolved", note: "Domain resmi instansi." });
    expect(resolved.status).toBe(200);
    expect((await resolved.json()).data.status).toBe("resolved");

    const detail = await (await caseRoute.GET(json("GET", "http://localhost/api/cases/x"), params(id))).json();
    expect(detail.data.timeline.at(-1)).toMatchObject({ kind: "status", status: "resolved", note: "Domain resmi instansi." });

    expect((await patch({ status: "investigating" })).status).toBe(409);
  });

  it("keeps an analyst out of another analyst's scans and cases, but lets an admin in", async () => {
    const { body } = await fileCase();
    const id = body.data.caseId;
    const foreignScan = saveScan("benign", 5, "u1");

    mocks.auth.mockResolvedValue({ status: "authenticated", session: { userId: "u2", role: "soc_analyst" } });
    expect((await (await casesRoute.GET(json("GET", "http://localhost/api/cases"))).json()).data).toEqual([]);
    expect((await caseRoute.GET(json("GET", "http://localhost/api/cases/x"), params(id))).status).toBe(404);
    expect((await caseRoute.PATCH(json("PATCH", "http://localhost/api/cases/x", { status: "investigating" }), params(id))).status).toBe(404);
    expect((await casesRoute.POST(json("POST", "http://localhost/api/cases", { scanJobId: foreignScan.id }))).status).toBe(404);

    mocks.auth.mockResolvedValue({ status: "authenticated", session: { userId: "admin-1", role: "admin" } });
    expect((await (await casesRoute.GET(json("GET", "http://localhost/api/cases"))).json()).data).toHaveLength(1);
    expect((await caseRoute.GET(json("GET", "http://localhost/api/cases/x"), params(id))).status).toBe(200);
  });
});
