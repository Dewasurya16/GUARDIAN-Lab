import { describe, expect, it } from "vitest";
import type { BreachReport } from "@/features/data-breach/types";
import type { OsHardeningReport } from "@/features/os-hardening/types";
import type { OsintPhishingResult } from "@/features/osint-phishing/types";
import type { QrLinkReport } from "@/features/qr-phishing/types";
import { parseQrContent } from "@/features/qr-phishing/parse-qr-content";
import { defang, hardeningChatText, malwareChatText, phishingChatText, webChatText } from "@/lib/mcp/tools/chat-text";
import type { MalwareScanReport } from "@/lib/tools/malware-scan";
import type { WebSecurityScanReport } from "@/lib/tools/web-security";
import { breachText, detectOsSnapshot, maskAccount, phishingArgs, qrContentText, qrLinkText, TELEGRAM_TEXT_LIMIT } from "@/lib/telegram/format";

const phishing = (over: Partial<OsintPhishingResult> = {}): OsintPhishingResult => ({
  target: "https://bca-login.xyz/masuk", normalizedDomain: "bca-login.xyz", etldPlusOne: "bca-login.xyz", subdomain: null, isPublicSuffixValid: true,
  blockedBySsrfGuard: false, dns: { a: [], aaaa: [], mx: [], txt: [] },
  rdap: { registrar: "Registrar Murah", registrationDate: "2026-12-01T00:00:00Z", statuses: [] },
  typosquatting: { isSuspected: true, matchedBrand: "bca.co.id", editDistance: 2, signals: ["Nama merek di subdomain"] },
  scoreBreakdown: [{ category: "domain", label: "Domain berumur kurang dari 30 hari", points: 25 }, { category: "url", label: "Kata login pada path", points: 10 }],
  riskScore: 82, verdict: "malicious", warnings: [], ...over,
});

