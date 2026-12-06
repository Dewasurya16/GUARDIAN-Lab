import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CaseNotice } from "@/features/cases/notify";

const mocks = vi.hoisted(() => ({ recipients: vi.fn() }));
vi.mock("@/lib/email/recipients", () => ({ caseRecipientEmails: mocks.recipients }));

const { fileFinding } = await import("@/features/cases/file-finding");
const { buildCaseEmail, notifyCaseEvent } = await import("@/features/cases/notify");
const { createSimulationCasesRepository } = await import("@/features/cases/sim-repository");
const { setEmailTransportForTests } = await import("@/lib/email/client");
const { resetEmailConfigCache } = await import("@/lib/email/config");
const { summarizeScanJob } = await import("@/features/scan-history/summarize");
const { appendSimulationScanJob } = await import("@/features/soc-workspace/sim-store");

let dir: string;
let store: string;

function saveQrScan(url: string, verdict: string, riskScore: number) {
  const job = { module: "web_security", payload: { scanType: "qr_link", url }, result: { qrReport: { inputUrl: url, finalUrl: url, verdict, riskScore } } };
  const saved = appendSimulationScanJob(
    { queue_name: "guardians-qr", bullmq_job_id: url, module: job.module, status: "completed", payload: job.payload, result: job.result, completed_at: new Date().toISOString() },
    store,
  );
  return { scanJobId: saved.id, summary: summarizeScanJob(job), actorId: null, manual: false };
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "guardians-notify-"));
  store = path.join(dir, "sim-store.json");
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  vi.unstubAllEnvs();
  resetEmailConfigCache();
  setEmailTransportForTests(null);
});

describe("fileFinding notifications", () => {
  it("announces a new case and its later escalation to critical, but not repeat findings", async () => {
    const repo = createSimulationCasesRepository(store);
    const notify = vi.fn().mockResolvedValue(undefined);

    const first = await fileFinding(saveQrScan("https://bank-x-login.com/a", "malicious", 75), repo, notify);
    await fileFinding(saveQrScan("https://bank-x-login.com/b", "malicious", 80), repo, notify);
    await fileFinding(saveQrScan("https://bank-x-login.com/c", "malicious", 95), repo, notify);
    await fileFinding(saveQrScan("https://bank-x-login.com/d", "malicious", 99), repo, notify);

    expect(notify.mock.calls.map(([notice]) => [notice.kind, notice.severity])).toEqual([
      ["created", "high"],
      ["escalated", "critical"],
    ]);
    expect(notify.mock.calls[0]![0]).toMatchObject({ caseId: first!.caseId, sourceModule: "web_security" });
    expect(notify.mock.calls[0]![0].code).toMatch(/\S/);
  });

  it("still files the case when the notifier fails", async () => {
    const repo = createSimulationCasesRepository(store);
    const notify = vi.fn().mockRejectedValue(new Error("mail down"));
    const filed = await fileFinding(saveQrScan("https://bank-y-login.com/", "malicious", 95), repo, notify);
    expect(filed).toMatchObject({ created: true });
  });
});

describe("case email content", () => {
  const notice: CaseNotice = { kind: "created", caseId: "c-1", code: "CASE-0007", severity: "critical", sourceModule: "web_security", ownerId: "00000000-0000-4000-8000-000000000001" };

  it("names the case, level and link but never the title or indicator", () => {
    const email = buildCaseEmail(notice, "https://soc.instansi.go.id");
    expect(email.subject).toBe("[GUARDIANS] Kasus KRITIS baru: CASE-0007");
    expect(email.text).toContain("https://soc.instansi.go.id/dashboard/kasus/c-1");
    expect(email.html + email.text).not.toMatch(/bank-x-login|indicator/i);
    expect(email.html + email.text).not.toContain("—");
  });

  it("sends to every active analyst only when configured, and never throws", async () => {
    const send = vi.fn().mockResolvedValue({ id: "em_1" });
    setEmailTransportForTests({ send });
    mocks.recipients.mockResolvedValue(["a@instansi.go.id", "b@instansi.go.id"]);

    await notifyCaseEvent(notice);
    expect(send).not.toHaveBeenCalled();

    vi.stubEnv("RESEND_API_KEY", "re_test_123");
    vi.stubEnv("EMAIL_FROM", "GUARDIANS SOC <soc@instansi.go.id>");
    resetEmailConfigCache();
    await notifyCaseEvent({ ...notice, severity: "medium" });
    expect(send).not.toHaveBeenCalled();

    await notifyCaseEvent(notice);
    expect(mocks.recipients).toHaveBeenCalledWith("00000000-0000-4000-8000-000000000001");
    expect(send.mock.calls[0]![1].to).toEqual(["a@instansi.go.id", "b@instansi.go.id"]);

    send.mockRejectedValueOnce(new Error("quota"));
    await expect(notifyCaseEvent(notice)).resolves.toBeUndefined();
    mocks.recipients.mockRejectedValueOnce(new Error("db down"));
    await expect(notifyCaseEvent(notice)).resolves.toBeUndefined();
  });
});
