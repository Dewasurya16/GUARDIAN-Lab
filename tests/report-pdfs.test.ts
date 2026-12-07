import { describe, expect, it } from "vitest";
import { DEMO_DOMAIN, demoRows } from "@/features/data-breach/demo";
import { normalizeBreachRows, normalizeStealerRows } from "@/features/data-breach/normalize";
import { buildBreachReport } from "@/features/data-breach/report";
import type { SourceResult } from "@/features/data-breach/types";
import { assessIdentityTrust } from "@/features/identity-osint/trust-score";
import type { IdentityNode, IdentityReport } from "@/features/identity-osint/types";
import type { UnifiedWebSecurityScanBundle } from "@/features/web-security/types";
import { buildDataBreachOfficialPdf } from "@/lib/reports/data-breach-pdf";
import { buildIdentityOfficialPdf } from "@/lib/reports/identity-pdf";
import { drawGuardiansLogoMark } from "@/lib/reports/pdf-kit";
import { buildWebSecurityOfficialPdf } from "@/lib/reports/web-security-pdf";
import { runWebSecurityScan } from "@/lib/tools/web-security";

/** Every official report shares the same letterhead and footer, so they read as one family. */
function expectOfficialFrame(text: string) {
  expect(text).toContain("GUARDIANS HYBRID SECURITY OPERATIONS CENTER");
  expect(text).toContain("No. Referensi:");
  expect(text).toContain("Halaman 1 dari");
  // Uses the real Monolith G-Shield vector mark instead of the legacy generic "(G)" letter placeholder.
  expect(text).not.toContain("(G) Tj");
}

describe("drawGuardiansLogoMark", () => {
  it("draws both Monolith G-Shield vector polygons with Deep Forest default color", () => {
    const calls: Array<{ fn: string; args: unknown[] }> = [];
    const fakeDoc = {
      setFillColor: (...args: unknown[]) => calls.push({ fn: "setFillColor", args }),
      lines: (...args: unknown[]) => calls.push({ fn: "lines", args }),
    } as unknown as Parameters<typeof drawGuardiansLogoMark>[0];

    drawGuardiansLogoMark(fakeDoc, 16, 12, 16);

    expect(calls.filter((c) => c.fn === "setFillColor")).toEqual([
      { fn: "setFillColor", args: [30, 70, 53] },
    ]);
    const polygonCalls = calls.filter((c) => c.fn === "lines");
    expect(polygonCalls).toHaveLength(2);
    expect(polygonCalls[0]!.args[4]).toBe("F");
    expect(polygonCalls[1]!.args[4]).toBe("F");
  });
});

const FILE_NAME = /^GUARDIANS-[\w.-]+\.pdf$/;
const save = async (doc: { output(type: "arraybuffer"): ArrayBuffer }, name: string) => {
  if (process.env.REPORT_PDF_DIR) (await import("node:fs")).writeFileSync(`${process.env.REPORT_PDF_DIR}/${name}`, Buffer.from(doc.output("arraybuffer")));
};