describe("chat text for MCP module tools", () => {
  it("defangs links so a chat client does not open them", () => {
    expect(defang("https://evil.example/login.php")).toBe("hxxps://evil[.]example/login[.]php");
    expect(defang("evil.example")).toBe("evil[.]example");
  });

  it("explains a phishing URL verdict with typosquatting, domain age and score factors", () => {
    const text = phishingChatText(phishing(), new Date("2026-12-06T00:00:00Z"));
    expect(text).toContain("Phising & Email Detector");
    expect(text).toContain("bca-login[.]xyz");
    expect(text).not.toContain("https://bca-login.xyz");
    expect(text).toContain("Risiko: 82/100 · Berbahaya");
    expect(text).toContain("Typosquatting: terdeteksi, mirip bca.co.id");
    expect(text).toContain("Umur domain: 5 hari");
    expect(text).toContain("+25 Domain berumur kurang dari 30 hari");
  });

  it("lists email header findings for a pasted email", () => {
    const text = phishingChatText(phishing({
      target: "", normalizedDomain: "bca-secure.xyz", typosquatting: { isSuspected: false, matchedBrand: null, editDistance: null, signals: [] },
      emailAssessment: { fromAddress: "noreply@bca-secure.xyz", displayName: "BCA", replyToAddress: "klaim@gmail.com", replyToMismatch: true, returnPathMismatch: true,
        displayNameSpoofing: true, authFailures: ["SPF fail", "DMARC fail"], contentSignals: ["Meminta kode OTP", "Bahasa mendesak"],
        extractedUrlCount: 2, attachmentHashCount: 0, domainEmailAuth: { hasSpf: false, hasDmarc: false, hasMx: true }, riskBoost: 30 },
    }));
    expect(text).toContain("Pengirim: BCA <noreply@bca-secure[.]xyz>");
    expect(text).toContain("Reply-To berbeda: klaim@gmail[.]com");
    expect(text).toContain("Return-Path berbeda dari pengirim");
    expect(text).toContain("SPF fail, DMARC fail");
    expect(text).toContain("Domain pengirim: SPF tidak ada · DMARC tidak ada · MX ada");
    expect(text).toContain("Meminta kode OTP");
    expect(text).toContain("Tautan di email: 2");
  });

  it("summarises a hash lookup across VirusTotal, MalwareBazaar and ThreatFox", () => {
    const report = {
      sha256: "a".repeat(64), fileName: "x", verdict: "malicious", riskScore: 95, staticSignals: [], binaryInspection: null,
      virusTotal: { queried: true, found: true, malicious: 51, suspicious: 2, undetected: 10, harmless: 0, popularThreatLabel: "trojan.emotet" },
      malwareBazaar: { queried: true, found: true, signature: "Emotet", fileType: "exe", tags: ["emotet", "epoch5"], firstSeen: "2024-01-02 10:00:00" },
      threatFox: { queried: true, found: false, malware: null, threatType: null, confidenceLevel: null, tags: [] },
      sourcesUsed: [], sourcesSkipped: [],
    } as unknown as MalwareScanReport;
    const text = malwareChatText(report);
    expect(text).toContain("Verdict: Berbahaya · risiko 95/100");
    expect(text).toContain("VirusTotal: 51 berbahaya, 2 mencurigakan, 10 tidak terdeteksi · trojan.emotet");
    expect(text).toContain("MalwareBazaar: ditemukan · Emotet · exe · tag emotet, epoch5 · pertama 2024-01-02");
    expect(text).toContain("ThreatFox: tidak ditemukan");
  });

  it("says when a threat source is not configured instead of reporting it clean", () => {
    const report = {
      sha256: "b".repeat(64), fileName: "x", verdict: "unknown", riskScore: 0, staticSignals: [], binaryInspection: null,
      virusTotal: { queried: false, found: false, malicious: 0, suspicious: 0, undetected: 0, harmless: 0, popularThreatLabel: null, error: "VIRUSTOTAL_API_KEY belum diisi" },
      malwareBazaar: { queried: false, found: false, signature: null, fileType: null, tags: [], firstSeen: null },
      sourcesUsed: [], sourcesSkipped: [],
    } as unknown as MalwareScanReport;
    const text = malwareChatText(report);
    expect(text).toContain("VirusTotal: tidak diperiksa");
    expect(text).toContain("MalwareBazaar: tidak diperiksa");
  });

  it("reports web grade, missing headers, TLS expiry, CAA and the top findings", () => {
    const report = {
      targetUrl: "https://contoh.go.id", finalUrl: "https://www.contoh.go.id/", isHttps: true, httpStatus: 200, securityScore: 61, grade: "C",
      headers: [
        { header: "Strict-Transport-Security", present: false, value: null, status: "fail", recommendation: "" },
        { header: "Content-Security-Policy", present: true, value: "x", status: "warn", recommendation: "" },
        { header: "X-Content-Type-Options", present: true, value: "nosniff", status: "pass", recommendation: "" },
      ],
      httpToHttpsCheck: { checked: true, enforcesHttps: true, status: "enforced", httpStatus: 301, redirectLocation: null, note: "" },
      tls: { inspected: true, protocol: "TLSv1.3", subjectCn: "contoh.go.id", issuer: "R11", validTo: "2027-01-01T00:00:00Z", daysRemaining: 26, isExpired: false },
      caaAudit: { domainChecked: "contoh.go.id", present: false, issuers: [], status: "info", note: "" },
      findings: [
        { id: "1", title: "HSTS tidak dipasang", category: "headers", severity: "High", summary: "Browser dapat diturunkan ke HTTP.", technicalDetail: "", evidence: "", remediation: "" },
        { id: "2", title: "Info server", category: "headers", severity: "Low", summary: "Header Server membocorkan versi.", technicalDetail: "", evidence: "", remediation: "" },
      ],
      findingCounts: { Critical: 0, High: 1, Medium: 0, Low: 1, Info: 0 },
    } as unknown as WebSecurityScanReport;
    const text = webChatText(report);
    expect(text).toContain("Grade C · skor 61/100 · HTTP 200");
    expect(text).toContain("URL akhir: https://www.contoh.go.id/");
    expect(text).toContain("HTTP → HTTPS: dipaksa");
    expect(text).toContain("TLS: TLSv1.3 · penerbit R11 · berlaku sampai 2027-01-01 (26 hari)");
    expect(text).toContain("CAA: tidak ada");
    expect(text).toContain("Header gagal: Strict-Transport-Security");
    expect(text).toContain("Header perlu diperbaiki: Content-Security-Policy");
    expect(text).toContain("• [Tinggi] HSTS tidak dipasang: Browser dapat diturunkan ke HTTP.");
  });

  it("lists failed hardening controls by severity with their fix, and CVEs", () => {
    const control = (controlId: string, severity: string, status = "fail") => ({ controlId, title: `Kontrol ${controlId}`, category: "ssh", status, severity,
      evidence: "", remediation: `Perbaiki ${controlId}`, businessImpact: "", complianceRefs: [] });
    const report = {
      osFamily: "linux", assetProfile: "server", hostname: "web-01", osVersion: "Ubuntu 22.04", complianceScore: 58, riskLevel: "high",
      passedCount: 7, failedCount: 3, warnCount: 1,
      controls: [control("1.1", "low"), control("5.2.10", "critical"), control("3.3", "high"), control("9.9", "high", "pass")],
      cveFindings: [{ packageName: "openssl", version: "3.0.2", ecosystem: "Ubuntu", vulnId: "CVE-2026-0001", summary: "Buffer overflow", aliases: [] }],
    } as unknown as OsHardeningReport;
    const text = hardeningChatText(report);
    expect(text).toContain("Host: web-01 · Linux (Ubuntu 22.04)");
    expect(text).toContain("Skor kepatuhan: 58/100 · risiko tinggi");
    expect(text).toContain("Lulus 7 · gagal 3 · peringatan 1");
    expect(text.indexOf("5.2.10")).toBeLessThan(text.indexOf("3.3"));
    expect(text.indexOf("3.3")).toBeLessThan(text.indexOf("1.1"));
    expect(text).not.toContain("9.9");
    expect(text).toContain("Perbaikan: Perbaiki 5.2.10");
    expect(text).toContain("openssl 3.0.2: CVE-2026-0001");
  });
});

