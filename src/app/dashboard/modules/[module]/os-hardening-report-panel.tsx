"use client";

import { useState } from "react";
import Link from "next/link";
import { ButtonSpinner } from "@/components/ui/state-views";
import type {
  CisControlFinding,
  ControlStatus,
  OsHardeningReport,
} from "@/features/os-hardening/types";
import type { AiScanSummary } from "@/lib/ai/scan-summarizer";
import { downloadOsHardeningOfficialPdf } from "@/lib/reports/official-pdf";

export interface HostTelemetryPreview {
  hostname: string;
  osVersion: string;
  platform: string;
  arch: string;
  cpuCount: number;
  totalMemoryGb: number;
  uptimeHours: number;
  collectedAt: string;
  collectorEngine?: string;
  rawSnapshot: string;
}

interface OsHardeningReportPanelProps {
  report: OsHardeningReport;
  aiSummary: AiScanSummary | null;
  hostTelemetry?: HostTelemetryPreview | null;
  rawSnapshot?: string | null;
  scanSourceLabel: string;
  previousScore?: number | null;
  incidentId?: string;
  jobId?: string;
}

type ResultTab = "glance" | "controls" | "remediation" | "forensics";

interface HitlSubmittedState {
  approvalId: string;
  incidentId: string;
  targetResource: string;
}

interface HealthDomainCard {
  id: string;
  title: string;
  status: "pass" | "warn" | "fail";
  statusText: string;
  summary: string;
  controlIds: string[];
}

function downloadTextFile(
  filename: string,
  content: string,
  mime = "text/plain;charset=utf-8",
) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function deriveDomainStatus(controls: CisControlFinding[]): "pass" | "warn" | "fail" {
  if (controls.some((c) => c.status === "fail")) return "fail";
  if (controls.some((c) => c.status === "warn")) return "warn";
  return "pass";
}

function buildHealthDomainCards(report: OsHardeningReport): HealthDomainCard[] {
  const byIds = (ids: string[]) =>
    report.controls.filter((c) => ids.includes(c.controlId));

  if (report.osFamily === "windows") {
    const groups: Array<{ id: string; title: string; ids: string[]; okText: string }> = [
      {
        id: "av",
        title: "Proteksi Virus & Malware",
        ids: ["CIS-WIN-18.9.47"],
        okText: "Microsoft Defender Real-Time aktif melindungi perangkat.",
      },
      {
        id: "net",
        title: "Firewall & Perlindungan Jaringan",
        ids: ["CIS-WIN-9.1.1", "CIS-WIN-18.3.1", "CIS-WIN-18.5.4"],
        okText: "Firewall 3 profil aktif, SMBv1 dan LLMNR aman.",
      },
      {
        id: "app",
        title: "Kontrol Aplikasi & Browser",
        ids: ["CIS-WIN-18.9.47.2"],
        okText: "Blokir aplikasi tidak diinginkan (PUA) aktif.",
      },
      {
        id: "core",
        title: "Keamanan Inti Perangkat",
        ids: ["CIS-WIN-18.8.5", "CIS-WIN-2.3.17"],
        okText: "Memory Integrity (HVCI) dan UAC aktif.",
      },
      {
        id: "account",
        title: "Enkripsi Data & Akses Akun",
        ids: ["CIS-WIN-18.9.10", "CIS-WIN-1.1.4", "CIS-WIN-2.3.1.1", "CIS-WIN-18.9.65"],
        okText: "BitLocker, kebijakan kata sandi, Guest, dan RDP aman.",
      },
      {
        id: "audit",
        title: "Audit Logging & Kerentanan CVE",
        ids: ["CIS-WIN-18.9.95"],
        okText: "PowerShell Logging aktif dan tidak ada temuan CVE paket.",
      },
    ];

    return groups.map((g) => {
      const matched = byIds(g.ids);
      let status = deriveDomainStatus(matched);
      if (g.id === "audit" && report.cveFindings.length > 0) {
        status = "fail";
      }
      const firstIssue = matched.find((c) => c.status === "fail") ?? matched.find((c) => c.status === "warn");
      const summary =
        g.id === "audit" && report.cveFindings.length > 0
          ? `Ditemukan ${report.cveFindings.length} kerentanan CVE dari OSV.dev.`
          : firstIssue
            ? firstIssue.evidence
            : g.okText;

      return {
        id: g.id,
        title: g.title,
        status,
        statusText:
          status === "pass"
            ? "Aman"
            : status === "warn"
              ? "Perlu Dicek"
              : "Tindakan Diperlukan",
        summary,
        controlIds: g.ids,
      };
    });
  }

  // Linux 6-Domain Grouping
  const linuxGroups: Array<{ id: string; title: string; ids: string[]; okText: string }> = [
    {
      id: "ssh-auth",
      title: "Akses Remote SSH",
      ids: ["CIS-LNX-5.2.10", "CIS-LNX-5.2.11", "CIS-LNX-5.2.14"],
      okText: "Login root & password SSH nonaktif (kunci SSH aktif).",
    },
    {
      id: "ssh-session",
      title: "Batas Sesi & X11 SSH",
      ids: ["CIS-LNX-5.2.7", "CIS-LNX-5.2.6", "CIS-LNX-5.2.20"],
      okText: "MaxAuthTries, idle timeout, dan X11Forwarding aman.",
    },
    {
      id: "firewall",
      title: "Firewall & Layanan Jaringan",
      ids: ["CIS-LNX-3.5.1", "CIS-LNX-2.3.1"],
      okText: "Host firewall aktif dan nol layanan cleartext legacy.",
    },
    {
      id: "kernel",
      title: "Pertahanan Kernel & Memori",
      ids: ["CIS-LNX-3.1.1", "CIS-LNX-3.2.8", "CIS-LNX-3.2.2", "CIS-LNX-1.5.2"],
      okText: "ASLR, SYN Cookies, anti-redirect, dan ip_forward aman.",
    },
    {
      id: "auth",
      title: "Kebijakan Kata Sandi Lokal",
      ids: ["CIS-LNX-5.4.1.1"],
      okText: "Rotasi kata sandi lokal sesuai standar <= 90 hari.",
    },
    {
      id: "audit",
      title: "Audit Logging & CVE Paket",
      ids: ["CIS-LNX-5.2.4", "CIS-LNX-1.5.5"],
      okText: "Audit SSH & proteksi dmesg aktif, nol temuan CVE.",
    },
  ];

  return linuxGroups.map((g) => {
    const matched = byIds(g.ids);
    let status = deriveDomainStatus(matched);
    if (g.id === "audit" && report.cveFindings.length > 0) {
      status = "fail";
    }
    const firstIssue =
      matched.find((c) => c.status === "fail") ?? matched.find((c) => c.status === "warn");
    const summary =
      g.id === "audit" && report.cveFindings.length > 0
        ? `Ditemukan ${report.cveFindings.length} CVE nyata di OSV.dev.`
        : firstIssue
          ? firstIssue.evidence
          : g.okText;

    return {
      id: g.id,
      title: g.title,
      status,
      statusText:
        status === "pass"
          ? "Aman"
          : status === "warn"
            ? "Perlu Dicek"
            : "Tindakan Diperlukan",
      summary,
      controlIds: g.ids,
    };
  });
}