describe("buildWebSecurityOfficialPdf", () => {
  async function websiteBundle(): Promise<UnifiedWebSecurityScanBundle> {
    const fakeFetch = (async () => new Response("<!doctype html><html><body>OK</body></html>", {
      status: 200,
      headers: { "content-type": "text/html", "x-powered-by": "PHP/7.4", "set-cookie": "sid=abc; Path=/" },
    })) as unknown as typeof fetch;
    const websiteReport = await runWebSecurityScan({ targetUrl: "https://contoh-instansi.go.id" }, {
      fetchImpl: fakeFetch,
      dnsLookupImpl: async () => [{ address: "93.184.216.34" }],
      dnsTxtLookupImpl: async () => [],
      dnsCaaLookupImpl: async () => [],
      tlsInspectImpl: async () => ({
        inspected: true, protocol: "TLSv1.2", cipherName: "AES256-SHA", subjectCn: "contoh-instansi.go.id", issuer: "Let's Encrypt",
        validFrom: "2026-11-01T00:00:00.000Z", validTo: "2027-02-01T00:00:00.000Z", daysRemaining: 57, isExpired: false, authorized: true, isSelfSigned: false, validStatus: "valid",
      }),
    });
    return { scanType: "website", targetLabel: "https://contoh-instansi.go.id", scannedAt: "2026-12-06T08:00:00.000Z", websiteReport };
  }

  it("builds a website audit with score, findings, headers and TLS in the official frame", async () => {
    const bundle = await websiteBundle();
    const { doc, fileName } = await buildWebSecurityOfficialPdf(bundle);
    const text = doc.output();
    expectOfficialFrame(text);
    expect(fileName).toMatch(FILE_NAME);
    expect(fileName).toContain("contoh-instansi.go.id");
    for (const expected of ["LAPORAN AUDIT KEAMANAN WEB", "contoh-instansi.go.id", `${bundle.websiteReport!.securityScore}/100`, "Strict-Transport-Security", "TLSv1.2", "Let's Encrypt"]) {
      expect(text).toContain(expected);
    }
    expect(text).toContain(bundle.websiteReport!.findings[0]!.title.slice(0, 30));
    await save(doc, fileName);
  });

  it("builds a threat reputation report with the indicator defanged", async () => {
    const bundle: UnifiedWebSecurityScanBundle = {
      scanType: "threat", targetLabel: "http://login-bank.example/verify", scannedAt: "2026-12-06T08:00:00.000Z",
      threatIntel: {
        indicator: "http://login-bank.example/verify", normalizedTarget: "http://login-bank.example/verify", indicatorKind: "url", reputationStatus: "Berbahaya", riskScore: 88,
        demoFallbackActive: false, demoFallbackNotice: null,
        indicators: [{ id: "i1", category: "heuristics", severity: "High", title: "Kata kunci login palsu", detail: "Path memuat verify" }],
        redirectTrace: null, dns: { a: ["10.0.0.1"], aaaa: [], mx: [], txt: [] },
        whoisRdap: { registrar: "Registrar Contoh", registrationDate: "2026-11-30", expirationDate: null, domainAgeDays: 6, statuses: [] },
        threatFeeds: [{ provider: "VirusTotal", mode: "live_api", queried: true, flagged: true, verdictSummary: "5 mesin menandai berbahaya", stats: { malicious: 5, suspicious: 1, harmless: 60 } }],
        scannedAt: "2026-12-06T08:00:00.000Z",
      },
    };
    const { doc, fileName } = await buildWebSecurityOfficialPdf(bundle);
    const text = doc.output();
    expectOfficialFrame(text);
    expect(fileName).toMatch(FILE_NAME);
    for (const expected of ["LAPORAN REPUTASI ANCAMAN", "BERBAHAYA", "88/100", "hxxp://login-bank[.]example/verify", "Kata kunci login palsu", "VirusTotal", "Registrar Contoh"]) {
      expect(text).toContain(expected);
    }
    expect(text).not.toContain("http://login-bank.example");
  });

  it("builds a bulk indicator report", async () => {
    const bundle: UnifiedWebSecurityScanBundle = {
      scanType: "threat", targetLabel: "3 indikator", scannedAt: "2026-12-06T08:00:00.000Z",
      threatBatch: {
        items: [
          { indicator: "1.1.1.1", status: "ok", report: { indicator: "1.1.1.1", normalizedTarget: "1.1.1.1", indicatorKind: "ip", reputationStatus: "Aman", riskScore: 2, demoFallbackActive: false, demoFallbackNotice: null, indicators: [], redirectTrace: null, dns: null, whoisRdap: null, threatFeeds: [], scannedAt: "2026-12-06T08:00:00.000Z" } },
          { indicator: "169.254.169.254", status: "blocked", errorMessage: "Alamat internal diblokir" },
        ],
        summary: { total: 2, aman: 1, mencurigakan: 0, berbahaya: 0, blockedOrError: 1 },
        scannedAt: "2026-12-06T08:00:00.000Z",
      },
    };
    const text = (await buildWebSecurityOfficialPdf(bundle)).doc.output();
    expectOfficialFrame(text);
    for (const expected of ["LAPORAN PEMERIKSAAN INDIKATOR MASSAL", "1[.]1[.]1[.]1", "Alamat internal diblokir"]) expect(text).toContain(expected);
  });
});

