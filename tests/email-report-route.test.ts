import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), audit: vi.fn(), send: vi.fn() }));

vi.mock("@/lib/auth/session", () => ({ getCurrentAnalystSession: mocks.auth }));
vi.mock("@/features/soc-workspace/repository", () => ({ getSocWorkspaceRepository: () => ({ appendAuditLog: mocks.audit }) }));

const { setEmailTransportForTests } = await import("@/lib/email/client");
const { resetEmailConfigCache } = await import("@/lib/email/config");
const { decodeReportHtml, decodeReportPdf, MAX_REPORT_BYTES } = await import("@/lib/email/report-request");
const { POST } = await import("@/app/api/email/report/route");

const PDF_BASE64 = Buffer.from("%PDF-1.7\n%test report\n").toString("base64");
const validBody = { kind: "phishing", format: "pdf", fileName: "Laporan_Phishing_bank-x.pdf", contentBase64: PDF_BASE64 };
const b64 = (text: string) => Buffer.from(text).toString("base64");
const HTML_BASE64 = b64("<!DOCTYPE html>\n<html><body><h1>Laporan</h1><p>Contoh URL berbahaya: javascript:alert(1)</p></body></html>");

let ip = 0;
// Each test acts as a different analyst so the module-level rate limiter does not leak between tests.
function analyst(overrides: Record<string, unknown> = {}) {
  ip += 1;
  return { status: "authenticated", session: { userId: `u${ip}`, email: "andi@instansi.go.id", fullName: "Andi", role: "soc_analyst", isActive: true, isSimulation: false, ...overrides } };
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(new Request("http://localhost/api/email/report", { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) }));

beforeEach(() => {
  vi.stubEnv("RESEND_API_KEY", "re_test_123");
  vi.stubEnv("EMAIL_FROM", "GUARDIANS SOC <soc@instansi.go.id>");
  resetEmailConfigCache();
  mocks.auth.mockResolvedValue(analyst());
  mocks.audit.mockResolvedValue({});
  mocks.send.mockResolvedValue({ id: "em_1" });
  setEmailTransportForTests({ send: mocks.send });
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetEmailConfigCache();
  setEmailTransportForTests(null);
});

describe("decodeReportPdf", () => {
  it("accepts real PDF bytes and rejects anything else", () => {
    expect(decodeReportPdf(PDF_BASE64)?.subarray(0, 5).toString()).toBe("%PDF-");
    expect(decodeReportPdf(Buffer.from("<html>").toString("base64"))).toBeNull();
    expect(decodeReportPdf(Buffer.alloc(MAX_REPORT_BYTES + 1, 0x25).toString("base64"))).toBeNull();
  });
});

describe("decodeReportHtml", () => {
  it("accepts a static document, even when its text mentions javascript: URLs", () => {
    expect(decodeReportHtml(HTML_BASE64)).not.toBeNull();
  });

  it("rejects scripts, inline handlers, javascript: links and non-documents", () => {
    expect(decodeReportHtml(b64("<!DOCTYPE html><script>alert(1)</script>"))).toBeNull();
    expect(decodeReportHtml(b64('<!DOCTYPE html><img src="x" onerror="alert(1)">'))).toBeNull();
    expect(decodeReportHtml(b64('<!DOCTYPE html><a href="javascript:alert(1)">x</a>'))).toBeNull();
    expect(decodeReportHtml(b64("<p>no doctype</p>"))).toBeNull();
  });
});

describe("POST /api/email/report", () => {
  it("sends the PDF only to the signed-in analyst and answers with a masked address", async () => {
    const response = await post({ ...validBody, to: "attacker@evil.test" });
    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual({ sent: true, to: "a***@instansi.go.id" });

    const [, email] = mocks.send.mock.calls[0]!;
    expect(email.to).toEqual(["andi@instansi.go.id"]);
    expect(email.attachments[0].filename).toBe("Laporan_Phishing_bank-x.pdf");
    expect(email.subject).toContain("Analisis Phishing");
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "report_sent_email", dataClassification: "public_ioc" }));
  });

  it("refuses unknown kinds, bad file names, mismatched extensions and fake content", async () => {
    // Rejected calls still count against the per-analyst limit, so each attempt is a new analyst.
    mocks.auth.mockImplementation(async () => analyst());
    expect((await post({ ...validBody, kind: "network_dump" })).status).toBe(422);
    expect((await post({ ...validBody, fileName: "../../etc/passwd" })).status).toBe(422);
    expect((await post({ ...validBody, fileName: "Laporan.html" })).status).toBe(422);
    expect((await post({ ...validBody, contentBase64: b64("MZ executable") })).status).toBe(422);
    expect((await post({ ...validBody, format: "html", fileName: "Laporan.html", contentBase64: b64("<!DOCTYPE html><script>x</script>") })).status).toBe(422);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("asks for confirmation before a sensitive report leaves, and the server enforces it", async () => {
    const malware = { ...validBody, kind: "malware", fileName: "Laporan_Malware.pdf" };
    const refused = await post(malware);
    expect(refused.status).toBe(428);
    expect((await refused.json()).error.code).toBe("SENSITIVE_CONFIRMATION_REQUIRED");
    expect(mocks.send).not.toHaveBeenCalled();

    mocks.auth.mockResolvedValue(analyst());
    expect((await post({ ...malware, confirmedSensitive: true })).status).toBe(200);
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ dataClassification: "internal_sensitive" }));
    expect(mocks.send.mock.calls[0]![1].html).toContain("Data internal");
  });

  it("sends print-based reports as a static HTML attachment", async () => {
    const response = await post({ kind: "web_security", format: "html", fileName: "Laporan_Keamanan_Web_contoh.go.id.html", contentBase64: HTML_BASE64 });
    expect(response.status).toBe(200);
    const [, email] = mocks.send.mock.calls[0]!;
    expect(email.attachments[0].filename).toBe("Laporan_Keamanan_Web_contoh.go.id.html");
    expect(email.text).toContain("Buka di browser");
  });

  it("requires a session, a same-origin caller and a real mailbox", async () => {
    mocks.auth.mockResolvedValueOnce({ status: "unauthenticated" });
    expect((await post(validBody)).status).toBe(401);
    expect((await post(validBody, { Origin: "https://evil.test" })).status).toBe(403);
    mocks.auth.mockResolvedValueOnce(analyst({ isSimulation: true }));
    expect((await post(validBody)).status).toBe(409);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("reports 503 when email is not configured", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    resetEmailConfigCache();
    const response = await post(validBody);
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("EMAIL_NOT_CONFIGURED");
  });

  it("hides Resend's error text and still answers when the audit log is down", async () => {
    mocks.send.mockRejectedValueOnce(new Error("domain instansi.go.id is not verified"));
    const failed = await post(validBody);
    expect(failed.status).toBe(502);
    expect(JSON.stringify(await failed.json())).not.toContain("not verified");

    mocks.auth.mockResolvedValue(analyst());
    mocks.audit.mockRejectedValueOnce(new Error("audit down"));
    expect((await post(validBody)).status).toBe(200);
  });

  it("limits each analyst to three reports per minute", async () => {
    const statuses = [];
    for (let attempt = 0; attempt < 4; attempt += 1) statuses.push((await post(validBody)).status);
    expect(statuses).toEqual([200, 200, 200, 429]);
  });
});
