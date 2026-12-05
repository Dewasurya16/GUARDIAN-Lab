import { SEVERITIES, SEVERITY_LABEL, SOURCE_LABEL, STATUS_LABEL, type BreachFinding, type BreachReport, type Severity } from "./types";

/** What the printable report (/report/data-breach) shows, built from a BreachReport. Pure, so it can be tested. */

export const MAX_PRINTED_FINDINGS = 1000;

export interface BreachReportView {
  header: { title: string; number: string; domain: string; printedAt: string; searchedAt: string; analyst: string; classification: string; demo: boolean };
  summary: { severity: Severity; label: string; count: number }[];
  conclusion: string;
  complete: boolean;
  aggregateOnly: boolean;
  actionPlan: { group: string; items: string[] }[];
  findings: BreachFinding[];
  omitted: number;
  sources: { label: string; status: string; message: string; records: number | null }[];
  limits: string[];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function isBreachReport(value: unknown): value is BreachReport {
  return isObject(value) && typeof value.id === "string" && typeof value.domain === "string"
    && Array.isArray(value.findings) && Array.isArray(value.sources) && isObject(value.counts);
}

// dateStyle/timeStyle cannot be combined with timeZoneName, so the parts are named one by one.
const stamp = (date: Date) => date.toLocaleString("id-ID", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short" });

const actionsFor = (findings: BreachFinding[], severity: Severity) => [...new Set(findings.filter(f => f.severity === severity).flatMap(f => f.actions))];

/**
 * What the workspace hands to the printable page: only the findings that get printed, plus the total and each
 * severity's actions over all findings. A capped search can hold 10,000 findings, too large for sessionStorage.
 */
export function reportForPrint(report: BreachReport): BreachReport {
  return {
    ...report,
    findings: report.findings.slice(0, MAX_PRINTED_FINDINGS),
    totalFindings: report.totalFindings ?? report.findings.length,
    severityActions: report.severityActions ?? Object.fromEntries(SEVERITIES.map(s => [s, actionsFor(report.findings, s)])),
  };
}

export function buildBreachReportView(report: BreachReport, analyst: string, now: Date = new Date()): BreachReportView {
  const searched = new Date(report.searchedAt);
  const aggregateOnly = report.sources.some(s => s.id === "lunar_infostealer");
  const total = report.totalFindings ?? report.findings.length;
  const actionPlan = [{ group: "Tindakan umum", items: report.generalActions }];
  for (const severity of SEVERITIES) {
    const items = report.severityActions?.[severity] ?? actionsFor(report.findings, severity);
    if (items.length) actionPlan.push({ group: `Akun tingkat ${SEVERITY_LABEL[severity]} (${report.counts[severity]} akun)`, items });
  }
  const limits = aggregateOnly ? [
    "Lunar menyediakan agregat kejadian infostealer, bukan jumlah akun unik atau daftar kredensial.",
    "Cakupan Lunar adalah 12 bulan terakhir; tidak adanya temuan tidak membuktikan domain aman.",
  ] : [
    "Kata sandi disamarkan sejak di server; alamat, tanggal lahir, NIK, IP, dan data lain hanya disebut jenisnya.",
    "Data berasal dari kumpulan kebocoran pihak ketiga (OsintCat); keberadaan akun di sini tidak berarti akun masih aktif atau kata sandinya masih berlaku.",
  ];
  if (report.capped) limits.push("Hasil dibatasi 5.000 catatan per sumber; catatan sesudahnya tidak diperiksa, dan pencarian ulang memberi 5.000 catatan yang sama.");
  if (!report.complete) limits.push("Hasil belum lengkap karena ada sumber yang gagal, catatan yang tidak terbaca, atau hasil yang dibatasi. Jangan simpulkan domain ini aman.");
  if (total > MAX_PRINTED_FINDINGS) limits.push(`Daftar temuan dicetak ${MAX_PRINTED_FINDINGS} akun pertama (urut tingkat bahaya).`);
  return {
    header: {
      title: "Laporan Temuan Kebocoran Data", number: report.id, domain: report.domain, analyst,
      printedAt: stamp(now), searchedAt: Number.isNaN(searched.getTime()) ? "—" : stamp(searched),
      classification: "RAHASIA — penggunaan internal", demo: report.demo,
    },
    summary: aggregateOnly ? [] : SEVERITIES.map(severity => ({ severity, label: SEVERITY_LABEL[severity], count: report.counts[severity] ?? 0 })),
    conclusion: report.conclusion,
    complete: report.complete,
    aggregateOnly,
    actionPlan,
    findings: report.findings.slice(0, MAX_PRINTED_FINDINGS),
    omitted: Math.max(0, total - Math.min(report.findings.length, MAX_PRINTED_FINDINGS)),
    sources: report.sources.map(s => ({ label: SOURCE_LABEL[s.id] ?? s.id, status: STATUS_LABEL[s.status] ?? s.status, message: s.message,
      records: s.id === "lunar_infostealer" && s.status !== "berhasil" && s.status !== "tidak_ada_hasil" ? null : s.records })),
    limits,
  };
}
