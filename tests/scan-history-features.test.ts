import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { summarizeScanJob } from "@/features/scan-history/summarize";
import {
  FEATURE_HISTORY_PAGE_SIZE,
  featureWorkspacePath,
  groupRowsByFeature,
  paginateSlice,
  readScanIdFromSearch,
  scanDetailHref,
} from "@/features/scan-history/routes";
import {
  FeatureHistorySection,
  buildPageTokens,
  type HistoryRow,
} from "@/app/dashboard/riwayat/feature-history-section";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children?: React.ReactNode;
    [key: string]: unknown;
  }) => React.createElement("a", { href, ...rest }, children),
}));

(globalThis as typeof globalThis & { React?: typeof React }).React = React;

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  readSim: vi.fn(),
  codesByIds: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({ getCurrentAnalystSession: mocks.auth }));
vi.mock("@/lib/db/connection-mode", () => ({ isSupabaseConfigured: () => false }));
vi.mock("@/features/soc-workspace/sim-store", () => ({
  readSimulationState: mocks.readSim,
  deleteSimulationScanJob: vi.fn(),
}));
vi.mock("@/features/cases/repository", () => ({
  getCasesRepository: () => ({ codesByIds: mocks.codesByIds }),
}));

const { GET } = await import("@/app/api/modules/jobs/[id]/route");

const JOB_ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  mocks.auth.mockResolvedValue({
    status: "authenticated",
    session: { userId: "analyst-1", role: "soc_analyst" },
  });
  mocks.codesByIds.mockReset().mockResolvedValue({});
  mocks.readSim.mockReset().mockReturnValue({
    version: 1,
    auditLogs: [],
    scanJobs: [
      {
        id: JOB_ID,
        incident_id: null,
        queue_name: "guardians-identity",
        bullmq_job_id: "req_1",
        module: "osint_phishing",
        status: "completed",
        requested_by: "analyst-1",
        payload: { scanType: "identity_osint", kind: "username", target: "johndoe" },
        result: {
          module: "osint_phishing",
          identityReport: {
            kind: "username",
            target: "johndoe",
            checkedAt: "2026-12-06T07:00:00Z",
            nodes: [{ id: "1" }, { id: "2" }],
            edges: [],
            sources: [],
            notices: [],
            searches: [],
            trust: {
              verdict: "scam_indication",
              score: 22,
              risks: { scam: { score: 85, level: "tinggi", signals: [] }, bot: { score: 20, level: "rendah", signals: [] } },
            },
          },
        },
        created_at: "2026-12-06T07:00:00.000Z",
        completed_at: "2026-12-06T07:00:05.000Z",
      },
    ],
  });
});