function buildExecutiveMarkdownReport(
  report: OsHardeningReport,
  aiSummary: AiScanSummary | null,
  scanSourceLabel: string,
): string {
  const lines = [
    `# Laporan Audit Keamanan OS (GUARDIANS)`,
    ``,
    `- **Sumber Pemeriksaan**: ${scanSourceLabel}`,
    `- **Perangkat / Hostname**: \`${report.hostname}\``,
    `- **Profil Aset**: ${report.assetProfile === "workstation" ? "Komputer / Laptop Pegawai" : "Server Layanan Instansi"}`,
    `- **Sistem Operasi**: ${report.osVersion} (${report.osFamily.toUpperCase()})`,
    `- **Skor Kepatuhan CIS**: **${report.complianceScore}/100**`,
    `- **Proyeksi Setelah Perbaikan (HITL)**: **${report.executiveBrief.projectedScoreAfterHardening}/100** (+${report.executiveBrief.scoreGain} poin)`,
    `- **Status Kesiapan**: **${report.executiveBrief.readinessLabel}**`,
    `- **Ringkasan**: Patuh ${report.passedCount} | Perlu Cek ${report.warnCount} | Gagal ${report.failedCount}`,
    ``,
    `## Ringkasan Pimpinan`,
    report.executiveBrief.headline,
    ``,
  ];

  if (aiSummary?.summary) {
    lines.push(`## Catatan AI SOC (${aiSummary.provider} / ${aiSummary.modelName})`);
    lines.push(aiSummary.summary);
    lines.push(``);
  }

  lines.push(`## Keselarasan Standar Keamanan`);
  for (const std of report.executiveBrief.standardsCoverage) {
    lines.push(`- **${std.standard}**: ${std.passed}/${std.total} kontrol patuh (${std.percent}%)`);
  }
  lines.push(``);

  lines.push(`## Detail Pemeriksaan (${report.controls.length} Kontrol)`);
  for (const ctrl of report.controls) {
    lines.push(`- [${ctrl.status.toUpperCase()}] **${ctrl.controlId}**: ${ctrl.title}`);
    lines.push(`  - Hasil Nyata: ${ctrl.evidence}`);
    if (ctrl.status !== "pass") {
      lines.push(`  - Saran Perbaikan: ${ctrl.remediation}`);
    }
  }

  if (report.cveFindings.length > 0) {
    lines.push(``);
    lines.push(`## Temuan CVE Paket (OSV.dev)`);
    for (const cve of report.cveFindings) {
      lines.push(
        `- **${cve.vulnId}** (${cve.aliases.join(", ") || "OSV"}) pada \`${cve.packageName}@${cve.version}\`: ${cve.summary}`,
      );
    }
  }

  return lines.join("\n");
}

