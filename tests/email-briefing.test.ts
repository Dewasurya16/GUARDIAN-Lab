import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), audit: vi.fn(), compose: vi.fn() }));

vi.mock("@/lib/auth/session", () => ({ getCurrentAnalystSession: mocks.auth }));
vi.mock("@/features/soc-workspace/repository", () => ({ getSocWorkspaceRepository: () => ({ appendAuditLog: mocks.audit }) }));
vi.mock("@/features/command-center/briefing-email", () => ({ composeBriefingEmail: mocks.compose }));

const { setEmailTransportForTests } = await import("@/lib/email/client");
const { resetEmailConfigCache } = await import("@/lib/email/config");
const { POST } = await import("@/app/api/dashboard/command/briefing/email/route");

const composed = { subject: "[GUARDIANS] Ringkasan", html: "<p>x</p>", text: "x", level: "aman", withAi: false, provider: null, modelName: null };
const PDF_BASE64 = Buffer.from("%PDF-1.4\n%summary\n").toString("base64");

function configure() {
  vi.stubEnv("RESEND_API_KEY", "re_test_123");
  vi.stubEnv("EMAIL_FROM", "GUARDIANS SOC <soc@instansi.go.id>");
  vi.stubEnv("APP_URL", "https://soc.instansi.go.id");
  resetEmailConfigCache();
}

beforeEach(() => {
  mocks.compose.mockReset();
  mocks.compose.mockResolvedValue(composed);
  mocks.audit.mockResolvedValue({});
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetEmailConfigCache();
  setEmailTransportForTests(null);
});

describe("no automatic summary email", () => {
  it("has no daily scheduler: summaries go out only when an analyst presses the button", () => {
    expect(fs.existsSync(path.join(process.cwd(), "src/lib/email/briefing-scheduler.ts"))).toBe(false);
    const instrumentation = path.join(process.cwd(), "src/instrumentation.ts");
    if (fs.existsSync(instrumentation)) expect(fs.readFileSync(instrumentation, "utf8")).not.toMatch(/briefing/i);
  });
});

describe("POST /api/dashboard/command/briefing/email", () => {
  let user = 0;
  const post = (body: unknown) =>
    POST(new Request("http://localhost/api/dashboard/command/briefing/email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));

  beforeEach(() => {
    user += 1;
    mocks.auth.mockResolvedValue({ status: "authenticated", session: { userId: `b${user}`, email: "andi@instansi.go.id", fullName: "Andi", role: "soc_analyst", isActive: true, isSimulation: false } });
  });

  it("sends the summary to the signed-in analyst with team-wide stats and audits it", async () => {
    configure();
    const send = vi.fn().mockResolvedValue({ id: "em_1" });
    setEmailTransportForTests({ send });
    const response = await post({ days: 14 });
    expect(response.status).toBe(200);
    expect((await response.json()).data).toMatchObject({ sent: true, to: "a***@instansi.go.id" });
    expect(mocks.compose).toHaveBeenCalledWith(14, "service", "https://soc.instansi.go.id");
    expect(send.mock.calls[0]![1].to).toEqual(["andi@instansi.go.id"]);
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "summary_sent_email", resourceId: "rks_14d" }));
  });

  it("attaches the same official PDF the Unduh PDF button produces", async () => {
    configure();
    const send = vi.fn().mockResolvedValue({ id: "em_2" });
    setEmailTransportForTests({ send });
    const response = await post({ days: 7, pdf: { fileName: "Ringkasan_Keamanan_7_hari.pdf", contentBase64: PDF_BASE64 } });
    expect(response.status).toBe(200);
    const attachments = send.mock.calls[0]![1].attachments as { filename: string; content: Buffer; contentId?: string }[];
    const report = attachments.find((file) => !file.contentId);
    expect(report?.filename).toBe("Ringkasan_Keamanan_7_hari.pdf");
    expect(report?.content.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });

  it("refuses an attachment that is not a PDF", async () => {
    configure();
    const send = vi.fn().mockResolvedValue({ id: "em_3" });
    setEmailTransportForTests({ send });
    const notPdf = Buffer.from("<!doctype html><p>x</p>").toString("base64");
    expect((await post({ days: 7, pdf: { fileName: "ringkasan.pdf", contentBase64: notPdf } })).status).toBe(422);
    expect((await post({ days: 7, pdf: { fileName: "../ringkasan.pdf", contentBase64: PDF_BASE64 } })).status).toBe(422);
    expect(send).not.toHaveBeenCalled();
  });

  it("rejects other ranges and reports missing configuration", async () => {
    configure();
    expect((await post({ days: 5 })).status).toBe(422);
    vi.stubEnv("RESEND_API_KEY", "");
    resetEmailConfigCache();
    expect((await post({ days: 7 })).status).toBe(503);
  });

  it("answers 503 with a fixed message when the stats cannot be read", async () => {
    configure();
    mocks.compose.mockRejectedValueOnce(new Error("scan_jobs: permission denied for table"));
    const response = await post({ days: 7 });
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain("permission");
  });
});
