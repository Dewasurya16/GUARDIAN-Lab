import { jsPDF } from "jspdf";
import { describe, expect, it } from "vitest";
import {
  buildPhishingReport,
  defangText,
  toPdfSafeText,
  type PhishingReportInput,
} from "@/features/osint-phishing/pdf-report";
import { renderPhishingPdf } from "@/features/osint-phishing/pdf-render";

const input: PhishingReportInput = {
  analysis: {
    target: "http://login.evil-bank.com/verify",
    normalizedDomain: "login.evil-bank.com",
    etldPlusOne: "evil-bank.com",
    subdomain: "login",
    isPublicSuffixValid: true,
    blockedBySsrfGuard: false,
    dns: { a: [], aaaa: [], mx: [], txt: [] },
    rdap: null,
    typosquatting: { isSuspected: false, matchedBrand: null, editDistance: null, signals: [] },
    emailAssessment: {
      fromAddress: "admin@evil-bank.com",
      subject: "Verifikasi akun",
      replyToMismatch: false,
      authFailures: ["SPF FAIL"],
      extractedUrls: ["https://evil-bank.com/a"],
      extractedUrlCount: 1,
      attachmentHashCount: 0,
      riskBoost: 20,
    },
    riskScore: 82,
    verdict: "malicious",
    warnings: Array.from({ length: 80 }, (_, i) => `Tautan https://evil-bank.com/p${i} mencurigakan`),
  },
};

describe("Phishing PDF report", () => {
  it("defangs URLs, domains, emails, and IPs", () => {
    expect(defangText("https://evil.com/x admin@evil.co.id 10.1.2.3")).toBe(
      "hxxps://evil[.]com/x admin@evil[.]co[.]id 10.1.2[.]3",
    );
    expect(defangText("T1566.002")).toBe("T1566.002");
  });

  it("makes text representable and exposes hidden bidi characters", () => {
    expect(toPdfSafeText("a — b → c")).toBe("a - b -> c");
    expect(toPdfSafeText("x‮gpj")).toBe("x[U+202E]gpj");
  });

  it("builds a defanged report with a safe file name", () => {
    const report = buildPhishingReport(input, new Date("2026-12-04T10:00:00Z"));
    const text = JSON.stringify(report);
    expect(report.fileName).toBe("guardians-phising-evil-bank.com.pdf");
    expect(report.riskScore).toBe(82);
    expect(text).not.toContain("https://evil-bank.com");
    expect(text).toContain("SPF FAIL");
  });

  it("renders a multi-page PDF", () => {
    const doc = renderPhishingPdf(buildPhishingReport(input, new Date()), jsPDF);
    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
    expect(doc.output().startsWith("%PDF-")).toBe(true);
  });
});
