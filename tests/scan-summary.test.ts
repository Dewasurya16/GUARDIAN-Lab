import { describe, expect, it } from "vitest";
import { normalizeIndicator, summarizeScanJob } from "@/features/scan-history/summarize";

const SHA = "AB".repeat(32);

describe("normalizeIndicator", () => {
  it("keeps only the registrable domain of a URL or domain, in lower case", () => {
    expect(normalizeIndicator("url", "https://a.Bank-X-Login.com/1?x=2")).toBe("bank-x-login.com");
    expect(normalizeIndicator("url", "http://bank-x-login.com/2")).toBe("bank-x-login.com");
    expect(normalizeIndicator("domain", "login.portal.go.id")).toBe("portal.go.id");
    expect(normalizeIndicator("domain", "bank-x-login.com")).toBe("bank-x-login.com");
  });

  it("keeps IP addresses and lower-cases hashes", () => {
    expect(normalizeIndicator("url", "http://203.0.113.7/login")).toBe("203.0.113.7");
    expect(normalizeIndicator("sha256", SHA)).toBe(SHA.toLowerCase());
    expect(normalizeIndicator("sha256", "not-a-hash")).toBeNull();
  });

  it("prefixes hosts and rejects empty values", () => {
    expect(normalizeIndicator("host", " SRV-Keuangan-01 ")).toBe("host:srv-keuangan-01");
    expect(normalizeIndicator("host", "  ")).toBeNull();
    expect(normalizeIndicator("domain", "")).toBeNull();
  });
});

describe("summarizeScanJob", () => {
  it("reads a QR scan and points at the final landing domain", () => {
    const summary = summarizeScanJob({
      module: "web_security",
      payload: { scanType: "qr_link", url: "https://bit.ly/abc" },
      result: { module: "web_security", qrReport: { inputUrl: "https://bit.ly/abc", finalUrl: "https://login.bank-x-login.com/", verdict: "malicious", riskScore: 88 } },
    });
    expect(summary).toEqual({
      module: "qr_phishing", target: "https://bit.ly/abc", indicator: "bank-x-login.com",
      verdict: "malicious", severity: "high", title: "QR mengarah ke bank-x-login.com",
    });
  });

  it("reads a malware report and uses the hash as indicator", () => {
    const summary = summarizeScanJob({
      module: "malware_scan",
      payload: {},
      result: { module: "malware_scan", report: { sha256: SHA, fileName: "invoice.pdf.exe", verdict: "malicious", riskScore: 95 } },
    });
    expect(summary).toMatchObject({ module: "malware_scan", target: "invoice.pdf.exe", indicator: SHA.toLowerCase(), verdict: "malicious", severity: "critical" });
  });

  it("reads an OS hardening report and keeps the module's own risk level", () => {
    const summary = summarizeScanJob({
      module: "os_hardening",
      payload: {},
      result: { module: "os_hardening", report: { hostname: "SRV-01", riskLevel: "critical", complianceScore: 31 } },
    });
    expect(summary).toMatchObject({ module: "os_hardening", target: "SRV-01", indicator: "host:srv-01", verdict: "unknown", severity: "critical", title: "Audit host SRV-01" });
  });

  it("reads phishing results saved by the phishing page and by the scan queue", () => {
    const fromPage = summarizeScanJob({
      module: "osint_phishing",
      payload: {},
      result: { module: "osint_phishing", phishing: { target: "https://bank-x-login.com/a", domain: "bank-x-login.com", verdict: "suspicious", riskScore: 55, mode: "email" } },
    });
    expect(fromPage).toMatchObject({ indicator: "bank-x-login.com", verdict: "suspicious", severity: "medium", title: "Email phishing terkait bank-x-login.com" });

    const fromQueue = summarizeScanJob({
      module: "osint_phishing",
      payload: { target: "bank-x-login.com" },
      result: { module: "osint_phishing", osint: { target: "bank-x-login.com", etldPlusOne: "bank-x-login.com", verdict: "benign", riskScore: 10 } },
    });
    expect(fromQueue).toMatchObject({ indicator: "bank-x-login.com", verdict: "benign", severity: "low", title: "Pemeriksaan bank-x-login.com" });
  });

  it("reads web security site scans and threat checks", () => {
    const site = summarizeScanJob({
      module: "web_security",
      payload: {},
      result: { module: "web_security", website: { targetUrl: "https://portal.go.id", finalUrl: "https://www.portal.go.id/", grade: "F", securityScore: 22 }, threat: null },
    });
    expect(site).toMatchObject({ indicator: "portal.go.id", verdict: "unknown", severity: "medium", title: "Keamanan situs portal.go.id" });

    const threat = summarizeScanJob({
      module: "web_security",
      payload: {},
      result: { module: "web_security", threat: { target: "203.0.113.7", indicatorKind: "ip", reputationStatus: "Berbahaya", riskScore: 72 } },
    });
    expect(threat).toMatchObject({ indicator: "203.0.113.7", verdict: "malicious", severity: "high", title: "Reputasi 203.0.113.7" });
  });

  it("applies the score thresholds: 90 and above is critical, 70 and above is high", () => {
    const at = (riskScore: number, verdict = "suspicious") => summarizeScanJob({
      module: "malware_scan", payload: {}, result: { report: { sha256: SHA, fileName: "a", verdict, riskScore } },
    }).severity;
    expect(at(90)).toBe("critical");
    expect(at(89)).toBe("high");
    expect(at(70)).toBe("high");
    expect(at(69)).toBe("medium");
    expect(at(10, "benign")).toBe("low");
    expect(at(10, "malicious")).toBe("high");
  });

  it("never throws on rows it does not understand", () => {
    for (const job of [
      { module: "network_anomaly", payload: null, result: null },
      { module: "malware_scan", payload: "x", result: { report: "broken" } },
      { module: "something_new", payload: {}, result: { anything: 1 } },
    ]) {
      expect(summarizeScanJob(job)).toMatchObject({ verdict: "unknown", severity: "low", indicator: null });
    }
  });
});
