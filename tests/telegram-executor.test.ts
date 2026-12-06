import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  phishing: vi.fn(), hardening: vi.fn(), lunar: vi.fn(), qrCheck: vi.fn(), domains: vi.fn(), audit: vi.fn(),
}));
vi.mock("@/features/soc-workspace/repository", () => {
  const repo = {
    appendAuditLog: mocks.audit,
    listAuditLogs: async () => [{ id: "l1", action: "telegram_linked", actorType: "user", resourceType: "telegram", createdAt: "2026-12-03T10:15:00Z" }],
    getOverviewMetrics: async () => ({ scansLast7Days: 4, totalAuditLogs: 12, isSimulationMode: false }),
  };
  return { getSocWorkspaceRepository: () => repo, getServiceSocWorkspaceRepository: () => repo };
});
vi.mock("@/lib/tools/osint-phishing", () => ({ analyzeOsintPhishing: mocks.phishing }));
vi.mock("@/lib/tools/os-hardening", () => ({ runOsHardeningAudit: mocks.hardening }));
vi.mock("@/lib/tools/lunar-infostealer", () => ({ fetchInfostealerExposure: mocks.lunar }));
vi.mock("@/lib/tools/qr-link-check", () => ({ checkQrLink: mocks.qrCheck }));
vi.mock("@/features/qr-phishing/official-domain-store", () => ({ listOfficialDomainsForService: mocks.domains }));

const { executeTelegramFeature, executeTelegramQr } = await import("@/lib/telegram/executor");
const { resetPolicyState } = await import("@/lib/mcp/policy");
const { resetBreachSearchLimits } = await import("@/lib/tools/data-breach-search");
const analyst = { userId: "user-1", role: "soc_analyst" as const };

const phishingResult = {
  target: "", normalizedDomain: "bank-aman.xyz", etldPlusOne: "bank-aman.xyz", subdomain: null, isPublicSuffixValid: true, blockedBySsrfGuard: false,
  dns: { a: [], aaaa: [], mx: [], txt: [] }, rdap: null, typosquatting: { isSuspected: false, matchedBrand: null, editDistance: null, signals: [] },
  emailAssessment: { fromAddress: "cs@bank-aman.xyz", replyToMismatch: true, replyToAddress: "klaim@gmail.com", authFailures: ["DMARC fail"], contentSignals: ["Meminta kode OTP"],
    extractedUrlCount: 1, attachmentHashCount: 0, riskBoost: 20 },
  riskScore: 77, verdict: "malicious", warnings: [],
};
const hardeningReport = {
  osFamily: "windows", assetProfile: "server", hostname: "PC-KEU-01", osVersion: "Windows 11", complianceScore: 40, riskLevel: "high", passedCount: 1, failedCount: 1, warnCount: 0,
  controls: [{ controlId: "W-1.1", title: "Panjang kata sandi minimum", category: "windows_policy", status: "fail", severity: "high", evidence: "", remediation: "Set ke 14", businessImpact: "", complianceRefs: [] }],
  cveFindings: [],
};

beforeEach(() => {
  resetPolicyState();
  resetBreachSearchLimits();
  mocks.audit.mockResolvedValue({});
  mocks.phishing.mockResolvedValue(phishingResult);
  mocks.hardening.mockResolvedValue(hardeningReport);
  mocks.lunar.mockResolvedValue({ id: "lunar_infostealer", status: "berhasil", message: "", records: 4 });
  mocks.domains.mockResolvedValue([{ domain: "bank.co.id", addedBy: "x" }]);
  mocks.qrCheck.mockResolvedValue({ status: "ok", jobId: "qr-1", persistedToHistory: true, report: {
    inputUrl: "https://s.id/promo", finalUrl: "https://hadiah.top/klaim", verdict: "suspicious", riskScore: 70, findings: [], redirects: [],
    domainAgeDays: 2, registrar: null, sources: [], scannedAt: "2026-12-06T00:00:00Z" } });
  vi.stubEnv("OSINTCAT_API_KEY", "");
});

describe("Telegram SOC menu runs the GUARDIAN tools", () => {
  it("summarises the SOC workspace", async () => {
    expect(await executeTelegramFeature("overview", "", analyst)).toContain("Scan 7 hari terakhir: 4");
  });

  it("shows the audit log to admins only", async () => {
    expect(await executeTelegramFeature("audit", "", analyst)).toBe("Fitur ini hanya untuk Admin SOC.");
    expect(await executeTelegramFeature("audit", "", { ...analyst, role: "admin" })).toContain("telegram linked");
  });
});

