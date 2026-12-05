import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fileFinding } from "@/features/cases/file-finding";
import { createSimulationCasesRepository } from "@/features/cases/sim-repository";
import { CaseConflictError, type CaseRecord, type CasesRepository } from "@/features/cases/types";
import { summarizeScanJob, type ScanSummary } from "@/features/scan-history/summarize";
import { appendSimulationScanJob } from "@/features/soc-workspace/sim-store";

let dir: string;
let store: string;
let repo: CasesRepository;

function saveQrScan(url: string, verdict: string, riskScore: number) {
  const job = { module: "web_security", payload: { scanType: "qr_link", url }, result: { qrReport: { inputUrl: url, finalUrl: url, verdict, riskScore } } };
  const saved = appendSimulationScanJob(
    { queue_name: "guardians-qr", bullmq_job_id: url, module: job.module, status: "completed", payload: job.payload, result: job.result, completed_at: new Date().toISOString() },
    store,
  );
  return { scanJobId: saved.id, summary: summarizeScanJob(job) };
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "guardians-filing-"));
  store = path.join(dir, "sim-store.json");
  repo = createSimulationCasesRepository(store);
});

afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("fileFinding", () => {
  it("groups two dangerous scans of the same registrable domain into one case (AC5)", async () => {
    const first = saveQrScan("https://a.bank-x-login.com/1", "malicious", 75);
    const second = saveQrScan("http://bank-x-login.com/2", "malicious", 95);

    const a = await fileFinding({ ...first, actorId: null, manual: false }, repo);
    const b = await fileFinding({ ...second, actorId: null, manual: false }, repo);

    expect(a).toMatchObject({ created: true });
    expect(b).toEqual({ caseId: a?.caseId, created: false });
    const detail = await repo.get(a!.caseId);
    expect(detail?.case).toMatchObject({ indicator: "bank-x-login.com", severity: "critical", status: "open" });
    expect(detail?.timeline.filter((item) => item.kind === "scan").map((item) => item.scanJobId)).toEqual([first.scanJobId, second.scanJobId]);
    expect(detail?.timeline.some((item) => item.kind === "created")).toBe(true);
  });

  it("opens a new case once the previous one for the indicator is resolved (AC6)", async () => {
    const old = await fileFinding({ ...saveQrScan("https://bank-x-login.com/", "malicious", 80), actorId: null, manual: false }, repo);
    await repo.updateStatus(old!.caseId, "resolved", "Sudah diblokir.", "u1");

    const fresh = await fileFinding({ ...saveQrScan("https://bank-x-login.com/b", "malicious", 80), actorId: null, manual: false }, repo);
    expect(fresh).toMatchObject({ created: true });
    expect(fresh?.caseId).not.toBe(old?.caseId);
  });

  it("skips low findings and findings without an indicator unless filed by hand", async () => {
    const low = saveQrScan("https://contoh.go.id/", "benign", 5);
    expect(await fileFinding({ ...low, actorId: null, manual: false }, repo)).toBeNull();

    const manual = await fileFinding({ ...low, actorId: "u1", manual: true }, repo);
    expect(manual).toMatchObject({ created: true });
    expect((await repo.get(manual!.caseId))?.case).toMatchObject({ severity: "low", indicator: "contoh.go.id" });

    const noIndicator: ScanSummary = { module: "other", target: "-", indicator: null, verdict: "malicious", severity: "high", title: "Scan -" };
    expect(await fileFinding({ scanJobId: "x", summary: noIndicator, actorId: null, manual: false }, repo)).toBeNull();
  });

  it("attaches to the case that won a concurrent insert", async () => {
    const winner = { id: "case-1", severity: "high" } as CaseRecord;
    const racing: CasesRepository = {
      ...repo,
      findActiveByIndicator: vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(winner),
      create: vi.fn().mockRejectedValue(new CaseConflictError("bank-x-login.com")),
      attachScan: vi.fn().mockResolvedValue(undefined),
      raiseSeverity: vi.fn().mockResolvedValue(undefined),
    };
    const result = await fileFinding({ ...saveQrScan("https://bank-x-login.com/", "malicious", 95), actorId: null, manual: false }, racing);
    expect(result).toEqual({ caseId: "case-1", created: false });
    expect(racing.attachScan).toHaveBeenCalledWith("case-1", expect.any(String), null);
    expect(racing.raiseSeverity).toHaveBeenCalledWith("case-1", "critical");
  });
});