describe("summarizeScanJob for OSINT Identitas, Data Breach, and Web Security batch", () => {
  it("summarizes an identity OSINT lookup with trust verdict", () => {
    const summary = summarizeScanJob({
      module: "osint_phishing",
      payload: { scanType: "identity_osint", kind: "username", target: "johndoe" },
      result: {
        module: "osint_phishing",
        identityReport: {
          kind: "username",
          target: "johndoe",
          nodes: [{ id: "n1" }, { id: "n2" }],
          trust: {
            verdict: "scam_indication",
            risks: { scam: { score: 85 }, bot: { score: 10 } },
          },
        },
      },
    });
    expect(summary).toEqual({
      module: "identity_osint",
      target: "johndoe",
      indicator: null,
      verdict: "malicious",
      severity: "high",
      title: "OSINT Identitas: johndoe",
    });
  });

  it("summarizes a Data Breach search for OsintCat findings and Lunar aggregate", () => {
    const osintcat = summarizeScanJob({
      module: "osint_phishing",
      payload: { scanType: "data_breach", domain: "instansi.go.id", mode: "osintcat" },
      result: {
        module: "osint_phishing",
        breachReport: {
          domain: "instansi.go.id",
          demo: false,
          complete: true,
          counts: { kritis: 2, tinggi: 1, sedang: 0, rendah: 3 },
          sources: [{ id: "breach_db", status: "berhasil", records: 6 }],
          findings: [],
        },
      },
    });
    expect(osintcat).toEqual({
      module: "data_breach",
      target: "instansi.go.id",
      indicator: "instansi.go.id",
      verdict: "malicious",
      severity: "critical",
      title: "Data Breach instansi.go.id",
    });

    const lunar = summarizeScanJob({
      module: "osint_phishing",
      payload: { scanType: "data_breach", domain: "mail.instansi.go.id", mode: "lunar" },
      result: {
        module: "osint_phishing",
        breachReport: {
          domain: "mail.instansi.go.id",
          demo: false,
          complete: true,
          counts: { kritis: 0, tinggi: 0, sedang: 0, rendah: 0 },
          sources: [{ id: "lunar_infostealer", status: "berhasil", records: 5 }],
          findings: [],
        },
      },
    });
    expect(lunar).toMatchObject({
      module: "data_breach",
      target: "mail.instansi.go.id",
      verdict: "suspicious",
      severity: "medium",
    });
  });

  it("summarizes a Web Security batch check", () => {
    const summary = summarizeScanJob({
      module: "web_security",
      payload: { scanType: "threat_batch", total: 3 },
      result: {
        module: "web_security",
        threatBatchSummary: {
          total: 3,
          malicious: 1,
          suspicious: 1,
          clean: 1,
          highestRiskScore: 82,
          reputationStatus: "Berbahaya",
        },
      },
    });
    expect(summary).toEqual({
      module: "web_security",
      target: "Cek Massal (3 indikator)",
      indicator: null,
      verdict: "malicious",
      severity: "high",
      title: "Cek Massal 3 indikator (1 berbahaya)",
    });
  });
});

describe("feature routes, grouping, and 10-per-page pagination", () => {
  it("maps every feature module to its workspace deep-link with ?scan=", () => {
    expect(featureWorkspacePath("identity_osint")).toBe("/dashboard/modules/osint");
    expect(featureWorkspacePath("osint_phishing")).toBe("/dashboard/modules/phishing");
    expect(featureWorkspacePath("qr_phishing")).toBe("/dashboard/qr-phising");
    expect(featureWorkspacePath("malware_scan")).toBe("/dashboard/modules/malware-scan");
    expect(featureWorkspacePath("web_security")).toBe("/dashboard/modules/web-security");
    expect(featureWorkspacePath("os_hardening")).toBe("/dashboard/modules/os-hardening");
    expect(featureWorkspacePath("data_breach")).toBe("/dashboard/modules/data-breach");
    expect(scanDetailHref("qr_phishing", JOB_ID)).toBe(`/dashboard/qr-phising?scan=${JOB_ID}`);
  });

  it("groups rows by feature in canonical order and paginates 10 rows per page", () => {
    const rows = [
      ...Array.from({ length: 12 }, (_, i) => ({
        id: `m-${i}`,
        summary: { module: "malware_scan" as const },
      })),
      { id: "db-1", summary: { module: "data_breach" as const } },
      { id: "id-1", summary: { module: "identity_osint" as const } },
    ];

    const groups = groupRowsByFeature(rows);
    expect(groups.map((g) => [g.module, g.rows.length])).toEqual([
      ["identity_osint", 1],
      ["malware_scan", 12],
      ["data_breach", 1],
    ]);

    expect(FEATURE_HISTORY_PAGE_SIZE).toBe(10);
    const malwareRows = groups[1]!.rows;
    const page1 = paginateSlice(malwareRows, 1);
    expect(page1.items).toHaveLength(10);
    expect(page1.totalPages).toBe(2);
    expect(page1.startIndex).toBe(1);
    expect(page1.endIndex).toBe(10);

    const page2 = paginateSlice(malwareRows, 2);
    expect(page2.items).toHaveLength(2);
    expect(page2.startIndex).toBe(11);
    expect(page2.endIndex).toBe(12);

    // Clamping when rows are deleted from the last page
    const clamped = paginateSlice(malwareRows.slice(0, 10), 2);
    expect(clamped.page).toBe(1);
    expect(clamped.items).toHaveLength(10);
  });
});