describe("Telegram landing-page modules", () => {
  it("analyses a pasted email through the phishing tool and reports the header findings", async () => {
    const email = "From: cs@bank-aman.xyz\nReply-To: klaim@gmail.com\nSubject: Verifikasi\n\nKirim kode OTP Anda";
    const text = await executeTelegramFeature("phishing", email, analyst);
    expect(mocks.phishing).toHaveBeenCalledWith(expect.objectContaining({ target: "", rawEmail: email }));
    expect(text).toContain("Reply-To berbeda: klaim@gmail[.]com");
    expect(text).toContain("Risiko: 77/100 · Berbahaya");
  });

  it("sends a single URL to the phishing tool as a target", async () => {
    await executeTelegramFeature("phishing", "https://bank-aman.xyz/login", analyst);
    expect(mocks.phishing).toHaveBeenCalledWith(expect.objectContaining({ target: "https://bank-aman.xyz/login" }));
    expect(mocks.phishing.mock.calls[0]![0]).not.toHaveProperty("rawEmail");
  });

  it("detects a Windows snapshot and passes host and version to the hardening audit", async () => {
    const text = await executeTelegramFeature("hardening", "Hostname: PC-KEU-01\nOSVersion: Windows 11\n[System Access]\nMinimumPasswordLength = 0", analyst);
    expect(mocks.hardening).toHaveBeenCalledWith(expect.objectContaining({ osFamily: "windows", hostname: "PC-KEU-01", osVersion: "Windows 11" }));
    expect(text).toContain("Perbaikan: Set ke 14");
  });

  it("reads a QRIS payload locally without inspecting any link", async () => {
    const qris = "00020101021126570011ID.DANA.WWW011893600915302259148102090225914810303UMI51440014ID.CO.QRIS.WWW0215ID10200176114730303UMI5204594553033605802ID5911TOKO MAJU 16007BANDUNG6105402116304ABCD";
    const text = await executeTelegramFeature("qr", qris, analyst);
    expect(text).toContain("Merchant: TOKO MAJU 1 · BANDUNG");
    expect(text).toContain("Checksum TIDAK VALID");
    expect(mocks.qrCheck).not.toHaveBeenCalled();
  });

  it("inspects QR links with the official domain list, as the linked user, from Telegram", async () => {
    const text = await executeTelegramQr(["https://s.id/promo", "WIFI:T:WPA;S:Kantor;P:x;;"], analyst);
    expect(mocks.qrCheck).toHaveBeenCalledWith({ url: "https://s.id/promo", userId: "user-1", role: "soc_analyst", officialDomains: ["bank.co.id"], channel: "telegram" });
    expect(text).toContain("2 kode QR terbaca");
    expect(text).toContain("Tujuan akhir: hxxps://hadiah[.]top/klaim");
    expect(text).toContain("Wi-Fi: Kantor");
  });

  it("reports the shared QR limit instead of failing", async () => {
    mocks.qrCheck.mockResolvedValue({ status: "limited", rate: { allowed: false, remaining: 0, limit: 10, retryAfterSeconds: 42 } });
    expect(await executeTelegramQr(["https://s.id/promo"], analyst)).toContain("42 detik");
  });

  it("shows the demo breach report with masked accounts", async () => {
    const text = await executeTelegramFeature("breach", "demo", analyst);
    expect(text).toContain("Data Breach · instansi.example (data contoh)");
    expect(text).toMatch(/[a-z0-9]{1,2}•••@instansi\.example/);
    expect(text).not.toMatch(/[a-z0-9]{3,}@instansi\.example/);
  });

  it("searches a domain with Lunar when OsintCat has no key, audits it from Telegram, and shares the three-per-ten-minutes limit", async () => {
    const text = await executeTelegramFeature("breach", "instansi.go.id", analyst);
    expect(mocks.lunar).toHaveBeenCalledWith("instansi.go.id");
    expect(text).toContain("Log infostealer (Lunar) — agregat: berhasil (4)");
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "data_breach_search_executed", metadata: expect.objectContaining({ channel: "telegram", mode: "lunar" }) }));
    await executeTelegramFeature("breach", "instansi.go.id", analyst);
    await executeTelegramFeature("breach", "instansi.go.id", analyst);
    expect(await executeTelegramFeature("breach", "instansi.go.id", analyst)).toContain("Maksimal tiga pencarian per 10 menit");
    expect(mocks.lunar).toHaveBeenCalledTimes(3);
  });

  it("rejects a public suffix as a breach domain", async () => {
    expect(await executeTelegramFeature("breach", "go.id", analyst)).toContain("domain instansi yang valid");
    expect(mocks.lunar).not.toHaveBeenCalled();
  });

  it("explains that SS7 is still in development", async () => {
    expect(await executeTelegramFeature("ss7", "", analyst)).toContain("dalam pengembangan");
  });

  it("explains how to compute a hash when the malware input is not a SHA-256", async () => {
    expect(await executeTelegramFeature("malware", "invoice.exe", analyst)).toContain("certutil -hashfile");
  });
});
