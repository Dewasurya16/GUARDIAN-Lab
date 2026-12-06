"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  BulkThreatBatchPanel,
  StagedScanProgressHud,
  ThreatIntelPanel,
  WebsiteVulnerabilityPanel,
} from "@/app/dashboard/modules/[module]/web-security-panels";
import {
  ButtonSpinner,
  EmptyStatePanel,
  ErrorStatePanel,
} from "@/components/ui/state-views";
import { EmailReportButton, pdfSource } from "@/components/reports/email-report-button";
import { PdfDownloadButton } from "@/components/reports/pdf-download-button";
import { DeepLinkScanNotice } from "@/components/scan-history/deep-link-banner";
import {
  ModuleVisualStage,
  type ModuleStageState,
} from "@/components/three/module-visual-stage";
import { PrefillNotice, useAssistantPrefill } from "@/features/assistant/use-prefill";
import { VERDICT_LABEL } from "@/features/scan-history/labels";
import { useDeepLinkedScan } from "@/features/scan-history/use-deep-linked-scan";
import { buildCsvReport } from "@/features/web-security/formatters";
import type {
  ThreatIntelReport,
  UnifiedWebSecurityScanBundle,
  WebScanType,
} from "@/features/web-security/types";

const SAMPLE_BULK_INDICATORS = [
  "44d88612fea8a8f36de82e1278abb02f",
  "1.1.1.1",
  "169.254.169.254",
].join("\n");

interface LastFailedRequest {
  tab: WebScanType;
  endpoint: string;
  payload: Record<string, unknown>;
}

// jsPDF is large; it loads only when someone asks for the report.
async function buildWebSecurityPdf(bundle: UnifiedWebSecurityScanBundle) {
  const { buildWebSecurityOfficialPdf } = await import("@/lib/reports/web-security-pdf");
  return buildWebSecurityOfficialPdf(bundle);
}

