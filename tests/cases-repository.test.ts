import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSimulationCasesRepository } from "@/features/cases/sim-repository";
import {
  CaseConflictError,
  CaseNotFoundError,
  CaseTransitionError,
  generateCaseCode,
  type CasesRepository,
} from "@/features/cases/types";
import { appendSimulationScanJob } from "@/features/soc-workspace/sim-store";

let dir: string;
let store: string;
let repo: CasesRepository;
let clock: number;

const input = (indicator: string | null = "bank-x-login.com") => ({
  title: "QR mengarah ke bank-x-login.com",
  indicator,
  severity: "high" as const,
  sourceModule: "web_security" as const,
  actorId: "u1",
});

function saveScan(riskScore = 80) {
  return appendSimulationScanJob(
    {
      queue_name: "guardians-qr",
      bullmq_job_id: `qr-${riskScore}`,
      module: "web_security",
      status: "completed",
      payload: { scanType: "qr_link", url: "https://a.bank-x-login.com/1" },
      result: { qrReport: { inputUrl: "https://a.bank-x-login.com/1", finalUrl: "https://a.bank-x-login.com/1", verdict: "malicious", riskScore } },
      completed_at: new Date(clock).toISOString(),
    },
    store,
  );
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "guardians-cases-"));
  store = path.join(dir, "sim-store.json");
  clock = Date.parse("2026-12-05T10:00:00.000Z");
  repo = createSimulationCasesRepository(store, () => new Date((clock += 1000)));
});

afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("generateCaseCode", () => {
  it("uses the KS-YYYYMMDD-XXXX format", () => {
    expect(generateCaseCode(new Date("2026-12-05T23:00:00Z"))).toMatch(/^KS-20261205-[A-Z2-9]{4}$/);
  });
});

describe("simulation cases repository", () => {
  it("keeps one active case per indicator and allows a new one after it is resolved", async () => {
    const first = await repo.create(input());
    expect(first).toMatchObject({ status: "open", indicator: "bank-x-login.com", severity: "high", resolvedAt: null });
    expect(await repo.findActiveByIndicator("bank-x-login.com")).toMatchObject({ id: first.id });
    await expect(repo.create(input())).rejects.toBeInstanceOf(CaseConflictError);

    await repo.updateStatus(first.id, "resolved", "Domain sudah diblokir.", "u1");
    expect(await repo.findActiveByIndicator("bank-x-login.com")).toBeNull();
    const second = await repo.create(input());
    expect(second.id).not.toBe(first.id);
  });

  it("allows cases without an indicator side by side", async () => {
    await repo.create(input(null));
    await expect(repo.create(input(null))).resolves.toBeTruthy();
  });

  it("counts active cases and the critical ones among them", async () => {
    expect(await repo.countActive()).toEqual({ active: 0, critical: 0 });
    const a = await repo.create({ ...input("a.com"), severity: "critical" });
    await repo.create(input("b.com"));
    const c = await repo.create({ ...input("c.com"), severity: "critical" });
    await repo.updateStatus(a.id, "investigating", null, "u1");
    await repo.updateStatus(c.id, "resolved", "Sudah ditangani.", "u1");
    expect(await repo.countActive()).toEqual({ active: 2, critical: 1 });
  });

  it("only ever raises the severity", async () => {
    const created = await repo.create(input());
    await repo.raiseSeverity(created.id, "medium");
    expect((await repo.get(created.id))?.case.severity).toBe("high");
    await repo.raiseSeverity(created.id, "critical");
    expect((await repo.get(created.id))?.case.severity).toBe("critical");
  });

  it("follows the status lifecycle", async () => {
    const created = await repo.create(input());
    await expect(repo.updateStatus(created.id, "open", null, "u1")).rejects.toBeInstanceOf(CaseTransitionError);
    const investigating = await repo.updateStatus(created.id, "investigating", null, "u1");
    expect(investigating.status).toBe("investigating");
    const closed = await repo.updateStatus(created.id, "false_positive", "Situs resmi mitra.", "u1");
    expect(closed).toMatchObject({ status: "false_positive", resolvedAt: expect.any(String) });
    await expect(repo.updateStatus(created.id, "investigating", null, "u1")).rejects.toBeInstanceOf(CaseTransitionError);
    await expect(repo.updateStatus("missing", "resolved", "x", "u1")).rejects.toBeInstanceOf(CaseNotFoundError);
  });

  it("builds a timeline of creation, attached scans and status notes in time order", async () => {
    const created = await repo.create(input());
    const scan = saveScan();
    await repo.attachScan(created.id, scan.id, null);
    await repo.updateStatus(created.id, "resolved", "Domain sudah diblokir.", "u1");

    const detail = await repo.get(created.id);
    expect(detail?.timeline.map((item) => item.kind)).toEqual(["created", "scan", "status"]);
    expect(detail?.timeline[1]).toMatchObject({ scanJobId: scan.id, summary: { indicator: "bank-x-login.com", verdict: "malicious" } });
    expect(detail?.timeline[2]).toMatchObject({ status: "resolved", note: "Domain sudah diblokir.", actorId: "u1" });
    expect(await repo.findScan(scan.id)).toMatchObject({ id: scan.id, caseId: created.id, summary: { severity: "high" } });
    expect(await repo.codesByIds([created.id, "missing"])).toEqual({ [created.id]: created.code });
    expect(await repo.get("missing")).toBeNull();
  });

  it("lists newest first with a status filter and limit", async () => {
    const a = await repo.create(input("a.com"));
    const b = await repo.create(input("b.com"));
    await repo.updateStatus(a.id, "investigating", null, "u1");
    expect((await repo.list({ limit: 10 })).map((c) => c.id)).toEqual([b.id, a.id]);
    expect((await repo.list({ status: "investigating", limit: 10 })).map((c) => c.id)).toEqual([a.id]);
    expect(await repo.list({ limit: 1 })).toHaveLength(1);
  });
});