describe("Telegram text for QR and Data Breach", () => {
  const qr = (over: Partial<QrLinkReport> = {}): QrLinkReport => ({
    inputUrl: "https://s.id/promo", finalUrl: "https://hadiah-bank.top/klaim", verdict: "suspicious", riskScore: 70,
    findings: [{ id: "f1", severity: "high", title: "Meniru domain resmi", detail: "Mirip bank.co.id" }],
    redirects: [{ url: "https://s.id/promo", statusCode: 301, blocked: false }, { url: "https://hadiah-bank.top/klaim", statusCode: 200, blocked: false }],
    domainAgeDays: 3, registrar: "Registrar Murah",
    sources: [{ name: "Google Safe Browsing", status: "clean", detail: "Tidak ada catatan" }, { name: "URLhaus (abuse.ch)", status: "inactive", detail: "ABUSECH_AUTH_KEY belum diisi." }],
    scannedAt: "2026-12-06T00:00:00Z", ...over,
  });

  it("shows where a QR link really goes, defanged, with reputation sources", () => {
    const text = qrLinkText(qr());
    expect(text).toContain("Tautan QR: hxxps://s[.]id/promo");
    expect(text).toContain("Tujuan akhir: hxxps://hadiah-bank[.]top/klaim");
    expect(text).toContain("Verdict: Mencurigakan · risiko 70/100");
    expect(text).toContain("Redirect: 2 langkah");
    expect(text).toContain("Umur domain: 3 hari · Registrar Murah");
    expect(text).toContain("• Google Safe Browsing: Bersih");
    expect(text).toContain("• URLhaus (abuse.ch): Tidak aktif");
    expect(text).toContain("• Meniru domain resmi: Mirip bank.co.id");
    expect(text).not.toMatch(/https?:\/\//);
  });

  it("validates a QRIS payload and warns when the checksum was tampered with", () => {
    const content = { kind: "qris" as const, merchantName: "TOKO MAJU", merchantCity: "BANDUNG", isStatic: true, amount: null, nmid: "ID1020012345678",
      providers: ["DANA"], checksumValid: false };
    const text = qrContentText(content);
    expect(text).toContain("QRIS");
    expect(text).toContain("Merchant: TOKO MAJU · BANDUNG");
    expect(text).toContain("NMID: ID1020012345678");
    expect(text).toContain("Statis");
    expect(text).toContain("Checksum TIDAK VALID");
    expect(qrContentText({ ...content, isStatic: false, amount: "50000", checksumValid: true })).toContain("Nominal: Rp50.000");
  });

  it("flags QR payloads that run code and describes other payloads", () => {
    expect(qrContentText(parseQrContent("javascript:alert(1)"))).toContain("Berbahaya");
    expect(qrContentText(parseQrContent("WIFI:T:WPA;S:Kantor;P:rahasia;;"))).toContain("Wi-Fi: Kantor");
    expect(qrContentText(parseQrContent("WIFI:T:WPA;S:Kantor;P:rahasia;;"))).not.toContain("rahasia");
    expect(qrContentText(parseQrContent("halo dunia"))).toContain("teks biasa");
  });

  it("masks breached accounts in chat", () => {
    expect(maskAccount("administrator@instansi.go.id")).toBe("ad•••@instansi.go.id");
    expect(maskAccount("a@instansi.go.id")).toBe("a•••@instansi.go.id");
    expect(maskAccount("operator01")).toBe("op•••");
  });

  it("summarises a breach report without full account names or passwords", () => {
    const findings = Array.from({ length: 12 }, (_, i) => ({
      account: `pegawai${i}@instansi.go.id`, severity: i === 0 ? "kritis" : "rendah", dataTypes: ["email", "kata_sandi"], hashTypes: [],
      password: { masked: "Ra••••24", length: 12, sharedWith: 2 }, systems: ["vpn.instansi.go.id"], sources: ["Leak 2024"], lastSeen: "2026-10-01", actions: ["Reset kata sandi"],
    }));
    const report = {
      id: "DB-1", domain: "instansi.go.id", demo: false, searchedAt: "2026-12-06T00:00:00Z",
      sources: [{ id: "breach_db", status: "berhasil", message: "", records: 12 }, { id: "stealer_logs", status: "tidak_ada_hasil", message: "", records: 0 }],
      findings, counts: { kritis: 1, tinggi: 0, sedang: 0, rendah: 11 }, conclusion: "Ada akun terpapar.", complete: true,
      generalActions: ["Wajibkan MFA"], capped: false,
    } as unknown as BreachReport;
    const text = breachText(report);
    expect(text).toContain("Data Breach · instansi.go.id");
    expect(text).toContain("Akun terdampak: 12 · Kritis 1 · Tinggi 0 · Sedang 0 · Rendah 11");
    expect(text).toContain("pe•••@instansi.go.id");
    expect(text).not.toContain("pegawai0@");
    expect(text).not.toContain("Ra••••24");
    expect(text).toContain("kata sandi 12 karakter, sama dengan 2 akun lain");
    expect(text).toContain("+2 akun lain");
    expect(text).toContain("Database kebocoran: berhasil (12)");
    expect(text).toContain("• Wajibkan MFA");
    expect(text).toContain("Ada akun terpapar.");
  });

  it("keeps every message inside the Telegram limit", () => {
    const long = "x".repeat(5000);
    expect(qrLinkText(qr({ findings: Array.from({ length: 50 }, (_, i) => ({ id: `${i}`, severity: "high", title: long, detail: long })) })).length).toBeLessThanOrEqual(TELEGRAM_TEXT_LIMIT);
    expect(qrContentText({ kind: "text", text: long }).length).toBeLessThanOrEqual(TELEGRAM_TEXT_LIMIT);
  });
});

describe("Telegram input detection", () => {
  it("sends a single token as a URL and anything longer as a raw email", () => {
    expect(phishingArgs("bca-login.xyz")).toEqual({ url: "bca-login.xyz" });
    expect(phishingArgs("noreply@bank.example")).toEqual({ url: "noreply@bank.example" });
    expect(phishingArgs("From: a@b.com\nSubject: Verifikasi\n\nKlik https://x.y")).toEqual({ raw_email: "From: a@b.com\nSubject: Verifikasi\n\nKlik https://x.y" });
    expect(phishingArgs("Akun Anda diblokir, klik https://x.y sekarang")).toEqual({ raw_email: "Akun Anda diblokir, klik https://x.y sekarang" });
  });

  it("detects Linux and Windows snapshots and reads the host name", () => {
    expect(detectOsSnapshot("PermitRootLogin yes\nPasswordAuthentication yes")).toMatchObject({ osFamily: "linux" });
    expect(detectOsSnapshot("Hostname: PC-KEU-01\nOSVersion: Microsoft Windows 11 Pro\nMinimumPasswordLength = 0")).toEqual({ osFamily: "windows", hostname: "PC-KEU-01", osVersion: "Microsoft Windows 11 Pro" });
    expect(detectOsSnapshot("[System Access]\nMinimumPasswordAge = 0\nLockoutBadCount = 0")).toMatchObject({ osFamily: "windows" });
    expect(detectOsSnapshot("Hostname: srv-db\nOSVersion: Ubuntu 22.04 LTS\nnet.ipv4.tcp_syncookies = 1")).toEqual({ osFamily: "linux", hostname: "srv-db", osVersion: "Ubuntu 22.04 LTS" });
  });
});