async function parseJsonSafely<T>(response: Response): Promise<T | null> {
  const raw = await response.text();
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function deriveWebSecurityStage(
  scanning: boolean,
  bundle: UnifiedWebSecurityScanBundle | null,
): { state: ModuleStageState; label?: string; metric?: string } {
  if (scanning) return { state: "scanning", label: "MEMINDAI HEADER & TLS..." };
  if (!bundle) return { state: "idle" };

  if (bundle.websiteReport) {
    const { grade, securityScore } = bundle.websiteReport;
    const metric = `Grade ${grade} · ${securityScore}/100`;
    if (grade === "A" || grade === "B") return { state: "safe", label: "KONFIGURASI BAIK", metric };
    if (grade === "C") return { state: "warn", label: "PERLU PERKUATAN", metric };
    return { state: "danger", label: "RISIKO TINGGI", metric };
  }

  if (bundle.threatBatch) {
    const sum = bundle.threatBatch.summary;
    const metric = `${sum.total} IOC diperiksa`;
    if (sum.berbahaya > 0) return { state: "danger", label: `${sum.berbahaya} IOC BERBAHAYA`, metric };
    if (sum.mencurigakan > 0) return { state: "warn", label: `${sum.mencurigakan} MENCURIGAKAN`, metric };
    return { state: "safe", label: "SELURUH IOC AMAN", metric };
  }

  if (bundle.threatIntel) {
    const { reputationStatus, riskScore } = bundle.threatIntel;
    const metric = `Risiko ${riskScore}/100`;
    if (reputationStatus === "Berbahaya") return { state: "danger", label: "INDIKATOR BERBAHAYA", metric };
    if (reputationStatus === "Mencurigakan") return { state: "warn", label: "INDIKATOR MENCURIGAKAN", metric };
    return { state: "safe", label: "REPUTASI AMAN", metric };
  }

  return { state: "idle" };
}

function buildMarkdownReport(bundle: UnifiedWebSecurityScanBundle): string {
  const lines: string[] = [
    "# Laporan Keamanan Web GUARDIANS",
    "",
    `- **Target:** \`${bundle.targetLabel}\``,
    `- **Jenis Pemeriksaan:** ${bundle.scanType === "website" ? "Website Vulnerability Scan" : "Threat Intelligence Check"}`,
    `- **Waktu Scan:** ${new Date(bundle.scannedAt).toLocaleString("id-ID")}`,
    "",
  ];

  if (bundle.websiteReport) {
    const r = bundle.websiteReport;
    lines.push(
      "## A. Website Vulnerability Scanner",
      `- **Skor Kesehatan:** **${r.securityScore}/100 (Grade ${r.grade})**`,
      `- **HTTP Status:** ${r.httpStatus ?? "-"} | **HTTPS:** ${r.isHttps ? "Ya" : "Tidak"}`,
      `- **TLS:** ${r.tls.protocol ?? "-"}${r.tls.cipherName ? ` (${r.tls.cipherName})` : ""} | Penerbit: ${r.tls.issuer ?? "-"} | Sisa Hari: ${r.tls.daysRemaining ?? "-"}`,
      `- **CORS:** ${r.corsAudit.status.toUpperCase()} (${r.corsAudit.note})`,
      `- **Isolasi Browser & Cache:** Isolasi ${r.browserIsolation?.isolationScore ?? 0}% | Cache-Control: ${r.browserIsolation?.cacheControl ?? "tidak diatur"}`,
      `- **Cookie:** ${r.cookieAudit.length} ditemukan (${r.cookieAudit.filter((c) => c.status !== "pass").length} perlu pengerasan)`,
      `- **HTML Pasif:** Mixed Content ${r.htmlAudit.mixedContentUrls.length}, Form HTTP ${r.htmlAudit.insecureFormActions.length}, Skrip Tanpa SRI ${r.htmlAudit.externalScriptsWithoutSri.length}, Tabnabbing ${(r.htmlAudit.unsafeBlankLinks ?? []).length}`,
      `- **DNS Security:** SPF=${r.emailAuthPosture.spf.status} | DMARC=${r.emailAuthPosture.dmarc.policy ?? "belum ada"} | CAA=${r.caaAudit?.present ? r.caaAudit.issuers.join(", ") : "belum ada"}`,
      ...(r.owaspCompliance
        ? [
            `- **Kepatuhan Pasif OWASP:** **${r.owaspCompliance.overallPercent}%** (${r.owaspCompliance.standardsReferenced.join(", ")})`,
            "",
            "### Keselarasan Standar OWASP",
            ...r.owaspCompliance.pillars.map(
              (p) => `- **${p.code} (${p.title})**: ${p.passed}/${p.total} (${p.percent}%) [${p.standardRef}]`,
            ),
            "",
            `> **Catatan Batas Cakupan Pasif:** ${r.owaspCompliance.scopeDisclaimer}`,
          ]
        : []),
      "",
      "### Temuan Risiko Utama",
      ...r.findings.map(
        (f) =>
          `- **[${f.severity}] ${f.title}**${
            f.owaspTop10 || f.cweId || f.wstgId
              ? ` \`${[f.owaspTop10, f.owaspAsvs, f.cweId, f.wstgId].filter(Boolean).join(" | ")}\``
              : ""
          }: ${f.summary} *(Perbaikan: ${f.remediation})*`,
      ),
      "",
    );
  }

  if (bundle.threatBatch) {
    lines.push(
      "## Ringkasan Cek Massal",
      `- Total: ${bundle.threatBatch.summary.total} | Aman: ${bundle.threatBatch.summary.aman} | Mencurigakan: ${bundle.threatBatch.summary.mencurigakan} | Berbahaya: ${bundle.threatBatch.summary.berbahaya} | Diblokir/Galat: ${bundle.threatBatch.summary.blockedOrError}`,
      "",
      ...bundle.threatBatch.items.map((item) =>
        item.report
          ? `- \`${item.indicator}\`: **${item.report.reputationStatus}** (${item.report.riskScore}/100)`
          : `- \`${item.indicator}\`: **${item.status.toUpperCase()}** (${item.errorMessage ?? "-"})`,
      ),
      "",
    );
  }

  if (bundle.threatIntel) {
    const t = bundle.threatIntel;
    lines.push(
      "## B. Threat Intelligence Checker",
      `- **Indikator:** \`${t.normalizedTarget}\` (${t.indicatorKind.toUpperCase()})`,
      `- **Status Reputasi:** **${t.reputationStatus}** (Skor Risiko ${t.riskScore}/100)`,
      ...(t.demoFallbackActive ? ["- **Catatan Mode:** Mode Demo / Heuristik Lokal"] : []),
      "",
      "### Indikator Terdeteksi",
      ...t.indicators.map((ind) => `- **[${ind.severity}] ${ind.title}**: ${ind.detail}`),
      "",
    );
  }

  return lines.join("\n");
}

