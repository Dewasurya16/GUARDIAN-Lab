import { describe, expect, it } from "vitest";
import { analyzeLink } from "@/features/qr-phishing/link-anatomy";
import { matchMerchant } from "@/features/qr-phishing/match-merchant";
import type { QrLinkReport } from "@/features/qr-phishing/types";
import { buildQrOfficialPdf } from "@/lib/reports/official-pdf";

describe("analyzeLink", () => {
  it("singles out the registered domain behind a look-alike subdomain", () => {
    const anatomy = analyzeLink("https://bank-resmi.com.login-aman.xyz/masuk?id=1");
    expect(anatomy).toMatchObject({
      isSecure: true,
      subdomain: "bank-resmi.com.",
      domain: "login-aman.xyz",
      rest: "/masuk?id=1",
    });
    expect(anatomy?.cautions.join(" ")).toContain("login-aman.xyz");
  });

  it("warns about plain HTTP, raw IPs, embedded credentials and punycode", () => {
    expect(analyzeLink("http://93.184.216.34/a")?.cautions).toHaveLength(2);
    expect(analyzeLink("https://google.com@evil.example/")?.cautions.join(" ")).toContain("@");
    expect(analyzeLink("https://xn--gogle-kza.com/")?.cautions.join(" ")).toContain("punycode");
  });

  it("returns null for something that is not a URL", () => {
    expect(analyzeLink("bukan url")).toBeNull();
  });
});

describe("matchMerchant", () => {
  it("ignores case, punctuation and business prefixes", () => {
    expect(matchMerchant("Warung Bu Sari", "WARUNG BU SARI")).toBe("match");
    expect(matchMerchant("PT. Maju Jaya", "MAJU JAYA")).toBe("match");
  });

  it("reports partial and different names", () => {
    expect(matchMerchant("Warung Bu Sari Cabang Dago", "WARUNG BU SARI")).toBe("partial");
    expect(matchMerchant("Masjid Al Ikhlas", "TOKO PULSA JAYA")).toBe("mismatch");
  });

  it("stays silent until enough of a name is typed", () => {
    expect(matchMerchant(" a ", "TOKO")).toBeNull();
  });
});

describe("buildQrOfficialPdf", () => {
  it("uses the shared official layout and paginates a long report", async () => {
    const report: QrLinkReport = {
      inputUrl: "https://example.com/" + "a".repeat(600),
      finalUrl: "https://example.com/",
      verdict: "malicious",
      riskScore: 100,
      findings: Array.from({ length: 30 }, (_, i) => ({
        id: `f${i}`,
        severity: "High",
        title: `Temuan ${i}`,
        detail: "Rincian panjang ".repeat(12),
      })),
      redirects: [{ url: "https://example.com/", statusCode: 200, blocked: false }],
      domainAgeDays: null,
      registrar: null,
      sources: [{ name: "VirusTotal", status: "flagged", detail: "x" }],
      scannedAt: "2026-12-04T00:00:00.000Z",
    };
    const { doc, fileName } = await buildQrOfficialPdf(report);
    const content = doc.output();
    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
    expect(fileName).toMatch(/^GUARDIANS-Laporan-QR-[0-9a-f]{12}\.pdf$/);
    expect(content).toContain("GUARDIANS HYBRID SECURITY OPERATIONS CENTER");
    expect(content).toContain("No. Referensi: EVD-QR-");
    expect(content).toContain(`Halaman 1 dari ${doc.getNumberOfPages()}`);
  });
});