describe("buildDataBreachOfficialPdf", () => {
  const ok = (id: SourceResult["id"], records = 1): SourceResult => ({ id, status: records ? "berhasil" : "tidak_ada_hasil", message: "", records });
  const rows = demoRows();
  const records = [...normalizeBreachRows(rows.breach, DEMO_DOMAIN), ...normalizeStealerRows(rows.stealer, DEMO_DOMAIN)];
  const report = buildBreachReport({ domain: DEMO_DOMAIN, demo: true, sources: [ok("breach_db", rows.breach.length), ok("stealer_logs", rows.stealer.length)], records, capped: false });

  it("builds the summary, action plan, masked findings, sources and sign-off in the official frame", async () => {
    const { doc, fileName } = await buildDataBreachOfficialPdf(report, "Analis SOC");
    const text = doc.output();
    expectOfficialFrame(text);
    expect(fileName).toMatch(FILE_NAME);
    for (const expected of ["LAPORAN TEMUAN KEBOCORAN DATA", DEMO_DOMAIN, "DATA CONTOH", "Rencana Tindakan", "Daftar Temuan", "Pengesahan", "Disetujui oleh", report.findings[0]!.account]) {
      expect(text).toContain(expected);
    }
    await save(doc, fileName);
  });

  it("never prints a plaintext password or phone number", async () => {
    const text = (await buildDataBreachOfficialPdf(report, "Analis SOC")).doc.output();
    const secrets = records.flatMap((record) => [record.password, record.phone]).filter((value): value is string => Boolean(value && !/^[a-f0-9]{32}$|^\$2/i.test(value)));
    expect(secrets.length).toBeGreaterThan(0);
    for (const secret of secrets) expect(text).not.toContain(secret);
  });
});

describe("buildIdentityOfficialPdf", () => {
  const NOW = "2026-12-04T09:30:00.000Z";
  const profile = (site: string, host: string, extra: Partial<IdentityNode> = {}): IdentityNode => ({
    id: `p-${site.toLowerCase()}`, label: site, kind: "profile", evidence: "published", source: "Maigret", detail: "",
    url: `https://${host}/budi.santoso`, availability: { status: "available", reason: "", checkedAt: NOW }, ...extra,
  });
  const report: IdentityReport = {
    kind: "username", target: "budi.santoso", checkedAt: NOW, notices: ["Pencarian dibatasi 30 detik."], searches: [],
    nodes: [
      { id: "target", label: "budi.santoso", kind: "target", evidence: "input", source: "Input", detail: "" },
      profile("GitHub", "github.com"), profile("Instagram", "instagram.com"),
      { id: "email-1", label: "budi@contohdigital.co.id", kind: "email", evidence: "published", source: "GitHub", detail: "" },
      { id: "report-1", label: "Email sekali pakai", kind: "report", evidence: "candidate", source: "Domain sekali pakai", detail: "" },
    ],
    edges: [
      { from: "target", to: "p-github", label: "kandidat", evidence: "published" },
      { from: "p-github", to: "email-1", label: "email dipublikasikan", evidence: "published" },
    ],
    sources: [{ name: "Maigret + Sherlock", status: "ok", message: "2 akun ditemukan." }, { name: "StopForumSpam", status: "empty", message: "0 tercatat." }],
    registrations: { emails: 1, phones: 0, platforms: 0, skipped: 0 },
  };
  const trust = assessIdentityTrust(report);

  it("builds the profile, findings, accounts, contacts, relations and sources in the official frame", async () => {
    const { doc, fileName } = await buildIdentityOfficialPdf({ report, trust, analyst: "Analis SOC" });
    const text = doc.output();
    expectOfficialFrame(text);
    expect(fileName).toMatch(FILE_NAME);
    expect(fileName).toContain("budi.santoso");
    for (const expected of ["LAPORAN PROFIL IDENTITAS OSINT", "budi.santoso", "Ringkasan Profil", "Akun yang Ditemukan", "GitHub", "budi@contohdigital.co.id", "Hubungan", "Maigret + Sherlock", "Pencarian dibatasi 30 detik."]) {
      expect(text).toContain(expected);
    }
    expect(text).toContain(trust.score === null ? "Belum dapat dihitung" : `${trust.score}/100`);
    await save(doc, fileName);
  });

  it("still builds when the report has no trust assessment", async () => {
    const text = (await buildIdentityOfficialPdf({ report, trust: null, analyst: "Analis SOC" })).doc.output();
    expect(text).toContain("Belum dinilai");
  });
});
