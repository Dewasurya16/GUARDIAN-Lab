"use client";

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
import { buildCsvReport } from "@/features/web-security/formatters";
import type {
  RecentWebScanEntry,
  ThreatIntelReport,
  UnifiedWebSecurityScanBundle,
  WebScanType,
} from "@/features/web-security/types";

const RECENT_SCANS_STORAGE_KEY = "guardians_web_security_recent_scans_v1";
const MAX_RECENT_SCANS = 12;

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

async function parseJsonSafely<T>(response: Response): Promise<T | null> {
  const raw = await response.text();
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function isValidRecentEntry(value: unknown): value is RecentWebScanEntry {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<RecentWebScanEntry>;
  if (
    typeof candidate.id !== "string" ||
    (candidate.scanType !== "website" && candidate.scanType !== "threat") ||
    typeof candidate.targetLabel !== "string" ||
    typeof candidate.scannedAt !== "string" ||
    !candidate.bundle ||
    typeof candidate.bundle !== "object"
  ) {
    return false;
  }

  if (candidate.scanType === "website") {
    return Boolean(
      candidate.bundle.websiteReport &&
        Array.isArray(candidate.bundle.websiteReport.headers),
    );
  }

  const hasSingleThreat = Boolean(
    candidate.bundle.threatIntel &&
      Array.isArray(candidate.bundle.threatIntel.indicators),
  );
  const hasBatchThreat = Boolean(
    candidate.bundle.threatBatch &&
      Array.isArray(candidate.bundle.threatBatch.items),
  );
  return hasSingleThreat || hasBatchThreat;
}

function createRecentEntry(bundle: UnifiedWebSecurityScanBundle): RecentWebScanEntry {
  const id = `ws-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  if (bundle.scanType === "website" && bundle.websiteReport) {
    const grade = bundle.websiteReport.grade;
    const score = bundle.websiteReport.securityScore;
    return {
      id,
      scanType: "website",
      targetLabel: bundle.targetLabel,
      badgeText: `Website | Grade ${grade}`,
      statusTone: grade === "A" || grade === "B" ? "safe" : grade === "C" ? "warn" : "danger",
      scoreLabel: `Skor ${score}/100`,
      numericScore: score,
      scannedAt: bundle.scannedAt,
      bundle,
    };
  }

  if (bundle.threatBatch) {
    const sum = bundle.threatBatch.summary;
    const tone: RecentWebScanEntry["statusTone"] =
      sum.berbahaya > 0 ? "danger" : sum.mencurigakan > 0 || sum.blockedOrError > 0 ? "warn" : "safe";
    return {
      id,
      scanType: "threat",
      targetLabel: bundle.targetLabel,
      badgeText: `Massal | ${sum.berbahaya} Bahaya`,
      statusTone: tone,
      scoreLabel: `${sum.aman} Aman / ${sum.total} IOC`,
      scannedAt: bundle.scannedAt,
      bundle,
    };
  }

  const status = bundle.threatIntel?.reputationStatus ?? "Aman";
  const riskScore = bundle.threatIntel?.riskScore ?? 0;
  return {
    id,
    scanType: "threat",
    targetLabel: bundle.targetLabel,
    badgeText: `Threat (${(bundle.threatIntel?.indicatorKind ?? "url").toUpperCase()}) | ${status}`,
    statusTone:
      status === "Aman" ? "safe" : status === "Mencurigakan" ? "warn" : "danger",
    scoreLabel: `Risiko ${riskScore}/100`,
    numericScore: riskScore,
    scannedAt: bundle.scannedAt,
    bundle,
  };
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
  const [scoreDelta, setScoreDelta] = useState<number | null>(null);

  const [recentScans, setRecentScans] = useState<RecentWebScanEntry[]>([]);
  const [recentFilter, setRecentFilter] = useState("");
  const [hydratedHistory, setHydratedHistory] = useState(false);

  const activeAbortRef = useRef<AbortController | null>(null);
  const lastRequestRef = useRef<LastFailedRequest | null>(null);
  const recentScansRef = useRef<RecentWebScanEntry[]>([]);
  const resultAnchorRef = useRef<HTMLDivElement | null>(null);

  recentScansRef.current = recentScans;

  // Other modules (QR Phising) link here with ?url= to prefill the target.
  useEffect(() => {
    const prefill = new URLSearchParams(window.location.search).get("url");
    if (prefill) setWebsiteUrl(prefill.slice(0, 2048));
  }, []);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(RECENT_SCANS_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as unknown;
        if (Array.isArray(parsed)) {
          const validOnly = parsed.filter(isValidRecentEntry).slice(0, MAX_RECENT_SCANS);
          setRecentScans(validOnly);
        }
      }
    } catch {
      // Ignore corrupt localStorage payload.
    } finally {
      setHydratedHistory(true);
    }

    return () => {
      activeAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!hydratedHistory) return;
    try {
      if (recentScans.length === 0) {
        window.localStorage.removeItem(RECENT_SCANS_STORAGE_KEY);
      } else {
        window.localStorage.setItem(
          RECENT_SCANS_STORAGE_KEY,
          JSON.stringify(recentScans),
        );
      }
    } catch {
      // Ignore storage quota errors gracefully.
    }
  }, [recentScans, hydratedHistory]);

  function saveToRecentScans(bundle: UnifiedWebSecurityScanBundle) {
    if (bundle.scanType === "website" && bundle.websiteReport) {
      const previousSameTarget = recentScansRef.current.find(
        (item) =>
          item.scanType === "website" &&
          item.targetLabel.toLowerCase() === bundle.targetLabel.toLowerCase(),
      );
      const prevScore =
        previousSameTarget?.numericScore ??
        previousSameTarget?.bundle.websiteReport?.securityScore;
      setScoreDelta(
        typeof prevScore === "number"
          ? bundle.websiteReport.securityScore - prevScore
          : null,
      );
    } else {
      setScoreDelta(null);
    }

    const newEntry = createRecentEntry(bundle);
    setRecentScans((prev) => {
      const deduplicated = prev.filter(
        (item) =>
          !(
            item.scanType === newEntry.scanType &&
            item.targetLabel.toLowerCase() === newEntry.targetLabel.toLowerCase()
          ),
      );
      return [newEntry, ...deduplicated].slice(0, MAX_RECENT_SCANS);
    });
  }

  function handleDeleteRecent(id: string) {
    setRecentScans((prev) => prev.filter((item) => item.id !== id));
  }

  function handleClearAllRecent() {
    setRecentScans([]);
    setRecentFilter("");
  }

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
      saveToRecentScans(body.data);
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

  function handleOpenRecent(entry: RecentWebScanEntry) {
    setError(null);
    setErrorRetryable(false);
    setScoreDelta(null);
    setActiveBundle(entry.bundle);
    setSelectedBatchDetail(entry.bundle.threatIntel ?? null);
    setActiveTab(entry.scanType);
    resultAnchorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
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

  function handleExportPrintPdf() {
    if (!activeBundle) return;
    window.print();
  }

  const filteredRecentScans = recentFilter.trim()
    ? recentScans.filter(
        (entry) =>
          entry.targetLabel.toLowerCase().includes(recentFilter.trim().toLowerCase()) ||
          entry.badgeText.toLowerCase().includes(recentFilter.trim().toLowerCase()),
      )
    : recentScans;

  const activeThreatDetail = activeBundle?.threatBatch
    ? selectedBatchDetail
    : activeBundle?.threatIntel ?? null;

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
      <div className="no-print flex flex-col gap-3 border-b border-hairline pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-terracotta uppercase">
            Module 04 // Unified Web Security Command
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-ink">
              Web Security &amp; Threat Intelligence Suite
            </h1>
            <span className="font-mono-data rounded border border-hairline bg-tag px-2.5 py-0.5 text-xs font-semibold text-ink">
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

        {activeBundle ? (
          <div className="flex shrink-0 flex-wrap gap-2">
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex min-h-11 items-center rounded-md border border-hairline bg-surface px-3.5 text-xs font-semibold text-ink transition hover:border-terracotta hover:bg-tag"
            >
              Export JSON
            </button>
            <button
              type="button"
              onClick={handleExportMarkdown}
              className="inline-flex min-h-11 items-center rounded-md border border-hairline bg-surface px-3.5 text-xs font-semibold text-ink transition hover:border-terracotta hover:bg-tag"
            >
              Export Markdown
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex min-h-11 items-center rounded-md border border-hairline bg-surface px-3.5 text-xs font-semibold text-ink transition hover:border-terracotta hover:bg-tag"
            >
              Export CSV
            </button>
            <button
              type="button"
              onClick={handleExportPrintPdf}
              className="btn-editorial-primary inline-flex min-h-11 items-center rounded-md px-3.5 text-xs font-bold transition"
            >
              Export PDF (Cetak)
            </button>
          </div>
        ) : null}
      </div>

      {/* Unified Scanner Input Bar (2 Core Tabs) */}
      <section className="no-print rounded-lg border border-hairline bg-surface p-5 sm:p-6">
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
                  className="block text-sm font-semibold text-slate-200"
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
                    className="font-mono-data min-h-11 min-w-0 flex-1 rounded-xl border border-slate-700 bg-[#060b16] px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-2 focus:outline-teal-400"
                  />
                  <button
                    type="submit"
                    disabled={scanning}
                    className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-teal-500 px-6 py-2.5 text-sm font-extrabold text-slate-950 transition hover:bg-teal-400 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {scanning && scanningType === "website" ? <ButtonSpinner /> : null}
                    <span>
                      {scanning && scanningType === "website"
                        ? "Memindai Website..."
                        : "Pindai Website"}
                    </span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={includeThreatIntel}
                    onChange={(e) => setIncludeThreatIntel(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-600 accent-teal-500"
                  />
                  <span>
                    Gabungkan otomatis dengan pengecekan Threat Intelligence &amp; Redirect Tracer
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
                    className="min-h-11 rounded-lg border border-slate-700 bg-[#060b16] px-3 text-xs font-semibold text-slate-300 transition hover:border-teal-400 hover:text-white disabled:opacity-50"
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
                    className="min-h-11 rounded-lg border border-rose-500/40 bg-rose-950/35 px-3 text-xs font-semibold text-rose-200 transition hover:bg-rose-950/60 disabled:opacity-50"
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
                  className="inline-flex rounded-xl border border-slate-800 bg-[#060b16] p-1"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setThreatMode("single");
                      setError(null);
                    }}
                    className={`min-h-11 rounded-lg px-3.5 text-xs font-bold transition ${
                      threatMode === "single"
                        ? "bg-teal-500 text-slate-950"
                        : "text-slate-300 hover:text-white"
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
                    className={`min-h-11 rounded-lg px-3.5 text-xs font-bold transition ${
                      threatMode === "bulk"
                        ? "bg-teal-500 text-slate-950"
                        : "text-slate-300 hover:text-white"
                    }`}
                  >
                    Cek Massal (Maks 5 IOC)
                  </button>
                </div>

                <span className="text-xs text-slate-400">
                  SSRF Guard aktif + batas 8 detik per indikator.
                </span>
              </div>

              {threatMode === "single" ? (
                <>
                  <div>
                    <label
                      htmlFor="unified-threat-indicator"
                      className="block text-sm font-semibold text-slate-200"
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
                        className="font-mono-data min-h-11 min-w-0 flex-1 rounded-xl border border-slate-700 bg-[#060b16] px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-2 focus:outline-teal-400"
                      />
                      <button
                        type="submit"
                        disabled={scanning}
                        className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-teal-500 px-6 py-2.5 text-sm font-extrabold text-slate-950 transition hover:bg-teal-400 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {scanning && scanningType === "threat" ? <ButtonSpinner /> : null}
                        <span>
                          {scanning && scanningType === "threat"
                            ? "Memeriksa Reputasi..."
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
                      className="min-h-11 rounded-lg border border-amber-500/40 bg-amber-950/35 px-3 text-xs font-semibold text-amber-200 transition hover:bg-amber-950/60 disabled:opacity-50"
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
                      className="min-h-11 rounded-lg border border-slate-700 bg-[#060b16] px-3 text-xs font-semibold text-slate-300 transition hover:border-teal-400 hover:text-white disabled:opacity-50"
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
                      className="block text-sm font-semibold text-slate-200"
                    >
                      Daftar Indikator Massal (pisahkan baris baru atau koma, maks 5 indikator unik)
                    </label>
                    <textarea
                      id="bulk-threat-indicators"
                      rows={4}
                      required
                      value={bulkIndicatorsText}
                      onChange={(e) => setBulkIndicatorsText(e.target.value)}
                      placeholder={"44d88612fea8a8f36de82e1278abb02f\n1.1.1.1\nhttps://example.com"}
                      className="font-mono-data mt-1.5 block w-full rounded-xl border border-slate-700 bg-[#060b16] p-3.5 text-xs leading-relaxed text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-2 focus:outline-teal-400"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={scanning}
                      onClick={() => setBulkIndicatorsText(SAMPLE_BULK_INDICATORS)}
                      className="min-h-11 rounded-lg border border-amber-500/40 bg-amber-950/35 px-3.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-950/60 disabled:opacity-50"
                    >
                      Muat Contoh 3 Indikator Campuran
                    </button>

                    <button
                      type="submit"
                      disabled={scanning}
                      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-teal-500 px-6 py-2.5 text-sm font-extrabold text-slate-950 transition hover:bg-teal-400 disabled:cursor-not-allowed disabled:opacity-60"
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
      </section>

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
            description="Masukkan URL website, alamat IP publik, atau hash berkas (tunggal maupun massal hingga 5 indikator) pada bilah di atas. Laporan celah pasif, audit HTML & SRI, Cookie/CORS, SPF/DMARC, jalur redirect, dan konfigurasi perbaikan siap salin akan muncul di sini."
          />
        ) : null}

        {activeBundle && !scanning ? (
          <div data-assistant-result className="space-y-6">
            {activeBundle.websiteReport ? (
              <WebsiteVulnerabilityPanel
                report={activeBundle.websiteReport}
                scoreDelta={scoreDelta}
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

        {/* Recent Scans (localStorage) with Quick Filter */}
        <section className="no-print rounded-2xl border border-slate-800 bg-[#0b1220]/95 p-5 shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-white">
                Riwayat Scan Terbaru ({recentScans.length})
              </h2>
              <p className="text-xs text-slate-400">
                Disimpan otomatis di browser Anda (localStorage). Klik baris untuk membuka
                kembali laporan lengkapnya.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {recentScans.length >= 2 ? (
                <input
                  type="search"
                  aria-label="Cari riwayat scan"
                  value={recentFilter}
                  onChange={(e) => setRecentFilter(e.target.value)}
                  placeholder="Cari domain, IP, hash..."
                  className="min-h-11 rounded-lg border border-slate-700 bg-[#060b16] px-3 text-xs text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-2 focus:outline-teal-400"
                />
              ) : null}
              {recentScans.length > 0 ? (
                <button
                  type="button"
                  onClick={handleClearAllRecent}
                  className="inline-flex min-h-11 items-center rounded-lg border border-slate-700 px-3 text-xs font-semibold text-slate-300 transition hover:border-rose-400 hover:text-rose-200"
                >
                  Hapus Semua
                </button>
              ) : null}
            </div>
          </div>

          {!hydratedHistory ? (
            <p className="mt-3 text-xs text-slate-400">Memuat riwayat scan lokal...</p>
          ) : recentScans.length === 0 ? (
            <p className="mt-3 rounded-xl border border-dashed border-slate-800 bg-[#060b16] p-4 text-xs text-slate-400">
              Belum ada riwayat scan tersimpan. Jalankan pemindaian pertama Anda di atas.
            </p>
          ) : filteredRecentScans.length === 0 ? (
            <p className="mt-3 rounded-xl border border-slate-800 bg-[#060b16] p-4 text-xs text-slate-400">
              Tidak ada riwayat scan yang cocok dengan kata kunci &quot;{recentFilter}&quot;.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-800/80">
              {filteredRecentScans.map((entry) => {
                const toneClass =
                  entry.statusTone === "safe"
                    ? "bg-emerald-950 text-emerald-300"
                    : entry.statusTone === "warn"
                      ? "bg-amber-950 text-amber-300"
                      : "bg-rose-950 text-rose-300";

                return (
                  <li
                    key={entry.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => handleOpenRecent(entry)}
                      className="flex min-h-11 min-w-0 flex-1 flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition hover:bg-slate-800/45"
                    >
                      <div className="min-w-0">
                        <p className="font-mono-data truncate text-xs font-bold text-white">
                          {entry.targetLabel}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          {new Date(entry.scannedAt).toLocaleString("id-ID")} |{" "}
                          <span className="tabular-nums">{entry.scoreLabel}</span>
                        </p>
                      </div>
                      <span
                        className={`font-mono-data shrink-0 rounded px-2 py-0.5 text-[10px] font-bold uppercase ${toneClass}`}
                      >
                        {entry.badgeText}
                      </span>
                    </button>

                    <button
                      type="button"
                      aria-label={`Hapus riwayat ${entry.targetLabel}`}
                      onClick={() => handleDeleteRecent(entry.id)}
                      className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-slate-800 px-3 text-xs font-semibold text-slate-400 transition hover:border-rose-500/50 hover:text-rose-300"
                    >
                      Hapus
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
