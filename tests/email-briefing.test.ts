import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), audit: vi.fn(), compose: vi.fn() }));

vi.mock("@/lib/auth/session", () => ({ getCurrentAnalystSession: mocks.auth }));
vi.mock("@/features/soc-workspace/repository", () => ({ getSocWorkspaceRepository: () => ({ appendAuditLog: mocks.audit }) }));
vi.mock("@/features/command-center/briefing-email", () => ({ composeBriefingEmail: mocks.compose }));

const { briefingTick, dueBriefingDate, resetBriefingRetryForTests } = await import("@/lib/email/briefing-scheduler");
const { setEmailTransportForTests } = await import("@/lib/email/client");
const { resetEmailConfigCache } = await import("@/lib/email/config");
const { POST } = await import("@/app/api/dashboard/command/briefing/email/route");

// 00:30 UTC is 07:30 WIB.
const AT_0730_WIB = new Date("2026-12-06T00:30:00Z");
const composed = { subject: "[GUARDIANS] Ringkasan", html: "<p>x</p>", text: "x", level: "aman", withAi: false, provider: null, modelName: null };

function configure(extra: Record<string, string> = {}) {
  vi.stubEnv("RESEND_API_KEY", "re_test_123");
  vi.stubEnv("EMAIL_FROM", "GUARDIANS SOC <soc@instansi.go.id>");
  vi.stubEnv("APP_URL", "https://soc.instansi.go.id");
  for (const [key, value] of Object.entries(extra)) vi.stubEnv(key, value);
  resetEmailConfigCache();
}

function memoryMarker(initial: string | null = null) {
  let value = initial;
  return { read: () => value, write: vi.fn((date: string) => { value = date; }) };
}

beforeEach(() => {
  mocks.compose.mockReset();
  mocks.compose.mockResolvedValue(composed);
  mocks.audit.mockResolvedValue({});
  resetBriefingRetryForTests();
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetEmailConfigCache();
  setEmailTransportForTests(null);
});

describe("dueBriefingDate", () => {
  it("uses the WIB calendar day and send time", () => {
    expect(dueBriefingDate(new Date("2026-12-05T23:59:00Z"), "07:00", null)).toBeNull(); // 06:59 WIB
    expect(dueBriefingDate(new Date("2026-12-06T00:00:00Z"), "07:00", null)).toBe("2026-12-06"); // 07:00 WIB
    // 18:00 UTC is already 01:00 WIB on the 7th: a new day, but before the send time.
    expect(dueBriefingDate(new Date("2026-12-06T18:00:00Z"), "07:00", "2026-12-06")).toBeNull();
    expect(dueBriefingDate(new Date("2026-12-07T00:05:00Z"), "07:00", "2026-12-06")).toBe("2026-12-07");
  });

  it("is not due twice on the same WIB day", () => {
    expect(dueBriefingDate(AT_0730_WIB, "07:00", "2026-12-06")).toBeNull();
    expect(dueBriefingDate(AT_0730_WIB, "07:00", "2026-12-05")).toBe("2026-12-06");
  });
});

describe("briefingTick", () => {
  const deps = (overrides: Record<string, unknown> = {}) => ({
    now: () => AT_0730_WIB,
    marker: memoryMarker(),
    recipients: vi.fn().mockResolvedValue(["a@instansi.go.id", "b@instansi.go.id"]),
    compose: mocks.compose,
    send: vi.fn().mockResolvedValue({ ids: ["em_1"] }),
    ...overrides,
  });

  it("stays off without a configured send time", async () => {
    configure();
    expect(await briefingTick(deps())).toBe("off");
  });

  it("sends once per day to every active analyst, using service-level stats", async () => {
    configure({ EMAIL_BRIEFING_TIME: "07:00" });
    const d = deps();
    expect(await briefingTick(d)).toBe("sent");
    expect(d.send).toHaveBeenCalledWith(expect.objectContaining({ to: ["a@instansi.go.id", "b@instansi.go.id"], subject: composed.subject }));
    expect(mocks.compose).toHaveBeenCalledWith(7, "service", "https://soc.instansi.go.id", AT_0730_WIB);
    expect(d.marker.write).toHaveBeenCalledWith("2026-12-06");
    expect(await briefingTick(d)).toBe("not_due");
    expect(d.send).toHaveBeenCalledTimes(1);
  });

  it("waits 15 minutes after a failure instead of retrying every minute", async () => {
    configure({ EMAIL_BRIEFING_TIME: "07:00" });
    let now = AT_0730_WIB;
    const d = deps({ now: () => now, send: vi.fn().mockRejectedValueOnce(new Error("quota")).mockResolvedValue({ ids: ["em_2"] }) });
    expect(await briefingTick(d)).toBe("failed");
    now = new Date(AT_0730_WIB.getTime() + 60_000);
    expect(await briefingTick(d)).toBe("waiting_retry");
    now = new Date(AT_0730_WIB.getTime() + 16 * 60_000);
    expect(await briefingTick(d)).toBe("sent");
  });

  it("marks the day done when nobody is active", async () => {
    configure({ EMAIL_BRIEFING_TIME: "07:00" });
    const d = deps({ recipients: vi.fn().mockResolvedValue([]) });
    expect(await briefingTick(d)).toBe("no_recipients");
    expect(d.marker.write).toHaveBeenCalledWith("2026-12-06");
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