describe("GET /api/modules/jobs/[id]", () => {
  const getOne = (id: string) =>
    GET(new Request(`http://localhost/api/modules/jobs/${id}`), {
      params: Promise.resolve({ id }),
    });

  it("rejects unauthenticated requests and invalid UUIDs", async () => {
    mocks.auth.mockResolvedValueOnce({ status: "unauthenticated" });
    expect((await getOne(JOB_ID)).status).toBe(401);
    expect((await getOne("not-a-uuid")).status).toBe(404);
  });

  it("returns own scan with full result and summary, but hides another analyst's scan", async () => {
    const own = await getOne(JOB_ID);
    expect(own.status).toBe(200);
    const body = await own.json();
    expect(body.data).toMatchObject({
      id: JOB_ID,
      summary: { module: "identity_osint", target: "johndoe" },
    });
    expect(body.data.result.identityReport.target).toBe("johndoe");

    mocks.auth.mockResolvedValueOnce({
      status: "authenticated",
      session: { userId: "analyst-2", role: "soc_analyst" },
    });
    expect((await getOne(JOB_ID)).status).toBe(404);

    mocks.auth.mockResolvedValueOnce({
      status: "authenticated",
      session: { userId: "admin-1", role: "admin" },
    });
    expect((await getOne(JOB_ID)).status).toBe(200);
  });
});

describe("FeatureHistorySection table rendering, pagination, delete button, and deep-links", () => {
  const makeRow = (index: number): HistoryRow => ({
    id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    created_at: "2026-12-06T07:00:00.000Z",
    completed_at: "2026-12-06T07:00:05.000Z",
    caseId: null,
    caseCode: null,
    summary: {
      module: "malware_scan",
      target: `berkas-${index}.exe`,
      indicator: "a".repeat(64),
      verdict: "suspicious",
      severity: "medium",
      title: `Berkas berkas-${index}.exe`,
    },
  });

  it("renders 10 rows on page 1 with page 2 navigation, deep-link hrefs, and delete actions", () => {
    const rows = Array.from({ length: 14 }, (_, idx) => makeRow(idx + 1));
    const html = renderToStaticMarkup(
      React.createElement(FeatureHistorySection, {
        module: "malware_scan",
        rows,
        page: 1,
        onPageChange: () => {},
        filingId: null,
        onFileAsCase: () => {},
        onDeleted: () => {},
      }),
    );

    expect(html).toContain("Menampilkan 1-10 dari 14 riwayat");
    expect(html).toContain("Halaman 1 dari 2");
    expect(html).toContain("Berkas berkas-1.exe");
    expect(html).toContain("Berkas berkas-10.exe");
    expect(html).not.toContain("Berkas berkas-11.exe");
    expect(html).toContain(
      'href="/dashboard/modules/malware-scan?scan=00000000-0000-4000-8000-000000000001"',
    );
    expect(html).toContain("Hapus");
    expect(html).toContain('aria-label="Halaman 2 untuk Malware"');
  });

  it("renders remaining rows on page 2 and validates buildPageTokens & readScanIdFromSearch", () => {
    const rows = Array.from({ length: 14 }, (_, idx) => makeRow(idx + 1));
    const htmlPage2 = renderToStaticMarkup(
      React.createElement(FeatureHistorySection, {
        module: "malware_scan",
        rows,
        page: 2,
        onPageChange: () => {},
        filingId: null,
        onFileAsCase: () => {},
        onDeleted: () => {},
      }),
    );

    expect(htmlPage2).toContain("Menampilkan 11-14 dari 14 riwayat");
    expect(htmlPage2).toContain("Berkas berkas-11.exe");
    expect(htmlPage2).toContain("Berkas berkas-14.exe");
    expect(htmlPage2).not.toContain("Berkas berkas-10.exe");

    expect(buildPageTokens(1, 3)).toEqual([1, 2, 3]);
    expect(buildPageTokens(6, 12)).toEqual([1, "ellipsis", 5, 6, 7, "ellipsis", 12]);
    expect(readScanIdFromSearch(`?scan=${JOB_ID}`)).toBe(JOB_ID);
    expect(readScanIdFromSearch("?scan=not-valid")).toBeNull();
  });
});