export function WebSecurityWorkspace({ queueName }: { queueName: string }) {
  const [activeTab, setActiveTab] = useState<WebScanType>("website");

  const [websiteUrl, setWebsiteUrl] = useState("");
  const [includeThreatIntel, setIncludeThreatIntel] = useState(true);
  const [threatMode, setThreatMode] = useState<"single" | "bulk">("single");
  const [threatIndicator, setThreatIndicator] = useState("");
  const [bulkIndicatorsText, setBulkIndicatorsText] = useState("");

  const [scanning, setScanning] = useState(false);
  const [scanningType, setScanningType] = useState<WebScanType>("website");
  const [error, setError] = useState<string | null>(null);
  const [errorRetryable, setErrorRetryable] = useState(false);
  const [activeBundle, setActiveBundle] = useState<UnifiedWebSecurityScanBundle | null>(
    null,
  );
  const [selectedBatchDetail, setSelectedBatchDetail] =
    useState<ThreatIntelReport | null>(null);
  const [deepLinkNotice, setDeepLinkNotice] = useState<string | null>(null);
  const prefilled = useAssistantPrefill((params) => {
    const url = params.get("url");
    if (url) {
      setActiveTab("website");
      setWebsiteUrl(url.slice(0, 2048));
    }
  });

  const activeAbortRef = useRef<AbortController | null>(null);
  const lastRequestRef = useRef<LastFailedRequest | null>(null);
  const resultAnchorRef = useRef<HTMLDivElement | null>(null);

  const { loadingDeepLink, deepLinkError } = useDeepLinkedScan((job) => {
    const savedBundle = job.result?.bundle as UnifiedWebSecurityScanBundle | undefined;
    if (savedBundle && (savedBundle.websiteReport || savedBundle.threatIntel || savedBundle.threatBatch)) {
      setError(null);
      setActiveTab(savedBundle.scanType);
      if (savedBundle.scanType === "website" && savedBundle.websiteReport) {
        setWebsiteUrl(savedBundle.websiteReport.targetUrl);
      } else if (savedBundle.threatBatch) {
        setThreatMode("bulk");
        setBulkIndicatorsText(savedBundle.threatBatch.items.map((item) => item.indicator).join("\n"));
      } else if (savedBundle.threatIntel) {
        setThreatMode("single");
        setThreatIndicator(savedBundle.threatIntel.normalizedTarget);
      }
      setActiveBundle(savedBundle);
      setSelectedBatchDetail(savedBundle.threatIntel ?? null);
      setDeepLinkNotice(`Menampilkan riwayat Web Security untuk ${savedBundle.targetLabel}.`);
      window.setTimeout(() => {
        resultAnchorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
      return;
    }

    const scanType = (job.payload?.scanType as string | undefined) ?? "";
    const target = job.summary.target;
    if (scanType === "threat") {
      setActiveTab("threat");
      setThreatMode("single");
      if (target && target !== "-") setThreatIndicator(target);
    } else if (target && target !== "-") {
      setActiveTab("website");
      setWebsiteUrl(target);
    }
    setDeepLinkNotice(
      `Riwayat lama untuk ${target} (${VERDICT_LABEL[job.summary.verdict]}) sudah diisikan ke form. Klik pindai ulang untuk memuat rincian laporan lengkap.`,
    );
  });

  // Other modules (QR Phising) link here with ?url= to prefill the target.
  useEffect(() => {
    const prefill = new URLSearchParams(window.location.search).get("url");
    if (prefill) setWebsiteUrl(prefill.slice(0, 2048));
    return () => {
      activeAbortRef.current?.abort();
    };
  }, []);

  async function executeScanRequest(
    tab: WebScanType,
    endpoint: string,
    payload: Record<string, unknown>,
  ) {
    activeAbortRef.current?.abort();
    const controller = new AbortController();
    activeAbortRef.current = controller;
    lastRequestRef.current = { tab, endpoint, payload };

    setError(null);
    setErrorRetryable(false);
    setScanning(true);
    setScanningType(tab);

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const body = await parseJsonSafely<{
        data?: UnifiedWebSecurityScanBundle;
        error?: { code?: string; message?: string };
      }>(response);

      if (!response.ok || !body?.data) {
        const isNonRetryable =
          body?.error?.code === "SSRF_BLOCKED" ||
          body?.error?.code === "VALIDATION_ERROR";
        setErrorRetryable(!isNonRetryable);
        throw new Error(
          body?.error?.message ??
            `Permintaan gagal diproses (HTTP ${response.status}).`,
        );
      }

      if (activeAbortRef.current !== controller) return;

      setActiveBundle(body.data);
      setSelectedBatchDetail(body.data.threatIntel ?? null);
      setDeepLinkNotice(null);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      if (activeAbortRef.current !== controller) return;
      if (!err || !(err instanceof Error)) {
        setErrorRetryable(true);
      }
      setError(
        err instanceof Error
          ? err.message
          : "Terjadi gangguan jaringan saat menghubungi server scanner.",
      );
    } finally {
      if (activeAbortRef.current === controller) {
        setScanning(false);
      }
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (activeTab === "website") {
      if (!websiteUrl.trim()) {
        setError("Masukkan alamat URL atau domain website yang ingin dipindai.");
        setErrorRetryable(false);
        return;
      }
      await executeScanRequest("website", "/api/modules/web-security", {
        targetUrl: websiteUrl.trim(),
        mode: "passive_headers_tls",
        includeThreatIntel,
      });
      return;
    }

    if (threatMode === "bulk") {
      const parsedLines = Array.from(
        new Set(
          bulkIndicatorsText
            .split(/\r?\n|,/)
            .map((line) => line.trim())
            .filter(Boolean),
        ),
      );
      if (parsedLines.length === 0) {
        setError("Masukkan minimal 1 indikator (maksimal 5 indikator unik).");
        setErrorRetryable(false);
        return;
      }
      if (parsedLines.length > 5) {
        setError("Maksimal 5 indikator unik per sekali cek massal agar pemindaian tetap cepat.");
        setErrorRetryable(false);
        return;
      }
      await executeScanRequest("threat", "/api/modules/web-security/threat-batch", {
        indicators: parsedLines,
      });
      return;
    }

    if (!threatIndicator.trim()) {
      setError("Masukkan URL, domain, alamat IP, atau hash MD5/SHA-256.");
      setErrorRetryable(false);
      return;
    }
    await executeScanRequest("threat", "/api/modules/web-security/threat-check", {
      indicator: threatIndicator.trim(),
    });
  }

  function handleRetryLast() {
    const req = lastRequestRef.current;
    if (!req) return;
    void executeScanRequest(req.tab, req.endpoint, req.payload);
  }

  function handlePivotToThreatCheck(indicator: string) {
    setActiveTab("threat");
    setThreatMode("single");
    setThreatIndicator(indicator);
    void executeScanRequest("threat", "/api/modules/web-security/threat-check", {
      indicator,
    });
  }

  function buildExportFilename(ext: string): string {
    const safeSlug = (activeBundle?.targetLabel ?? "report")
      .replace(/^https?:\/\//i, "")
      .replace(/[^a-zA-Z0-9.-]+/g, "-")
      .slice(0, 40);
    return `guardians-web-security-${safeSlug || "report"}.${ext}`;
  }

  function handleExportJson() {
    if (!activeBundle) return;
    const blob = new Blob([JSON.stringify(activeBundle, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = buildExportFilename("json");
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function handleExportMarkdown() {
    if (!activeBundle) return;
    const md = buildMarkdownReport(activeBundle);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = buildExportFilename("md");
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function handleExportCsv() {
    if (!activeBundle) return;
    const csv = buildCsvReport(activeBundle);
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = buildExportFilename("csv");
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const activeThreatDetail = activeBundle?.threatBatch
    ? selectedBatchDetail
    : activeBundle?.threatIntel ?? null;

  const webStage = deriveWebSecurityStage(scanning, activeBundle);
  const webStageCaption = activeBundle
    ? `Target: ${activeBundle.targetLabel}`
    : websiteUrl.trim()
      ? `Siap audit: ${websiteUrl.trim()}`
      : "Siap audit pasif OWASP, SSL/TLS, & reputasi IOC";

  return (
    <div className="space-y-6">
      {/* Print-only executive header */}
      {activeBundle ? (
        <div className="hidden border-b border-slate-300 pb-4 print:block">
          <p className="font-mono-data text-xs font-bold tracking-widest text-slate-600 uppercase">
            GUARDIANS SOC | Laporan Keamanan Web Terpadu
          </p>
          <h1 className="mt-1 text-xl font-black text-slate-900">
            {activeBundle.targetLabel}
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            Waktu Pemindaian: {new Date(activeBundle.scannedAt).toLocaleString("id-ID")} |
            Pemeriksaan pasif dan aman
          </p>
        </div>
      ) : null}

      {/* Main Header */}
      <PrefillNotice show={prefilled} />
      <DeepLinkScanNotice
        loading={loadingDeepLink}
        error={deepLinkError}
        notice={deepLinkNotice}
      />

      <div className="module-enter no-print space-y-4 border-b border-hairline pb-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1">
            <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-terracotta uppercase">
              Modul 05 // Unified Web Security Command
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                Web Security &amp; Threat Intelligence Suite
              </h1>
              <span className="font-mono-data rounded-md border border-hairline bg-tag px-2.5 py-0.5 text-xs font-semibold text-ink">
                {queueName}
              </span>
            </div>
            <p className="mt-1 max-w-3xl text-sm text-stone">
              Audit keamanan web pasif mengacu pada OWASP Top 10:2021, OWASP ASVS v4.0.3, OWASP
              Secure Headers Project, NIST SP 800-52, dan CWE (SSL/TLS &amp; cipher, Headers &amp;
              CSP, HTML/SRI, Cookie/CORS, SPF/DMARC/CAA) serta cek reputasi ancaman tunggal maupun
              massal.
            </p>
          </div>

          <Link
            href="/dashboard/riwayat"
            className="btn-editorial-secondary inline-flex min-h-11 shrink-0 items-center gap-1.5 self-start rounded-md px-3.5 text-xs font-semibold transition"
          >
            <span>Riwayat Scan</span>
            <span aria-hidden="true">&rarr;</span>
          </Link>
        </div>

        {activeBundle ? (
          <div
            data-testid="web-security-export-bar"
            className="rounded-lg border border-hairline bg-surface px-4 py-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2.5">
              <p className="font-mono-data text-[10px] font-semibold tracking-[0.16em] text-terracotta uppercase">
                Ekspor &amp; Kirim Laporan
              </p>
              <p className="min-w-0 truncate text-xs text-stone">
                Target:{" "}
                <span className="font-mono-data font-semibold text-ink">
                  {activeBundle.targetLabel}
                </span>
              </p>
            </div>

            <div className="mt-3 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="btn-editorial-secondary inline-flex min-h-11 items-center rounded-md px-3.5 text-xs font-semibold transition"
                >
                  Export JSON
                </button>
                <button
                  type="button"
                  onClick={handleExportMarkdown}
                  className="btn-editorial-secondary inline-flex min-h-11 items-center rounded-md px-3.5 text-xs font-semibold transition"
                >
                  Export Markdown
                </button>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="btn-editorial-secondary inline-flex min-h-11 items-center rounded-md px-3.5 text-xs font-semibold transition"
                >
                  Export CSV
                </button>
                <PdfDownloadButton
                  build={() => buildWebSecurityPdf(activeBundle)}
                  className="btn-editorial-primary inline-flex min-h-11 items-center gap-2 rounded-md px-3.5 text-xs font-bold transition disabled:opacity-60"
                />
              </div>

              <div className="border-t border-hairline pt-3 xl:border-t-0 xl:border-l xl:pt-0 xl:pl-4">
                <EmailReportButton
                  kind="web_security"
                  layout="inline"
                  label="Kirim PDF ke Email Saya"
                  source={pdfSource(() => buildWebSecurityPdf(activeBundle))}
                  className="btn-editorial-secondary inline-flex min-h-11 items-center gap-2 rounded-md px-3.5 text-xs font-semibold transition disabled:opacity-60"
                />
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {/* 12-Column Asymmetric Hero: Scanner Form (7 cols) + Live 3D OWASP Dome (5 cols) */}
      <div className="no-print grid items-stretch gap-5 lg:grid-cols-12">
        <section className="module-enter-delay-1 flex flex-col justify-between rounded-lg border border-hairline bg-surface p-5 sm:p-6 lg:col-span-7">
          <div>
            <div
              role="tablist"
              aria-label="Pilih mode pemeriksaan keamanan web"
              className="grid gap-2 rounded-md border border-hairline bg-canvas p-1.5 sm:grid-cols-2"
            >
              {(
                [
                  {
                    id: "website",
                    label: "1. Scan Website",
                    desc: "SSL/TLS & CAA, Headers/COOP, HTML/SRI/Tabnabbing, Cookie/CORS & SPF/DMARC",
                  },
                  {
                    id: "threat",
                    label: "2. Cek Ancaman / Link",
                    desc: "Cek Tunggal atau Massal (5 IOC): URL, Domain, IP & Hash MD5/SHA-256",
                  },
                ] as const
              ).map((tab) => {
                const selected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => {
                      setActiveTab(tab.id);
                      setError(null);
                      setErrorRetryable(false);
                    }}
                    className={`min-h-11 rounded-md px-4 py-2.5 text-left transition ${
                      selected
                        ? "bg-terracotta text-terracotta-fg"
                        : "text-ink hover:bg-tag"
                    }`}
                  >
                    <p className="text-xs font-extrabold">{tab.label}</p>
                    <p
                      className={`mt-0.5 text-[11px] ${
                        selected ? "text-terracotta-fg opacity-90" : "text-stone"
                      }`}
                    >
                      {tab.desc}
                    </p>
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              {activeTab === "website" ? (
                <>
                  <div>
                    <label
                      htmlFor="unified-website-url"
                      className="block text-xs font-semibold text-ink"
                    >
                      Alamat URL atau Domain Website Target
                    </label>
                    <div className="mt-1.5 flex flex-col gap-2.5 sm:flex-row">
                      <input
                        id="unified-website-url"
                        type="text"
                        required
                        value={websiteUrl}
                        onChange={(e) => setWebsiteUrl(e.target.value)}
                        placeholder="Contoh: https://example.com atau portal.instansi.id"
                        className="font-mono-data min-h-11 min-w-0 flex-1 rounded-md border border-hairline bg-canvas px-4 py-2.5 text-sm text-ink placeholder:text-stone transition focus:border-terracotta focus:outline-none"
                      />
                      <button
                        type="submit"
                        data-assistant-action="run"
                        data-assistant-label="Jalankan pemindaian keamanan website"
                        disabled={scanning}
                        className="btn-editorial-primary inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-md px-5 py-2.5 text-xs font-bold tracking-[0.12em] uppercase transition disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {scanning && scanningType === "website" ? <ButtonSpinner /> : null}
                        <span>
                          {scanning && scanningType === "website"
                            ? "Memindai..."
                            : "Pindai Website"}
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-xs text-ink">
                      <input
                        type="checkbox"
                        checked={includeThreatIntel}
                        onChange={(e) => setIncludeThreatIntel(e.target.checked)}
                        className="h-4 w-4 rounded accent-[var(--accent-primary)]"
                      />
                      <span>
                        Gabungkan otomatis dengan Threat Intelligence &amp; Redirect Tracer
                      </span>
                    </label>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={scanning}
                        onClick={() => {
                          setWebsiteUrl("https://example.com");
                          void executeScanRequest("website", "/api/modules/web-security", {
                            targetUrl: "https://example.com",
                            mode: "passive_headers_tls",
                            includeThreatIntel,
                          });
                        }}
                        className="btn-editorial-secondary min-h-11 rounded-md px-3 text-xs font-semibold transition disabled:opacity-50"
                      >
                        Contoh: example.com
                      </button>
                      <button
                        type="button"
                        disabled={scanning}
                        onClick={() => {
                          setWebsiteUrl("http://169.254.169.254/latest/meta-data");
                          void executeScanRequest("website", "/api/modules/web-security", {
                            targetUrl: "http://169.254.169.254/latest/meta-data",
                            mode: "passive_headers_tls",
                            includeThreatIntel,
                          });
                        }}
                        className="min-h-11 rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 text-xs font-semibold text-[var(--status-danger-text)] transition hover:opacity-85 disabled:opacity-50"
                      >
                        Uji Proteksi SSRF
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div
                      role="group"
                      aria-label="Pilih mode cek tunggal atau massal"
                      className="inline-flex rounded-md border border-hairline bg-canvas p-1"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setThreatMode("single");
                          setError(null);
                        }}
                        className={`min-h-11 rounded-md px-3.5 text-xs font-bold transition ${
                          threatMode === "single"
                            ? "bg-terracotta text-terracotta-fg"
                            : "text-ink hover:bg-tag"
                        }`}
                      >
                        Cek Tunggal
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setThreatMode("bulk");
                          setError(null);
                        }}
                        className={`min-h-11 rounded-md px-3.5 text-xs font-bold transition ${
                          threatMode === "bulk"
                            ? "bg-terracotta text-terracotta-fg"
                            : "text-ink hover:bg-tag"
                        }`}
                      >
                        Cek Massal (Maks 5 IOC)
                      </button>
                    </div>

                    <span className="font-mono-data text-[11px] text-stone">
                      SSRF Guard aktif · batas 8 dtk/indikator
                    </span>
                  </div>

                  {threatMode === "single" ? (
                    <>
                      <div>
                        <label
                          htmlFor="unified-threat-indicator"
                          className="block text-xs font-semibold text-ink"
                        >
                          Masukkan URL, Domain, Alamat IP Publik, atau Hash Berkas (MD5 / SHA-256)
                        </label>
                        <div className="mt-1.5 flex flex-col gap-2.5 sm:flex-row">
                          <input
                            id="unified-threat-indicator"
                            type="text"
                            required
                            value={threatIndicator}
                            onChange={(e) => setThreatIndicator(e.target.value)}
                            placeholder="Contoh: https://tautan.xyz/login, 1.1.1.1, atau hash MD5/SHA256"
                            className="font-mono-data min-h-11 min-w-0 flex-1 rounded-md border border-hairline bg-canvas px-4 py-2.5 text-sm text-ink placeholder:text-stone transition focus:border-terracotta focus:outline-none"
                          />
                          <button
                            type="submit"
                            data-assistant-action="run"
                            data-assistant-label="Jalankan pengecekan reputasi ancaman"
                            disabled={scanning}
                            className="btn-editorial-primary inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-md px-5 py-2.5 text-xs font-bold tracking-[0.12em] uppercase transition disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {scanning && scanningType === "threat" ? <ButtonSpinner /> : null}
                            <span>
                              {scanning && scanningType === "threat"
                                ? "Memeriksa..."
                                : "Cek Ancaman"}
                            </span>
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap justify-end gap-2 text-xs">
                        <button
                          type="button"
                          disabled={scanning}
                          onClick={() => {
                            const sample = "44d88612fea8a8f36de82e1278abb02f";
                            setThreatIndicator(sample);
                            void executeScanRequest(
                              "threat",
                              "/api/modules/web-security/threat-check",
                              { indicator: sample },
                            );
                          }}
                          className="min-h-11 rounded-md border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3 text-xs font-semibold text-[var(--status-warn-text)] transition hover:opacity-85 disabled:opacity-50"
                        >
                          Contoh Hash EICAR (MD5)
                        </button>
                        <button
                          type="button"
                          disabled={scanning}
                          onClick={() => {
                            const sample = "1.1.1.1";
                            setThreatIndicator(sample);
                            void executeScanRequest(
                              "threat",
                              "/api/modules/web-security/threat-check",
                              { indicator: sample },
                            );
                          }}
                          className="btn-editorial-secondary min-h-11 rounded-md px-3 text-xs font-semibold transition disabled:opacity-50"
                        >
                          Contoh IP Publik (1.1.1.1)
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <label
                          htmlFor="bulk-threat-indicators"
                          className="block text-xs font-semibold text-ink"
                        >
                          Daftar Indikator Massal (pisahkan baris baru atau koma, maks 5 indikator
                          unik)
                        </label>
                        <textarea
                          id="bulk-threat-indicators"
                          rows={4}
                          required
                          value={bulkIndicatorsText}
                          onChange={(e) => setBulkIndicatorsText(e.target.value)}
                          placeholder={
                            "44d88612fea8a8f36de82e1278abb02f\n1.1.1.1\nhttps://example.com"
                          }
                          className="font-mono-data mt-1.5 block w-full rounded-md border border-hairline bg-canvas p-3.5 text-xs leading-relaxed text-ink placeholder:text-stone transition focus:border-terracotta focus:outline-none"
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          disabled={scanning}
                          onClick={() => setBulkIndicatorsText(SAMPLE_BULK_INDICATORS)}
                          className="min-h-11 rounded-md border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3.5 text-xs font-semibold text-[var(--status-warn-text)] transition hover:opacity-85 disabled:opacity-50"
                        >
                          Muat Contoh 3 Indikator Campuran
                        </button>

                        <button
                          type="submit"
                          data-assistant-action="run"
                          data-assistant-label="Jalankan cek reputasi ancaman massal"
                          disabled={scanning}
                          className="btn-editorial-primary inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-5 py-2.5 text-xs font-bold tracking-[0.12em] uppercase transition disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {scanning && scanningType === "threat" ? <ButtonSpinner /> : null}
                          <span>
                            {scanning && scanningType === "threat"
                              ? "Memeriksa Massal..."
                              : "Jalankan Cek Massal"}
                          </span>
                        </button>
                      </div>
                    </>
                  )}
                </>
              )}
            </form>
          </div>
        </section>

        <div className="lg:col-span-5">
          <ModuleVisualStage
            variant="web_security"
            state={webStage.state}
            statusLabel={webStage.label}
            caption={webStageCaption}
            metricLabel={webStage.metric}
          />
        </div>
      </div>

      {/* Full-Width Report & Results Area */}
      <div ref={resultAnchorRef} className="space-y-6">
        <StagedScanProgressHud active={scanning} scanType={scanningType} />

        {error ? (
          <ErrorStatePanel
            title="Pemeriksaan Tidak Dapat Diselesaikan"
            message={error}
            onRetry={errorRetryable ? handleRetryLast : undefined}
          />
        ) : null}

        {!scanning && !activeBundle && !error ? (
          <EmptyStatePanel
            title="Siap Memeriksa Keamanan Web & Ancaman"
            description="Masukkan URL website, alamat IP publik, atau hash berkas (tunggal maupun massal hingga 5 indikator) pada formulir di atas. Laporan celah pasif, audit HTML & SRI, Cookie/CORS, SPF/DMARC, jalur redirect, dan konfigurasi perbaikan siap salin akan muncul di sini."
          />
        ) : null}

        {activeBundle && !scanning ? (
          <div data-assistant-result className="module-enter space-y-6">
            {activeBundle.websiteReport ? (
              <WebsiteVulnerabilityPanel
                report={activeBundle.websiteReport}
                scoreDelta={null}
                threatIntelReport={activeBundle.threatIntel ?? null}
                onPivotIndicator={handlePivotToThreatCheck}
              />
            ) : null}

            {activeBundle.threatBatch ? (
              <BulkThreatBatchPanel
                batch={activeBundle.threatBatch}
                selectedIndicator={selectedBatchDetail?.normalizedTarget ?? null}
                onSelectReport={(report) => setSelectedBatchDetail(report)}
              />
            ) : null}

            {!activeBundle.websiteReport && activeThreatDetail ? (
              <ThreatIntelPanel
                report={activeThreatDetail}
                onPivotIndicator={handlePivotToThreatCheck}
              />
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