function StatusGlyph({ status }: { status: "pass" | "warn" | "fail" }) {
  if (status === "pass") {
    return (
      <span
        aria-hidden="true"
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400"
      >
        <svg viewBox="0 0 20 20" fill="currentColor" className="h-5 w-5">
          <path
            fillRule="evenodd"
            d="M16.704 5.29a1 1 0 0 1 .006 1.414l-7.25 7.3a1 1 0 0 1-1.42-.004L3.29 9.21a1 1 0 1 1 1.42-1.408l4.042 4.076 6.538-6.582a1 1 0 0 1 1.414-.006Z"
            clipRule="evenodd"
          />
        </svg>
      </span>
    );
  }
  if (status === "warn") {
    return (
      <span
        aria-hidden="true"
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-amber-400"
      >
        <svg viewBox="0 0 20 20" fill="currentColor" className="h-5 w-5">
          <path
            fillRule="evenodd"
            d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495ZM10 6a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 10 6Zm0 8a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"
            clipRule="evenodd"
          />
        </svg>
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-500/20 text-rose-400"
    >
      <svg viewBox="0 0 20 20" fill="currentColor" className="h-5 w-5">
        <path
          fillRule="evenodd"
          d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM8.28 7.22a.75.75 0 0 0-1.06 1.06L8.94 10l-1.72 1.72a.75.75 0 1 0 1.06 1.06L10 11.06l1.72 1.72a.75.75 0 1 0 1.06-1.06L11.06 10l1.72-1.72a.75.75 0 0 0-1.06-1.06L10 8.94 8.28 7.22Z"
          clipRule="evenodd"
        />
      </svg>
    </span>
  );
}

function ComplianceGauge({
  score,
  readinessStatus,
}: {
  score: number;
  readinessStatus: OsHardeningReport["executiveBrief"]["readinessStatus"];
}) {
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const strokeDashoffset = circumference - (clamped / 100) * circumference;

  const strokeColor =
    readinessStatus === "siap_operasi"
      ? "var(--status-safe-text)"
      : readinessStatus === "perlu_perbaikan"
        ? "var(--status-warn-text)"
        : "var(--status-danger-solid-bg)";

  return (
    <div className="relative inline-flex h-28 w-28 shrink-0 items-center justify-center">
      <svg viewBox="0 0 108 108" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle
          cx="54"
          cy="54"
          r={radius}
          fill="none"
          stroke="var(--border-hairline)"
          strokeWidth="9"
        />
        <circle
          cx="54"
          cy="54"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          style={{ transition: "stroke-dashoffset 600ms ease-out" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-mono-data text-2xl font-black text-white tabular-nums">
          {clamped}
        </span>
        <span className="font-mono-data text-[9px] font-semibold tracking-wider text-slate-400 uppercase">
          dari 100
        </span>
      </div>
    </div>
  );
}

export function OsHardeningReportPanel({
  report,
  aiSummary,
  hostTelemetry,
  rawSnapshot,
  scanSourceLabel,
  previousScore = null,
  incidentId,
  jobId,
}: OsHardeningReportPanelProps) {
  const [activeTab, setActiveTab] = useState<ResultTab>("glance");
  const [statusFilter, setStatusFilter] = useState<"all" | ControlStatus>("all");
  const [domainFilterIds, setDomainFilterIds] = useState<string[] | null>(null);
  const [copiedScript, setCopiedScript] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [submittingHitl, setSubmittingHitl] = useState(false);
  const [hitlError, setHitlError] = useState<string | null>(null);
  const [hitlResult, setHitlResult] = useState<HitlSubmittedState | null>(null);

  const healthCards = buildHealthDomainCards(report);

  const filteredControls = report.controls.filter((ctrl) => {
    if (domainFilterIds && !domainFilterIds.includes(ctrl.controlId)) return false;
    if (statusFilter !== "all" && ctrl.status !== statusFilter) return false;
    return true;
  });

  const readinessBadgeClass =
    report.executiveBrief.readinessStatus === "siap_operasi"
      ? "border-emerald-500/45 bg-emerald-950/70 text-emerald-200"
      : report.executiveBrief.readinessStatus === "perlu_perbaikan"
        ? "border-amber-500/45 bg-amber-950/70 text-amber-200"
        : "border-rose-500/45 bg-rose-950/70 text-rose-200";

  const snapshotProof = hostTelemetry?.rawSnapshot ?? rawSnapshot ?? null;

  async function handleCopyScript() {
    try {
      await navigator.clipboard.writeText(report.remediationScript.content);
      setCopiedScript(true);
      window.setTimeout(() => setCopiedScript(false), 2000);
    } catch {
      // Clipboard API may be unavailable on non-HTTPS origins.
    }
  }

  async function handleRequestHitlApproval() {
    setHitlError(null);
    setSubmittingHitl(true);

    const pendingControls = report.controls
      .filter((c) => c.status !== "pass")
      .map((c) => c.controlId);

    try {
      const res = await fetch("/api/approvals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...(incidentId ? { incidentId } : {}),
          actionType: "os_hardening_remediation",
          targetResource: report.hostname,
          riskLevel: report.riskLevel,
          actionSummary: `Persetujuan penerapan perbaikan OS Hardening pada ${report.hostname} (${report.osVersion}) untuk ${pendingControls.length} kontrol (${pendingControls
            .slice(0, 6)
            .join(", ")}). Proyeksi skor: ${report.complianceScore} -> ${
            report.executiveBrief.projectedScoreAfterHardening
          }/100.`,
          payload: {
            jobId: jobId ?? null,
            osFamily: report.osFamily,
            assetProfile: report.assetProfile,
            osVersion: report.osVersion,
            currentScore: report.complianceScore,
            projectedScore: report.executiveBrief.projectedScoreAfterHardening,
            controlIds: pendingControls,
            remediationFileName: report.remediationScript.fileName,
          },
        }),
      });

      const body = (await res.json()) as {
        data?: { id: string; incidentId: string; targetResource: string };
        error?: { message?: string };
      };

      if (!res.ok || !body.data) {
        setHitlError(body.error?.message ?? "Gagal mengajukan persetujuan HITL.");
        return;
      }

      setHitlResult({
        approvalId: body.data.id,
        incidentId: body.data.incidentId,
        targetResource: body.data.targetResource,
      });
    } catch {
      setHitlError("Koneksi ke server persetujuan HITL terputus.");
    } finally {
      setSubmittingHitl(false);
    }
  }

  return (
    <section
      aria-label="Hasil Audit OS Hardening"
      className="overflow-hidden rounded-xl border border-slate-800 bg-[#0b1220]/95"
    >
      {/* Top Executive Score Strip */}
      <div className="flex flex-wrap items-center justify-between gap-5 border-b border-slate-800 p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-5">
          <ComplianceGauge
            score={report.complianceScore}
            readinessStatus={report.executiveBrief.readinessStatus}
          />

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`font-mono-data rounded border px-2.5 py-0.5 text-[11px] font-bold uppercase ${readinessBadgeClass}`}
              >
                {report.executiveBrief.readinessLabel}
              </span>
              <span className="font-mono-data rounded border border-teal-500/40 bg-teal-950/60 px-2.5 py-0.5 text-[11px] font-semibold text-teal-200">
                {scanSourceLabel}
              </span>
              {typeof previousScore === "number" &&
              previousScore !== report.complianceScore ? (
                <span
                  className={`font-mono-data rounded border px-2.5 py-0.5 text-[11px] font-bold ${
                    report.complianceScore > previousScore
                      ? "border-emerald-500/45 bg-emerald-950/70 text-emerald-300"
                      : "border-amber-500/45 bg-amber-950/70 text-amber-300"
                  }`}
                >
                  {report.complianceScore > previousScore
                    ? `Naik +${report.complianceScore - previousScore} poin dari scan sebelumnya`
                    : `Turun ${report.complianceScore - previousScore} poin dari scan sebelumnya`}
                </span>
              ) : null}
            </div>

            <h2 className="text-xl font-bold text-white sm:text-2xl">{report.hostname}</h2>
            <p className="text-xs text-slate-300">
              {report.osVersion} &bull;{" "}
              {report.assetProfile === "workstation"
                ? "Komputer / Laptop Pegawai"
                : "Server Layanan Instansi"}
            </p>

            {hostTelemetry ? (
              <p className="font-mono-data text-[11px] text-slate-400">
                {hostTelemetry.collectorEngine ?? "Scanner Native"} &bull;{" "}
                {hostTelemetry.cpuCount} CPU &bull; {hostTelemetry.totalMemoryGb} GB RAM &bull;
                Uptime {hostTelemetry.uptimeHours} jam
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex flex-col items-start gap-3 sm:items-end">
          <div className="font-mono-data flex items-center gap-2 text-xs font-bold">
            <span className="rounded-md bg-emerald-950 px-2.5 py-1 text-emerald-300">
              Patuh: {report.passedCount}
            </span>
            <span className="rounded-md bg-amber-950 px-2.5 py-1 text-amber-300">
              Perlu Cek: {report.warnCount}
            </span>
            <span className="rounded-md bg-rose-950 px-2.5 py-1 text-rose-300">
              Gagal: {report.failedCount}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  `laporan-keamanan-${report.hostname}.md`,
                  buildExecutiveMarkdownReport(report, aiSummary, scanSourceLabel),
                  "text/markdown;charset=utf-8",
                )
              }
              className="inline-flex min-h-11 items-center rounded-md border border-slate-700 bg-[#060b16] px-3.5 text-xs font-semibold text-slate-200 transition hover:border-teal-400"
            >
              Unduh Laporan (.md)
            </button>
            <button
              type="button"
              disabled={exportingPdf}
              onClick={async () => {
                setExportingPdf(true);
                try {
                  await downloadOsHardeningOfficialPdf({
                    report,
                    aiSummary,
                    scanSourceLabel,
                  });
                } finally {
                  setExportingPdf(false);
                }
              }}
              className="inline-flex min-h-11 items-center gap-2 rounded-md border border-sky-400/50 bg-sky-950/60 px-3.5 text-xs font-bold text-sky-200 transition hover:bg-sky-950/90 disabled:opacity-60"
            >
              {exportingPdf ? <ButtonSpinner /> : null}
              <span>{exportingPdf ? "Menyusun PDF..." : "Unduh PDF Resmi"}</span>
            </button>
          </div>
        </div>
      </div>

      {/* 4 Clean Result Tabs */}
      <div
        role="tablist"
        aria-label="Bagian laporan audit OS Hardening"
        className="flex flex-wrap gap-1 border-b border-slate-800 bg-[#060b16] px-4 py-2 sm:px-6"
      >
        {(
          [
            { id: "glance", label: "1. Kesehatan Sekilas (Pimpinan & Pegawai)" },
            { id: "controls", label: `2. Detail Kontrol (${report.controls.length})` },
            {
              id: "remediation",
              label: `3. Perbaikan & Persetujuan HITL (${report.remediationScript.controlCount})`,
            },
            {
              id: "forensics",
              label: `4. Forensik Host (DFIR)${
                report.hostForensics
                  ? report.hostForensics.suspiciousCount > 0
                    ? ` (${report.hostForensics.suspiciousCount} Curiga)`
                    : " (Aman)"
                  : ""
              }`,
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => {
              setActiveTab(tab.id);
              if (tab.id !== "controls") setDomainFilterIds(null);
            }}
            className={`min-h-11 rounded-md px-4 text-xs font-bold transition ${
              activeTab === tab.id
                ? "bg-teal-500 text-slate-950"
                : "text-slate-300 hover:bg-slate-800 hover:text-white"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="p-5 sm:p-6">
        {/* TAB 1: SECURITY AT A GLANCE (6 VISUAL HEALTH CARDS + EXECUTIVE BRIEF) */}
        {activeTab === "glance" ? (
          <div className="space-y-6">
            {report.hostForensics ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-500/35 bg-sky-950/30 px-4 py-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-data rounded bg-sky-950 px-2 py-0.5 text-[10px] font-bold text-sky-300 uppercase">
                      Forensik Host (DFIR) Aktif
                    </span>
                    <span className="font-mono-data text-[11px] text-slate-300">
                      ID Bukti: {report.hostForensics.evidenceId}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-300">
                    {report.hostForensics.startupEntries.length} entri autostart,{" "}
                    {report.hostForensics.localAdmins.length > 0
                      ? `${report.hostForensics.localAdmins.length} akun Admin lokal, `
                      : ""}
                    {report.hostForensics.establishedConnections.length} koneksi luar aktif
                    {report.hostForensics.suspiciousCount > 0
                      ? ` • Ditemukan ${report.hostForensics.suspiciousCount} indikasi mencurigakan.`
                      : " • Tidak ada indikasi persistence atau koneksi C2 mencurigakan."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab("forensics")}
                  className="font-mono-data inline-flex min-h-10 items-center rounded-lg border border-sky-400/50 bg-sky-950/60 px-3 text-xs font-bold text-sky-200 transition hover:bg-sky-950/90"
                >
                  Buka Tab Forensik Host &rarr;
                </button>
              </div>
            ) : null}

            <div>
              <p className="text-xs font-semibold text-slate-400">
                Klik kartu mana saja untuk melihat detail teknis dan cara perbaikannya:
              </p>
              <div className="mt-3 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                {healthCards.map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => {
                      setDomainFilterIds(card.controlIds);
                      setStatusFilter("all");
                      setActiveTab("controls");
                    }}
                    className="group flex flex-col justify-between rounded-xl border border-slate-800 bg-[#060b16] p-4 text-left transition hover:border-teal-400/70"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <StatusGlyph status={card.status} />
                      <span
                        className={`font-mono-data rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                          card.status === "pass"
                            ? "bg-emerald-950 text-emerald-300"
                            : card.status === "warn"
                              ? "bg-amber-950 text-amber-300"
                              : "bg-rose-950 text-rose-300"
                        }`}
                      >
                        {card.statusText}
                      </span>
                    </div>

                    <div className="mt-3">
                      <h3 className="text-sm font-bold text-white group-hover:text-teal-300">
                        {card.title}
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-slate-400">
                        {card.summary}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Executive Projection & AI Brief Row */}
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-4 rounded-lg border border-slate-800 bg-[#060b16] p-5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold tracking-wider text-teal-300 uppercase">
                    Proyeksi Skor &amp; Standar Audit
                  </h3>
                  {report.executiveBrief.scoreGain > 0 ? (
                    <span className="font-mono-data rounded bg-emerald-950 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                      +{report.executiveBrief.scoreGain} poin jika diperbaiki
                    </span>
                  ) : null}
                </div>

                <div className="space-y-2.5">
                  <div>
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-300">Skor Saat Ini</span>
                      <span className="font-mono-data font-bold text-white">
                        {report.complianceScore}/100
                      </span>
                    </div>
                    <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full ${
                          report.complianceScore >= 80
                            ? "bg-emerald-500"
                            : report.complianceScore >= 50
                              ? "bg-amber-500"
                              : "bg-rose-500"
                        }`}
                        style={{ width: `${Math.max(4, report.complianceScore)}%` }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-xs">
                      <span className="text-teal-300">Target Setelah Hardening</span>
                      <span className="font-mono-data font-bold text-emerald-300">
                        {report.executiveBrief.projectedScoreAfterHardening}/100
                      </span>
                    </div>
                    <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full bg-emerald-500"
                        style={{
                          width: `${Math.max(
                            4,
                            report.executiveBrief.projectedScoreAfterHardening,
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 border-t border-slate-800 pt-3 text-center">
                  {report.executiveBrief.standardsCoverage.map((std) => (
                    <div key={std.standard} className="rounded bg-[#0b1220] p-2">
                      <p className="font-mono-data text-sm font-black text-sky-300">
                        {std.percent}%
                      </p>
                      <p className="mt-0.5 text-[10px] font-semibold text-slate-400">
                        {std.standard.replace("ISO/IEC 27001:2022 A.8", "ISO 27001")}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-col justify-between space-y-4 rounded-lg border border-teal-500/35 bg-[#071521] p-5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold tracking-wider text-teal-300 uppercase">
                      Ringkasan Eksekutif AI SOC
                    </h3>
                    {aiSummary ? (
                      <span className="font-mono-data text-[10px] text-slate-400">
                        {aiSummary.provider}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-200">
                    {aiSummary?.summary ?? report.executiveBrief.headline}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDomainFilterIds(null);
                      setStatusFilter("fail");
                      setActiveTab("controls");
                    }}
                    className="inline-flex min-h-11 items-center rounded-md border border-slate-700 bg-[#060b16] px-3.5 text-xs font-semibold text-slate-200 hover:border-teal-400"
                  >
                    Lihat Temuan Gagal ({report.failedCount})
                  </button>
                  {report.remediationScript.controlCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => setActiveTab("remediation")}
                      className="inline-flex min-h-11 items-center rounded-md bg-teal-500 px-4 text-xs font-bold text-slate-950 hover:bg-teal-400"
                    >
                      Perbaikan &amp; HITL &rarr;
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {/* TAB 2: DETAIL KONTROL */}
        {activeTab === "controls" ? (
          <div className="space-y-4">
            {/* Network Exposed TCP Ports Section */}
            <div className="rounded-lg border border-slate-800 bg-[#060b16] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono-data text-xs font-bold text-teal-300 uppercase">
                  Pemeriksaan Port Jaringan Terbuka (Non-Localhost)
                </p>
                <span className="font-mono-data text-[11px] text-slate-400">
                  {report.exposedPorts?.length ?? 0} port terekspos
                </span>
              </div>

              {report.exposedPorts && report.exposedPorts.length > 0 ? (
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {report.exposedPorts.map((ep) => (
                    <div
                      key={ep.port}
                      className="rounded border border-slate-800 bg-[#0b1220] p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono-data font-bold text-white">
                          TCP :{ep.port} &bull; {ep.service}
                        </span>
                        <span
                          className={`font-mono-data rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                            ep.risk === "critical" || ep.risk === "high"
                              ? "bg-rose-950 text-rose-300"
                              : ep.risk === "medium"
                                ? "bg-amber-950 text-amber-300"
                                : "bg-sky-950 text-sky-300"
                          }`}
                        >
                          {ep.risk}
                        </span>
                      </div>
                      <p className="mt-1 text-slate-400">{ep.recommendation}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-xs text-emerald-300">
                  Aman: Tidak ditemukan port layanan berisiko yang terbuka keluar ke jaringan LAN/Wi-Fi.
                </p>
              )}
            </div>

            {report.cveFindings.length > 0 ? (
              <div className="rounded-lg border border-rose-500/45 bg-rose-950/40 p-4">
                <p className="font-mono-data text-xs font-bold text-rose-300 uppercase">
                  Kerentanan Aplikasi Ditemukan di OSV.dev ({report.cveFindings.length})
                </p>
                <ul className="mt-2.5 space-y-2 text-xs">
                  {report.cveFindings.map((cve) => (
                    <li
                      key={`${cve.packageName}-${cve.vulnId}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded bg-[#060b16] p-3"
                    >
                      <div>
                        <p className="font-mono-data font-bold text-rose-200">
                          {cve.vulnId}{" "}
                          {cve.aliases.length > 0 ? `(${cve.aliases.join(", ")})` : ""} |{" "}
                          {cve.packageName}@{cve.version}
                        </p>
                        <p className="mt-0.5 text-slate-300">{cve.summary}</p>
                      </div>
                      {cve.referenceUrl ? (
                        <a
                          href={cve.referenceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="font-mono-data text-[11px] font-semibold text-teal-300 hover:underline"
                        >
                          Buka OSV &rarr;
                        </a>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { id: "all", label: `Semua (${report.controls.length})` },
                    { id: "fail", label: `Gagal (${report.failedCount})` },
                    { id: "warn", label: `Perlu Cek (${report.warnCount})` },
                    { id: "pass", label: `Patuh (${report.passedCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setDomainFilterIds(null);
                      setStatusFilter(tab.id);
                    }}
                    className={`min-h-11 rounded-md border px-3.5 text-xs font-bold transition ${
                      !domainFilterIds && statusFilter === tab.id
                        ? "border-teal-400 bg-teal-500/20 text-teal-200"
                        : "border-slate-800 bg-[#060b16] text-slate-400 hover:text-white"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {domainFilterIds ? (
                <button
                  type="button"
                  onClick={() => setDomainFilterIds(null)}
                  className="font-mono-data text-xs font-semibold text-teal-400 hover:underline"
                >
                  Tampilkan Semua Kontrol
                </button>
              ) : null}
            </div>

            {filteredControls.length === 0 ? (
              <p className="rounded-lg border border-slate-800 bg-[#060b16] p-6 text-center text-xs text-slate-400">
                Tidak ada kontrol pada filter yang dipilih.
              </p>
            ) : (
              <div className="divide-y divide-slate-800 rounded-lg border border-slate-800 bg-[#060b16]">
                {filteredControls.map((ctrl) => (
                  <article key={ctrl.controlId} className="space-y-1.5 p-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-bold text-white">
                        {ctrl.title}{" "}
                        <span className="font-mono-data ml-1 text-[11px] font-normal text-slate-400">
                          ({ctrl.controlId})
                        </span>
                      </p>
                      <span
                        className={`font-mono-data rounded px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                          ctrl.status === "pass"
                            ? "bg-emerald-950 text-emerald-300"
                            : ctrl.status === "warn"
                              ? "bg-amber-950 text-amber-300"
                              : "bg-rose-950 text-rose-300"
                        }`}
                      >
                        {ctrl.status === "pass"
                          ? "PATUH"
                          : ctrl.status === "warn"
                            ? "PERLU CEK"
                            : "GAGAL"}{" "}
                        &bull; {ctrl.severity}
                      </span>
                    </div>
                    <p className="font-mono-data text-slate-300">
                      Hasil Nyata: {ctrl.evidence}
                    </p>
                    {ctrl.status !== "pass" ? (
                      <>
                        <p className="text-slate-400">Dampak: {ctrl.businessImpact}</p>
                        <p className="text-teal-300">
                          Saran Perbaikan: {ctrl.remediation}
                        </p>
                      </>
                    ) : null}
                  </article>
                ))}
              </div>
            )}

            {snapshotProof ? (
              <details className="rounded-lg border border-slate-800 bg-[#060b16] p-4">
                <summary className="font-mono-data cursor-pointer text-xs font-semibold text-teal-300">
                  Lihat Data Mentah Asli dari Scanner (Bukti Verifikasi Tanpa Manipulasi)
                </summary>
                <pre className="font-mono-data mt-3 max-h-64 overflow-auto text-xs leading-relaxed text-slate-300">
                  {snapshotProof}
                </pre>
              </details>
            ) : null}
          </div>
        ) : null}

        {/* TAB 3: PERBAIKAN & PERSETUJUAN HITL */}
        {activeTab === "remediation" ? (
          <div className="space-y-5">
            <div className="rounded-lg border border-slate-800 bg-[#060b16] p-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="max-w-xl">
                  <p className="font-mono-data text-[11px] font-bold text-teal-400 uppercase">
                    Langkah 1: Persetujuan Pimpinan (HITL)
                  </p>
                  <h3 className="mt-1 text-base font-bold text-white">
                    Ajukan Izin Perbaikan Resmi ke Antrean Persetujuan
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    GUARDIANS tidak pernah mengubah konfigurasi komputer secara sepihak. Ajukan
                    permintaan persetujuan HITL terlebih dahulu agar seluruh tindakan tercatat
                    di Log Audit.
                  </p>
                </div>

                {report.remediationScript.controlCount > 0 ? (
                  <button
                    type="button"
                    disabled={submittingHitl || Boolean(hitlResult)}
                    onClick={handleRequestHitlApproval}
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-teal-500 px-5 text-xs font-bold text-slate-950 transition hover:bg-teal-400 disabled:opacity-60"
                  >
                    {submittingHitl ? <ButtonSpinner /> : null}
                    <span>
                      {hitlResult ? "Sudah Diajukan ke HITL" : "Ajukan Persetujuan HITL"}
                    </span>
                  </button>
                ) : (
                  <span className="rounded-md bg-emerald-950 px-3 py-2 text-xs font-bold text-emerald-300">
                    Perangkat Sudah Patuh
                  </span>
                )}
              </div>

              {hitlError ? (
                <p
                  role="alert"
                  className="mt-3 rounded-md border border-rose-500/45 bg-rose-950/50 px-3.5 py-2.5 text-xs text-rose-200"
                >
                  {hitlError}
                </p>
              ) : null}

              {hitlResult ? (
                <div
                  role="status"
                  className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/45 bg-emerald-950/50 p-4 text-xs"
                >
                  <div>
                    <p className="font-bold text-emerald-300">
                      Permintaan HITL Berhasil Masuk Antrean Pimpinan!
                    </p>
                    <p className="mt-0.5 text-emerald-200">
                      ID: <code className="font-mono-data">{hitlResult.approvalId}</code> untuk{" "}
                      <strong>{hitlResult.targetResource}</strong>.
                    </p>
                  </div>
                  <Link
                    href="/dashboard/approvals"
                    className="inline-flex min-h-11 items-center rounded-md bg-emerald-500 px-4 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                  >
                    Buka Antrean HITL &rarr;
                  </Link>
                </div>
              ) : null}
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#060b16] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-mono-data text-[11px] font-bold text-teal-400 uppercase">
                    Langkah 2: Skrip Perbaikan Otomatis ({report.remediationScript.controlCount}{" "}
                    Kontrol)
                  </p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Berkas{" "}
                    <code className="font-mono-data text-slate-200">
                      {report.remediationScript.fileName}
                    </code>{" "}
                    khusus menutup temuan yang gagal/perlu dicek.
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleCopyScript}
                    className="inline-flex min-h-11 items-center rounded-md border border-slate-700 bg-[#0b1220] px-3.5 text-xs font-semibold text-slate-200 hover:border-teal-400"
                  >
                    {copiedScript ? "Tersalin!" : "Salin Skrip"}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile(
                        report.remediationScript.fileName,
                        report.remediationScript.content,
                      )
                    }
                    className="inline-flex min-h-11 items-center rounded-md border border-teal-500/45 bg-teal-950/60 px-3.5 text-xs font-semibold text-teal-200 hover:bg-teal-900/80"
                  >
                    Unduh {report.remediationScript.language === "bash" ? ".sh" : ".ps1"}
                  </button>
                </div>
              </div>

              <pre className="font-mono-data mt-3 max-h-72 overflow-auto rounded-md border border-slate-800 bg-[#050a14] p-4 text-xs leading-relaxed text-teal-200">
                {report.remediationScript.content}
              </pre>
            </div>
          </div>
        ) : null}

        {/* TAB 4: HOST FORENSICS (DFIR LIVE TRIAGE) */}
        {activeTab === "forensics" ? (
          <div className="space-y-5">
            {report.hostForensics ? (
              <>
                {/* Chain of Custody Seal */}
                <div className="rounded-xl border border-sky-500/35 bg-[#060b16] p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono-data rounded-full border border-sky-400/40 bg-sky-950/60 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-sky-300 uppercase">
                          Host DFIR Evidence Seal
                        </span>
                        <span className="font-mono-data text-xs font-bold text-white">
                          {report.hostForensics.evidenceId}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm font-bold text-white">
                        Stempel Integritas Bukti Forensik Host ({report.hostname})
                      </p>
                      <p className="mt-0.5 text-xs text-slate-400">
                        Akuisisi UTC:{" "}
                        {new Date(report.hostForensics.collectedAtUtc).toLocaleString("id-ID")} •
                        SHA-256 Snapshot:{" "}
                        <code className="font-mono-data text-sky-300">
                          {report.hostForensics.snapshotSha256}
                        </code>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          `guardians-host-forensics-${report.hostname}.json`,
                          JSON.stringify(
                            {
                              schema: "guardians.digital-forensics.host-triage.v1",
                              hostname: report.hostname,
                              osVersion: report.osVersion,
                              complianceScore: report.complianceScore,
                              hostForensics: report.hostForensics,
                              exposedPorts: report.exposedPorts,
                            },
                            null,
                            2,
                          ),
                          "application/json;charset=utf-8",
                        )
                      }
                      className="font-mono-data inline-flex min-h-11 items-center rounded-lg border border-sky-400/45 bg-sky-950/55 px-3.5 text-xs font-bold text-sky-200 transition hover:bg-sky-950/85"
                    >
                      Unduh Bukti Forensik (.json)
                    </button>
                  </div>
                </div>

                {/* 3 DFIR Quick Metric Cards */}
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-slate-800 bg-[#060b16] p-4">
                    <p className="font-mono-data text-[10px] font-bold text-slate-400 uppercase">
                      Autostart / Persistence
                    </p>
                    <p className="font-mono-data mt-1 text-2xl font-black text-white">
                      {report.hostForensics.startupEntries.length}
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      {report.hostForensics.startupEntries.filter((e) => e.suspicious).length > 0
                        ? `${report.hostForensics.startupEntries.filter((e) => e.suspicious).length} entri berisiko perlu ditinjau`
                        : "Tidak ada skrip autostart mencurigakan"}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-[#060b16] p-4">
                    <p className="font-mono-data text-[10px] font-bold text-slate-400 uppercase">
                      Grup Administrators Lokal
                    </p>
                    <p className="font-mono-data mt-1 text-2xl font-black text-white">
                      {report.hostForensics.localAdmins.length > 0
                        ? report.hostForensics.localAdmins.length
                        : "Cek Admin"}
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      {report.hostForensics.localAdmins.length > 0
                        ? report.hostForensics.localAdmins.join(", ")
                        : "Jalankan scanner Run as Administrator untuk daftar penuh."}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-[#060b16] p-4">
                    <p className="font-mono-data text-[10px] font-bold text-slate-400 uppercase">
                      Triage Log Keamanan (24 Jam)
                    </p>
                    {report.hostForensics.securityEvents.status === "ok" ? (
                      <div className="font-mono-data mt-1.5 space-y-1 text-xs text-slate-200">
                        <p>
                          Gagal Login (4625):{" "}
                          <strong
                            className={
                              report.hostForensics.securityEvents.failedLogins24h >= 10
                                ? "text-rose-300"
                                : "text-emerald-300"
                            }
                          >
                            {report.hostForensics.securityEvents.failedLogins24h}
                          </strong>
                        </p>
                        <p>
                          Akun Baru (4720):{" "}
                          <strong
                            className={
                              report.hostForensics.securityEvents.newAccounts24h > 0
                                ? "text-amber-300"
                                : "text-emerald-300"
                            }
                          >
                            {report.hostForensics.securityEvents.newAccounts24h}
                          </strong>
                        </p>
                        <p>
                          Log Dihapus (1102):{" "}
                          <strong
                            className={
                              report.hostForensics.securityEvents.logCleared24h > 0
                                ? "text-rose-300"
                                : "text-emerald-300"
                            }
                          >
                            {report.hostForensics.securityEvents.logCleared24h}
                          </strong>
                        </p>
                      </div>
                    ) : (
                      <p className="mt-1.5 text-xs text-amber-300">
                        Memerlukan Run as Administrator pada Guardians-OS-Scanner.exe untuk
                        membaca Windows Security Event Log.
                      </p>
                    )}
                  </div>
                </div>

                {/* Persistence / Startup Table */}
                <div className="rounded-xl border border-slate-800 bg-[#060b16] p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-mono-data text-xs font-bold tracking-[0.14em] text-teal-300 uppercase">
                        Autostart &amp; Persistence Hunter (MITRE T1547)
                      </p>
                      <p className="mt-0.5 text-xs text-slate-400">
                        Daftar program yang berjalan otomatis dari Registry Run/RunOnce &amp;
                        folder Startup.
                      </p>
                    </div>
                  </div>

                  {report.hostForensics.startupEntries.length > 0 ? (
                    <div className="mt-3 overflow-x-auto rounded-lg border border-slate-800">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-800 bg-[#0b1220] text-[10px] font-bold text-slate-400 uppercase">
                          <tr>
                            <th className="px-3 py-2">Lokasi</th>
                            <th className="px-3 py-2">Nama Entri</th>
                            <th className="px-3 py-2">Perintah / Jalur Eksekusi</th>
                            <th className="px-3 py-2">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/80 text-slate-200">
                          {report.hostForensics.startupEntries.map((entry, idx) => (
                            <tr key={`${entry.location}-${entry.name}-${idx}`}>
                              <td className="font-mono-data px-3 py-2 text-[11px] text-sky-300">
                                {entry.location}
                              </td>
                              <td className="px-3 py-2 font-semibold text-white">{entry.name}</td>
                              <td className="font-mono-data max-w-md break-all px-3 py-2 text-[11px] text-slate-300">
                                {entry.command}
                                {entry.reason ? (
                                  <p className="mt-1 font-sans text-[11px] font-semibold text-rose-300">
                                    Alasan: {entry.reason}
                                  </p>
                                ) : null}
                              </td>
                              <td className="px-3 py-2">
                                {entry.suspicious ? (
                                  <span className="font-mono-data rounded bg-rose-950/70 px-2 py-0.5 text-[10px] font-bold text-rose-200">
                                    CURIGA
                                  </span>
                                ) : (
                                  <span className="font-mono-data rounded bg-emerald-950/70 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
                                    NORMAL
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="mt-3 text-xs text-slate-400">
                      Belum ada data autostart pada snapshot ini. Jalankan{" "}
                      <code className="font-mono-data text-slate-200">
                        Guardians-OS-Scanner.exe v1.2
                      </code>{" "}
                      untuk mengumpulkan artefak forensik autostart.
                    </p>
                  )}
                </div>

                {/* Established Outbound TCP Connections */}
                <div className="rounded-xl border border-slate-800 bg-[#060b16] p-5">
                  <p className="font-mono-data text-xs font-bold tracking-[0.14em] text-sky-300 uppercase">
                    Koneksi Jaringan Keluar Aktif (Established TCP)
                  </p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Koneksi TCP non-loopback yang sedang aktif saat snapshot diambil, lengkap
                    dengan deteksi port C2/tidak standar.
                  </p>
                  {report.hostForensics.establishedConnections.length > 0 ? (
                    <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {report.hostForensics.establishedConnections.map((conn, idx) => (
                        <div
                          key={`${conn.remoteAddress}:${conn.remotePort}-${idx}`}
                          className={`rounded-lg border p-3 text-xs ${
                            conn.suspicious
                              ? "border-rose-500/45 bg-rose-950/35"
                              : "border-slate-800 bg-[#0b1220]"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <code className="font-mono-data font-bold text-white">
                              {conn.remoteAddress}:{conn.remotePort}
                            </code>
                            <span className="font-mono-data rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-sky-300">
                              {conn.serviceHint}
                            </span>
                          </div>
                          {conn.reason ? (
                            <p className="mt-1 text-[11px] font-semibold text-rose-300">
                              {conn.reason}
                            </p>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-3 text-xs text-slate-400">
                      Tidak ada koneksi TCP keluar aktif yang tercatat saat snapshot diambil.
                    </p>
                  )}
                </div>
              </>
            ) : (
              <div className="rounded-xl border border-slate-800 bg-[#060b16] p-6 text-center">
                <p className="text-sm font-bold text-white">
                  Data Forensik Host Belum Tersedia di Riwayat Lama Ini
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Jalankan pemeriksaan ulang dengan Guardians-OS-Scanner.exe v1.2 atau Scan Host
                  Ini (Live) untuk mengisi artefak DFIR lengkap.
                </p>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}
