import { describe, expect, it, vi } from "vitest";
import {
  buildMalwareOfficialPdf,
  buildOsHardeningOfficialPdf,
  buildPhishingOfficialPdf,
} from "@/lib/reports/official-pdf";
import {
  extractDocumentMetadataForensics,
  extractForensicStrings,
  parsePeForensics,
} from "@/lib/tools/file-forensics";
import { runMalwareFileBufferScan } from "@/lib/tools/malware-scan";
import { runOsHardeningAudit } from "@/lib/tools/os-hardening";
import {
  analyzeOsintPhishing,
  applyExternalThreatIntelToAnalysis,
} from "@/lib/tools/osint-phishing";

function buildSyntheticPeBuffer(): Buffer {
  const buf = Buffer.alloc(1024, 0);
  // MZ header + e_lfanew = 0x80
  buf[0] = 0x4d;
  buf[1] = 0x5a;
  buf.writeUInt32LE(0x80, 0x3c);

  // PE\0\0 signature at 0x80
  buf[0x80] = 0x50;
  buf[0x81] = 0x45;
  buf[0x82] = 0x00;
  buf[0x83] = 0x00;

  // COFF header at 0x84: Machine = x64 (0x8664), Sections = 1, TimeDateStamp = 2099-01-01 (timestomp)
  buf.writeUInt16LE(0x8664, 0x84);
  buf.writeUInt16LE(1, 0x86);
  buf.writeUInt32LE(4070908800, 0x88);
  buf.writeUInt16LE(0x70, 0x94); // SizeOfOptionalHeader

  // Optional header starts at 0x98, Subsystem at +68 = 0xDC (2 = Windows GUI)
  buf.writeUInt16LE(2, 0x98 + 68);

  // Section table starts at 0x98 + 0x70 = 0x108
  buf.write("UPX0\0\0\0\0", 0x108, "ascii");
  buf.writeUInt32LE(4096, 0x108 + 8); // VirtualSize
  buf.writeUInt32LE(256, 0x108 + 16); // RawSize
  buf.writeUInt32LE(0x200, 0x108 + 20); // PointerToRawData

  // Write suspicious API names inside raw body
  buf.write("VirtualAllocEx\0WriteProcessMemory\0CreateRemoteThread\0", 0x200, "ascii");
  return buf;
}

