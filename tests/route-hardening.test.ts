import { beforeEach, describe, expect, it, vi } from "vitest";

const SECRET = 'relation "internal_secret_table" does not exist';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  denied: false,
  listAuditLogs: vi.fn(),
  executeScan: vi.fn(),
  threatCheck: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({ getCurrentAnalystSession: mocks.auth }));
vi.mock("@/lib/db/connection-mode", () => ({ isSupabaseConfigured: () => false, isSimulationModeAllowed: () => true }));
vi.mock("@/features/soc-workspace/repository", () => ({
  getSocWorkspaceRepository: () => ({ isSimulationMode: true, listAuditLogs: mocks.listAuditLogs, appendAuditLog: vi.fn() }),
}));
vi.mock("@/features/soc-workspace/scan-history", () => ({ recordCompletedScanJob: async () => ({ id: "h1" }) }));
vi.mock("@/lib/tools/execute-scan-job", () => ({ executeSecurityScanJob: mocks.executeScan }));
vi.mock("@/lib/tools/web-threat-intel", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tools/web-threat-intel")>()),
  runThreatIntelligenceCheck: mocks.threatCheck,
}));
vi.mock("@/lib/tools/web-rate-limiter", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/tools/web-rate-limiter")>();
  const gate = (limiter: { check: (...args: never[]) => unknown }) => ({
    check: (...args: never[]) =>
      mocks.denied ? { allowed: false, limit: 1, remaining: 0, retryAfterSeconds: 42 } : limiter.check(...args),
  });
  return {
    ...real,
    scanDispatchRateLimiter: gate(real.scanDispatchRateLimiter),
    malwareUploadRateLimiter: gate(real.malwareUploadRateLimiter),
    scriptGenerationRateLimiter: gate(real.scriptGenerationRateLimiter),
    osHardeningAuditRateLimiter: gate(real.osHardeningAuditRateLimiter),
    localHostScanRateLimiter: gate(real.localHostScanRateLimiter),
  };
});

const routes = {
  dispatch: await import("@/app/api/modules/dispatch/route"),
  malware: await import("@/app/api/modules/malware/route"),
  osHardening: await import("@/app/api/modules/os-hardening/route"),
  generateScript: await import("@/app/api/modules/os-hardening/generate-script/route"),
  localScan: await import("@/app/api/modules/os-hardening/local-scan/route"),
  auditLogs: await import("@/app/api/audit-logs/route"),
  threatCheck: await import("@/app/api/modules/web-security/threat-check/route"),
};

const post = (body: string) => new Request("http://localhost/api/x", { method: "POST", headers: { "content-type": "application/json" }, body });
const asAnalyst = () => mocks.auth.mockResolvedValue({ status: "authenticated", session: { userId: crypto.randomUUID(), role: "soc_analyst" } });
const asAdmin = () => mocks.auth.mockResolvedValue({ status: "authenticated", session: { userId: crypto.randomUUID(), role: "admin" } });

beforeEach(() => {
  mocks.denied = false;
  asAdmin();
  mocks.listAuditLogs.mockReset();
  mocks.executeScan.mockReset();
  mocks.threatCheck.mockReset();
});

describe("rate limits on expensive scan routes", () => {
  it.each([
    ["dispatch", () => routes.dispatch.POST(post("{}"))],
    ["malware", () => routes.malware.POST(post("{}"))],
    ["os hardening", () => routes.osHardening.POST(post("{}"))],
    ["script generation", () => routes.generateScript.POST(post("{}"))],
    ["local host scan", () => routes.localScan.POST(post("{}"))],
  ])("%s answers 429 with Retry-After once the budget is spent", async (_name, call) => {
    mocks.denied = true;
    const response = await call();
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("42");
    expect((await response.json()).error.code).toBe("RATE_LIMITED");
  });
});

describe("local host scan", () => {
  it("is limited to SOC admins", async () => {
    asAnalyst();
    const response = await routes.localScan.POST(post("{}"));
    expect(response.status).toBe(403);
  });
});

describe("malformed JSON", () => {
  it.each([
    ["dispatch", () => routes.dispatch.POST(post("{oops"))],
    ["os hardening", () => routes.osHardening.POST(post("{oops"))],
    ["script generation", () => routes.generateScript.POST(post("{oops"))],
  ])("%s answers 400 instead of 500", async (_name, call) => {
    const response = await call();
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("VALIDATION_ERROR");
  });
});

describe("internal errors never reach the browser", () => {
  it("audit log listing hides database messages", async () => {
    mocks.listAuditLogs.mockRejectedValue(new Error(SECRET));
    const response = await routes.auditLogs.GET(new Request("http://localhost/api/audit-logs"));
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("internal_secret_table");
  });

  it("dispatch hides scanner failures", async () => {
    mocks.executeScan.mockRejectedValue(new Error(SECRET));
    const response = await routes.dispatch.POST(post(JSON.stringify({ module: "osint_phishing", target: "contoh.go.id" })));
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("internal_secret_table");
  });

  it("threat check hides provider failures but still explains SSRF blocks", async () => {
    mocks.threatCheck.mockRejectedValue(new Error(SECRET));
    const hidden = await routes.threatCheck.POST(post(JSON.stringify({ indicator: "203.0.113.7" })));
    expect(hidden.status).toBe(500);
    expect(JSON.stringify(await hidden.json())).not.toContain("internal_secret_table");

    mocks.threatCheck.mockRejectedValue(new Error("SSRF Guard: alamat privat diblokir."));
    const ssrf = await routes.threatCheck.POST(post(JSON.stringify({ indicator: "203.0.113.7" })));
    expect(ssrf.status).toBe(400);
    expect((await ssrf.json()).error).toMatchObject({ code: "SSRF_BLOCKED", message: "SSRF Guard: alamat privat diblokir." });
  });
});