describe("Digital Forensics Engine (File & Host DFIR)", () => {
  it("parses PE header architecture, timestomping, packer section, and risky Win32 APIs", () => {
    const peBuf = buildSyntheticPeBuffer();
    const inspectText = peBuf.toString("latin1");
    const pe = parsePeForensics(peBuf, inspectText);

    expect(pe).not.toBeNull();
    expect(pe?.architecture).toBe("x64 (64-bit)");
    expect(pe?.subsystem).toBe("Windows GUI");
    expect(pe?.timestompSuspicious).toBe(true);
    expect(pe?.sections).toHaveLength(1);
    expect(pe?.sections[0]?.name).toBe("UPX0");
    expect(pe?.sections[0]?.suspicious).toBe(true);
    expect(pe?.suspiciousImports.map((i) => i.api)).toEqual(
      expect.arrayContaining(["VirtualAllocEx", "WriteProcessMemory", "CreateRemoteThread"]),
    );
  });

  it("extracts PDF metadata and active JavaScript/OpenAction flags", () => {
    const pdfStr =
      "%PDF-1.7\n/Author (Budi Santoso)\n/Creator (LibreOffice)\n/CreationDate (D:20261201103000)\n/OpenAction << /S /JavaScript /JS (app.alert(1)) >>";
    const buf = Buffer.from(pdfStr, "latin1");
    const meta = extractDocumentMetadataForensics(buf, pdfStr, null);

    expect(meta?.format).toBe("PDF Document");
    expect(meta?.fields.some((f) => f.value.includes("Budi Santoso"))).toBe(true);
    expect(meta?.activeContentFlags.length).toBeGreaterThanOrEqual(2);
  });

  it("extracts categorized forensic strings (commands, registry, paths, emails)", () => {
    const text = [
      "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run",
      "powershell.exe -enc SQBFAFgA -w hidden",
      "C:\\Users\\Public\\dropper.exe",
      "attacker@evil-domain.test",
    ].join("\n");

    const strings = extractForensicStrings(text);
    expect(strings.registryKeys.length).toBeGreaterThanOrEqual(1);
    expect(strings.commands.length).toBeGreaterThanOrEqual(1);
    expect(strings.filePaths.length).toBeGreaterThanOrEqual(1);
    expect(strings.emails).toContain("attacker@evil-domain.test");
  });

  it("parses Host DFIR triage artifacts and flags suspicious persistence, C2 port, and Event 1102", async () => {
    const snapshot = [
      "# GUARDIANS Native Windows OS Hardening & DFIR Scanner v1.2 (100% Read-Only)",
      "# CollectedAt: 2026-12-03T02:00:00Z",
      "Hostname: PC-KEUANGAN-01",
      "OSVersion: Windows 11 Pro 24H2 (Build 26100)",
      "SMB1Protocol: False",
      "RealTimeProtectionEnabled: True",
      "FirewallDomain = 1",
      "FirewallPrivate = 1",
      "FirewallPublic = 1",
      "ForensicStartup: HKLM\\Run|SecurityHealth|C:\\Windows\\System32\\SecurityHealthSystray.exe",
      "ForensicStartup: HKCU\\Run|Updater|powershell.exe -w hidden -enc JABhAD0AMQA=",
      "ForensicLocalAdmins = Administrator, staf_keuangan, backdoor_adm",
      "ForensicEstablishedTcp = 142.250.190.14:443, 185.220.101.5:4444",
      "ForensicSecurityEvents = FailedLogins:14;NewAccounts:1;LogCleared:1;Status:OK",
      "ForensicSnapshotSha256 = aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    ].join("\n");

    const report = await runOsHardeningAudit({
      osFamily: "windows",
      assetProfile: "workstation",
      hostname: "PC-KEUANGAN-01",
      osVersion: "Windows 11 Pro",
      configSnapshot: snapshot,
      packages: [],
    });

    expect(report.hostForensics?.collected).toBe(true);
    expect(report.hostForensics?.evidenceId).toBe("EVD-PCKEUANG-AAAAAAAAAA");
    expect(report.hostForensics?.startupEntries).toHaveLength(2);
    expect(report.hostForensics?.startupEntries[1]?.suspicious).toBe(true);
    expect(report.hostForensics?.localAdmins).toEqual([
      "Administrator",
      "staf_keuangan",
      "backdoor_adm",
    ]);
    expect(report.hostForensics?.establishedConnections[1]?.suspicious).toBe(true);
    expect(report.hostForensics?.securityEvents.logCleared24h).toBe(1);
    expect(report.hostForensics?.suspiciousCount).toBe(5);

    const { doc: hardeningPdf, fileName: hardeningPdfName } =
      await buildOsHardeningOfficialPdf({
        report,
        aiSummary: null,
        scanSourceLabel: "Guardians-OS-Scanner.exe v1.2",
      });
    const hardeningBytes = hardeningPdf.output("arraybuffer");
    const hardeningHeader = Buffer.from(hardeningBytes).subarray(0, 5).toString("ascii");
    expect(hardeningHeader).toBe("%PDF-");
    expect(hardeningBytes.byteLength).toBeGreaterThan(2000);
    expect(hardeningPdfName).toBe("GUARDIANS-Laporan-Hardening-PC-KEUANGAN-01.pdf");
  });

  it("generates a valid official PDF binary for Malware & File Forensics scans", async () => {
    const peBuf = buildSyntheticPeBuffer();
    const malwareReport = await runMalwareFileBufferScan({
      buffer: peBuf,
      fileName: "dropper_test.exe",
      allowExternalHashLookup: false,
    });

    const { doc: malwarePdf, fileName: malwarePdfName } =
      await buildMalwareOfficialPdf({
        report: malwareReport,
        aiSummary: null,
      });
    const pdfBytes = malwarePdf.output("arraybuffer");
    const pdfHeader = Buffer.from(pdfBytes).subarray(0, 5).toString("ascii");
    expect(pdfHeader).toBe("%PDF-");
    expect(pdfBytes.byteLength).toBeGreaterThan(2000);
    expect(malwarePdfName).toMatch(/^GUARDIANS-Laporan-Malware-[a-f0-9]{12}\.pdf$/);
  });

  it("generates a valid official PDF binary for Phishing & Email scans (full & minimal payloads)", async () => {
    const rawEml = [
      'From: "HRD PT WinGlobal Logistics" <hr.winglobal.logistics@gmail.com>',
      "Reply-To: konfirmasi@win-gl0bal-rekrutmen.xyz",
      "Return-Path: <bounce@mailer-unknown.top>",
      "Authentication-Results: mx.google.com; spf=fail; dkim=fail; dmarc=fail",
      "Subject: Undangan Wawancara Kerja - Konfirmasi Dalam 24 Jam",
      "",
      'Harap segera konfirmasi panggilan interview melalui <a href="https://bit.ly/3fakehr">https://winglobal-logistics.com/karir</a>.',
    ].join("\r\n");

    const baseAnalysis = await analyzeOsintPhishing(
      {
        rawEmail: rawEml,
        protectedBrands: ["instansi.go.id", "google.com"],
        includeRdap: true,
      },
      {
        dnsResolver: {
          resolveA: vi.fn(async () => ["142.250.190.5"]),
          resolveAAAA: vi.fn(async () => []),
          resolveMx: vi.fn(async () => [{ exchange: "gmail-smtp-in.l.google.com", priority: 5 }]),
          resolveTxt: vi.fn(async () => [["v=spf1 redirect=_spf.google.com"]]),
        },
        rdapClient: {
          lookupDomain: vi.fn(async () => ({
            registrar: "MarkMonitor Inc.",
            registrationDate: "1995-08-13T04:00:00Z",
            statuses: ["clientTransferProhibited"],
          })),
        },
      },
    );

    const externalIntel = {
      virusTotal: {
        queried: true,
        found: true,
        malicious: 3,
        suspicious: 1,
        harmless: 65,
      },
      urlhaus: {
        queried: true,
        found: true,
        threat: "phishing_payload",
        urlStatus: "online",
        tags: ["phishing", "bec"],
      },
      sourcesUsed: ["virustotal_v3", "urlhaus_abuse_ch"],
      sourcesSkipped: [],
    };

    const fullAnalysis = applyExternalThreatIntelToAnalysis(baseAnalysis, externalIntel);

    const { doc: fullPdf, fileName: fullPdfName } = await buildPhishingOfficialPdf({
      analysis: fullAnalysis,
      externalIntel,
      aiSummary: {
        summary: "Terdeteksi percobaan phising rekrutmen BEC dengan spoofing Reply-To dan kegagalan SPF/DKIM/DMARC.",
        recommendedActions: [
          "Blokir alamat pengirim dan domain balasan pada Email Gateway.",
          "Lakukan hunting log email penerima menggunakan kueri KQL pada SIEM.",
        ],
        provider: "groq",
        modelName: "openai/gpt-oss-120b",
        fallbackUsed: false,
      },
    });

    const fullBytes = fullPdf.output("arraybuffer");
    expect(Buffer.from(fullBytes).subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(fullBytes.byteLength).toBeGreaterThan(2000);
    expect(fullPdf.getNumberOfPages()).toBeGreaterThanOrEqual(1);
    expect(fullPdfName).toBe("GUARDIANS-Laporan-Phising-hr.winglobal.logistics_gmail.com.pdf");

    const minimalAnalysis = await analyzeOsintPhishing(
      {
        target: "http://192.0.2.45/login.php",
        includeRdap: false,
      },
      {
        dnsResolver: {
          resolveA: vi.fn(async () => []),
          resolveAAAA: vi.fn(async () => []),
          resolveMx: vi.fn(async () => []),
          resolveTxt: vi.fn(async () => []),
        },
        rdapClient: { lookupDomain: vi.fn(async () => null) },
      },
    );

    const { doc: minPdf, fileName: minPdfName } = await buildPhishingOfficialPdf({
      analysis: minimalAnalysis,
      externalIntel: null,
      aiSummary: null,
    });

    const minBytes = minPdf.output("arraybuffer");
    expect(Buffer.from(minBytes).subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(minBytes.byteLength).toBeGreaterThan(2000);
    expect(minPdfName).toBe("GUARDIANS-Laporan-Phising-192.0.2.45.pdf");
  });
});
