"use client";

import Link from "next/link";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { DeepLinkScanNotice } from "@/components/scan-history/deep-link-banner";
import {
  ModuleVisualStage,
  type ModuleStageState,
} from "@/components/three/module-visual-stage";
import { ButtonSpinner, ErrorStatePanel, LoadingSkeletonRows } from "@/components/ui/state-views";
import { PrefillNotice, useAssistantPrefill } from "@/features/assistant/use-prefill";
import { reportForPrint } from "@/features/data-breach/report-view";
import {
  BREACH_REPORT_STORAGE_KEY,
  DATA_TYPE_LABEL,
  SEVERITIES,
  SEVERITY_LABEL,
  SOURCE_LABEL,
  STATUS_LABEL,
  type BreachFinding,
  type BreachReport,
  type BreachSearchMode,
  type Severity,
} from "@/features/data-breach/types";
import { useDeepLinkedScan } from "@/features/scan-history/use-deep-linked-scan";

const PAGE_SIZE = 50;

/** Severity never relies on colour alone: each level has a glyph and a word. */
const SEVERITY_STYLE: Record<Severity, { glyph: string; badge: string; card: string }> = {
  kritis: {
    glyph: "✕",
    badge:
      "border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]",
    card: "border-[var(--status-danger-border)]",
  },
  tinggi: {
    glyph: "◆",
    badge:
      "border-[var(--accent-tint-border)] bg-[var(--accent-tint-bg)] text-[var(--accent-tint-text)]",
    card: "border-[var(--accent-tint-border)]",
  },
  sedang: {
    glyph: "!",
    badge:
      "border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]",
    card: "border-[var(--status-warn-border)]",
  },
  rendah: {
    glyph: "i",
    badge: "border-hairline bg-tag text-ink",
    card: "border-hairline",
  },
};

function SeverityBadge({ severity }: { severity: Severity }) {
  const style = SEVERITY_STYLE[severity];
  return (
    <span
      className={`font-mono-data inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold ${style.badge}`}
    >
      <span aria-hidden="true">{style.glyph}</span>
      {SEVERITY_LABEL[severity]}
    </span>
  );
}

function PasswordCell({ finding }: { finding: BreachFinding }) {
  if (finding.password) {
    return (
      <div>
        <span className="font-mono-data font-semibold text-ink">{finding.password.masked}</span>
        <span className="block text-xs text-stone">
          {finding.password.length} karakter
          {finding.password.sharedWith
            ? ` · sama dengan ${finding.password.sharedWith} akun lain`
            : ""}
        </span>
      </div>
    );
  }
  if (finding.hashTypes.length) {
    return (
      <span className="font-mono-data text-xs text-ink">
        Hash {finding.hashTypes.join(", ").toUpperCase()}
      </span>
    );
  }
  return <span className="text-xs text-stone">-</span>;
}

function deriveBreachStage(
  loading: boolean,
  report: BreachReport | null,
): { state: ModuleStageState; label?: string; metric?: string } {
  if (loading) return { state: "scanning", label: "MEMERIKSA LOG KEBOCORAN..." };
  if (!report) return { state: "idle" };

  const lunarCount = report.sources.reduce(
    (sum, src) => (src.id === "lunar_infostealer" && src.status === "berhasil" ? sum + src.records : sum),
    0,
  );
  if (report.counts.kritis > 0 || report.counts.tinggi > 0) {
    return {
      state: "danger",
      label: "KEBOCORAN TINGGI TERDETEKSI",
      metric: `${report.counts.kritis + report.counts.tinggi} akun berisiko tinggi`,
    };
  }
  if (report.counts.sedang > 0 || report.counts.rendah > 0 || lunarCount > 0) {
    return {
      state: "warn",
      label: "PAPARAN PERLU TINJAUAN",
      metric:
        lunarCount > 0
          ? `${lunarCount} kejadian infostealer`
          : `${report.findings.length} akun terdampak`,
    };
  }
  if (report.complete) {
    return { state: "safe", label: "TIDAK ADA TEMUAN", metric: "0 akun bocor" };
  }
  return { state: "warn", label: "PEMERIKSAAN PARSIAL" };
}

export function DataBreachWorkspace({
  domains,
  keySet,
  isAdmin,
}: {
  domains: string[];
  keySet: boolean;
  isAdmin: boolean;
}) {
  const [domain, setDomain] = useState(domains[0] ?? "");
  const [mode, setMode] = useState<BreachSearchMode>(keySet ? "osintcat" : "lunar");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<BreachReport | null>(null);
  const [severity, setSeverity] = useState<Severity | "semua">("semua");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [reportError, setReportError] = useState<string | null>(null);
  const [deepLinkNotice, setDeepLinkNotice] = useState<string | null>(null);
  const resultSectionRef = useRef<HTMLElement | null>(null);

  const prefilled = useAssistantPrefill((params) => {
    if (params.get("domain")) setDomain(params.get("domain")!);
  });
  const { loadingDeepLink, deepLinkError } = useDeepLinkedScan((job) => {
    const saved = job.result?.breachReport as BreachReport | undefined;
    if (!saved) return;
    setError(null);
    setReportError(null);
    setDomain(saved.domain);
    setMode(saved.sources.some((s) => s.id === "lunar_infostealer") ? "lunar" : "osintcat");
    setReport(saved);
    setSeverity("semua");
    setQuery("");
    setPage(0);
    setDeepLinkNotice(`Menampilkan riwayat Data Breach untuk ${saved.domain}.`);
    window.setTimeout(() => {
      resultSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  });

  const configured = mode === "lunar" || keySet;
  const aggregateOnly = report?.sources.some((source) => source.id === "lunar_infostealer");

  async function search(body: { domain: string; demo?: boolean; mode?: BreachSearchMode }) {
    setError(null);
    setReportError(null);
    setDeepLinkNotice(null);
    setLoading(true);
    setReport(null);
    try {
      const response = await fetch("/api/modules/data-breach", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await response.json()) as {
        data?: BreachReport;
        error?: { message?: string };
      };
      if (!response.ok || !json.data) {
        throw new Error(json.error?.message ?? "Pencarian kebocoran data gagal.");
      }
      setReport(json.data);
      setSeverity("semua");
      setQuery("");
      setPage(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi gangguan jaringan.");
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!configured || loading) return;
    if (!domain.trim()) {
      setError("Masukkan domain instansi, misalnya instansi.go.id.");
      return;
    }
    void search({ domain: domain.trim(), mode });
  }

  function openReport() {
    if (!report) return;
    setReportError(null);
    try {
      window.sessionStorage.setItem(
        BREACH_REPORT_STORAGE_KEY,
        JSON.stringify(reportForPrint(report)),
      );
    } catch {
      setReportError("Laporan terlalu besar untuk disiapkan di browser ini.");
      return;
    }
    void fetch("/api/modules/data-breach/export", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        reportId: report.id,
        domain: report.domain,
        demo: report.demo,
        counts: report.counts,
      }),
    }).catch(() => undefined);
    if (!window.open("/report/data-breach", "_blank")) {
      setReportError("Tab laporan diblokir browser. Izinkan pop-up untuk situs ini lalu coba lagi.");
    }
  }

  const filtered = useMemo(() => {
    if (!report) return [];
    const q = query.trim().toLowerCase();
    return report.findings.filter(
      (f) =>
        (severity === "semua" || f.severity === severity) &&
        (!q ||
          f.account.toLowerCase().includes(q) ||
          (f.name ?? "").toLowerCase().includes(q)),
    );
  }, [report, severity, query]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const shown = filtered.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);

  const stage = deriveBreachStage(loading, report);
  const stageCaption = report
    ? `Domain: ${report.domain} (${report.demo ? "Data contoh" : mode.toUpperCase()})`
    : domain.trim()
      ? `Target domain: ${domain.trim()}`
      : "Siap memeriksa paparan domain instansi";

  return (
    <div className="space-y-6">
      <PrefillNotice show={prefilled} />
      <DeepLinkScanNotice
        loading={loadingDeepLink}
        error={deepLinkError}
        notice={deepLinkNotice}
      />

      {/* Editorial Module Header */}
      <header className="module-enter flex flex-col gap-3 border-b border-hairline pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-terracotta uppercase">
            Modul 07 // Pemantauan Kebocoran Kredensial
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Data Breach Monitor
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-stone">
            Cari indikasi kebocoran untuk domain instansi. Gunakan Lunar untuk ringkasan paparan
            infostealer gratis, atau OsintCat untuk temuan per akun dengan kata sandi tersamarkan.
          </p>
        </div>

        <Link
          href="/dashboard/riwayat"
          className="btn-editorial-secondary inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-md px-3.5 text-xs font-semibold transition"
        >
          <span>Riwayat Scan</span>
          <span aria-hidden="true">&rarr;</span>
        </Link>
      </header>

      {!configured ? (
        <p
          role="status"
          className="rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-4 py-3 text-sm text-[var(--status-warn-text)]"
        >
          Kunci <code className="font-mono-data font-bold">OSINTCAT_API_KEY</code> belum diisi,
          jadi pencarian OsintCat belum bisa berjalan. Mode Lunar dan Data Contoh tetap bisa
          digunakan.
        </p>
      ) : null}

      {/* 12-Column Asymmetric Hero: Form (7 cols) + Live 3D Vault Stage (5 cols) */}
      <div className="grid items-stretch gap-5 lg:grid-cols-12">
        <form
          onSubmit={handleSubmit}
          className="module-enter-delay-1 flex flex-col justify-between space-y-5 rounded-lg border border-hairline bg-surface p-5 sm:p-6 lg:col-span-7"
        >
          <div className="space-y-4">
            <div>
              <label
                htmlFor="breach-mode"
                className="block text-xs font-semibold text-ink"
              >
                Sumber pencarian
              </label>
              <select
                id="breach-mode"
                value={mode}
                disabled={loading}
                onChange={(e) =>
                  setMode(e.target.value === "lunar" ? "lunar" : "osintcat")
                }
                className="mt-1.5 block min-h-11 w-full rounded-md border border-hairline bg-canvas px-3.5 py-2 text-sm text-ink transition focus:border-terracotta focus:outline-none"
              >
                <option value="lunar">Lunar: log infostealer (gratis)</option>
                <option value="osintcat" disabled={!keySet}>
                  OsintCat: detail per akun{keySet ? "" : " (perlu kunci API)"}
                </option>
              </select>
              <p className="mt-1.5 text-xs text-stone">
                {mode === "lunar"
                  ? "Lunar menerima nama domain dan mengembalikan jumlah kejadian 12 bulan terakhir, tanpa detail akun."
                  : "Setiap pencarian memakai 2 lookup OsintCat dengan penyamaran kata sandi otomatis."}
              </p>
            </div>

            <div>
              <label
                htmlFor="breach-domain"
                className="block text-xs font-semibold text-ink"
              >
                Domain instansi
              </label>
              <input
                id="breach-domain"
                type="text"
                list="breach-domains"
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                placeholder="mis. instansi.go.id"
                autoComplete="off"
                spellCheck={false}
                className="font-mono-data mt-1.5 block min-h-11 w-full rounded-md border border-hairline bg-canvas px-3.5 py-2 text-sm text-ink placeholder:text-stone transition focus:border-terracotta focus:outline-none"
              />
              <datalist id="breach-domains">
                {domains.map((d) => (
                  <option key={d} value={d} />
                ))}
              </datalist>
              <p className="mt-1.5 text-xs text-stone">
                {mode === "lunar"
                  ? "Masukkan domain organisasi atau subdomainnya. Domain tidak harus terdaftar."
                  : isAdmin
                    ? "Sebagai Admin SOC, ketik domain organisasi mana pun (bukan akhiran umum seperti go.id); setiap pencarian dicatat di log audit."
                    : "Masukkan domain organisasi atau subdomainnya (bukan akhiran umum seperti go.id); setiap pencarian dicatat di log audit."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={loading || !configured}
              data-assistant-action="run"
              data-assistant-label="Cari kebocoran data domain"
              className="btn-editorial-primary inline-flex min-h-11 items-center gap-2 rounded-md px-5 py-2 text-xs font-bold tracking-[0.12em] uppercase transition disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading ? <ButtonSpinner /> : null}
              <span>{loading ? "Memeriksa Kebocoran..." : "Cari Kebocoran"}</span>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void search({ domain: "", demo: true })}
              className="btn-editorial-secondary inline-flex min-h-11 items-center rounded-md px-4 py-2 text-xs font-semibold transition disabled:opacity-50"
            >
              Coba Data Contoh
            </button>
          </div>
        </form>

        <div className="lg:col-span-5">
          <ModuleVisualStage
            variant="data_breach"
            state={stage.state}
            statusLabel={stage.label}
            caption={stageCaption}
            metricLabel={stage.metric}
          />
        </div>
      </div>

      {loading ? (
        <div className="module-scan-bar rounded-lg border border-hairline bg-surface p-4">
          <LoadingSkeletonRows rows={3} label="Memeriksa basis data kebocoran dan log infostealer..." />
        </div>
      ) : null}

      {error ? <ErrorStatePanel title="Pencarian kebocoran gagal" message={error} /> : null}

      {report ? (
        <section
          ref={resultSectionRef}
          data-assistant-private
          aria-label="Hasil Data Breach"
          className="module-enter space-y-5"
        >
          {report.demo ? (
            <p className="rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-4 py-2.5 text-sm font-semibold text-[var(--status-warn-text)]">
              DATA CONTOH: semua akun dan angka di bawah ini fiktif ({report.domain}).
            </p>
          ) : null}

          <div
            className={`rounded-lg border px-5 py-4 ${
              report.complete
                ? "border-[var(--status-safe-border)] bg-[var(--status-safe-bg)]/55"
                : "border-[var(--status-warn-border)] bg-[var(--status-warn-bg)]/60"
            }`}
          >
            <p className="font-mono-data text-xs font-semibold tracking-wider text-stone uppercase">
              Kesimpulan · {report.domain} · {report.id}
            </p>
            <p className="mt-1 text-base font-semibold text-ink">
              <span aria-hidden="true">{report.complete ? "✓ " : "! "}</span>
              {report.conclusion}
            </p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {report.sources.map((s) => (
                <li
                  key={s.id}
                  title={s.message}
                  className="rounded-md border border-hairline bg-surface px-3 py-1.5 text-xs text-ink"
                >
                  {SOURCE_LABEL[s.id]}: <strong>{STATUS_LABEL[s.status]}</strong>
                  {s.id === "lunar_infostealer"
                    ? (s.status === "berhasil" || s.status === "tidak_ada_hasil") &&
                      ` · ${s.records} kejadian`
                    : s.records > 0 && ` · ${s.records} catatan`}
                  <span className="block text-[11px] text-stone">{s.message}</span>
                </li>
              ))}
            </ul>
            {report.capped ? (
              <p className="mt-2 text-xs text-[var(--status-warn-text)]">
                Hasil dibatasi 5.000 catatan per sumber.
              </p>
            ) : null}
          </div>

          {!aggregateOnly ? (
            <div className="grid gap-3 sm:grid-cols-4">
              {SEVERITIES.map((s) => (
                <div
                  key={s}
                  className={`rounded-lg border bg-surface px-4 py-3.5 transition hover:-translate-y-0.5 ${SEVERITY_STYLE[s].card}`}
                >
                  <SeverityBadge severity={s} />
                  <p className="font-mono-data mt-2 text-2xl font-bold text-ink tabular-nums">
                    {report.counts[s]}
                  </p>
                  <p className="text-xs text-stone">akun</p>
                </div>
              ))}
            </div>
          ) : null}

          {report.generalActions.length ? (
            <div className="rounded-lg border border-hairline bg-surface px-5 py-4">
              <h2 className="text-sm font-bold text-ink">Tindakan umum</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-stone">
                {report.generalActions.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={openReport}
              className="btn-editorial-primary inline-flex min-h-11 items-center rounded-md px-5 py-2 text-xs font-bold tracking-[0.12em] uppercase transition"
            >
              Buat Laporan PDF
            </button>
            {reportError ? (
              <p role="alert" className="text-sm text-[var(--status-danger-text)]">
                {reportError}
              </p>
            ) : null}
          </div>

          {report.findings.length ? (
            <div className="rounded-lg border border-hairline bg-surface p-4 sm:p-5">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label htmlFor="breach-filter" className="block text-xs font-semibold text-ink">
                    Tingkat bahaya
                  </label>
                  <select
                    id="breach-filter"
                    value={severity}
                    onChange={(e) => {
                      setSeverity(e.target.value as Severity | "semua");
                      setPage(0);
                    }}
                    className="mt-1 min-h-11 rounded-md border border-hairline bg-canvas px-3 text-sm text-ink"
                  >
                    <option value="semua">Semua</option>
                    {SEVERITIES.map((s) => (
                      <option key={s} value={s}>
                        {SEVERITY_LABEL[s]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="min-w-56 flex-1">
                  <label htmlFor="breach-search" className="block text-xs font-semibold text-ink">
                    Cari akun
                  </label>
                  <input
                    id="breach-search"
                    type="search"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setPage(0);
                    }}
                    placeholder="Ketik email atau nama..."
                    className="mt-1 block min-h-11 w-full rounded-md border border-hairline bg-canvas px-3 text-sm text-ink placeholder:text-stone"
                  />
                </div>
                <p className="font-mono-data tabular-nums text-xs text-stone">
                  {filtered.length} dari {report.findings.length} akun
                </p>
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[960px] text-left text-sm">
                  <thead className="text-xs tracking-wider text-stone uppercase">
                    <tr className="border-b border-hairline">
                      <th className="py-2.5 pr-3">Akun</th>
                      <th className="py-2.5 pr-3">Bahaya</th>
                      <th className="py-2.5 pr-3">Data bocor</th>
                      <th className="py-2.5 pr-3">Kata sandi</th>
                      <th className="py-2.5 pr-3">Sistem / sumber</th>
                      <th className="py-2.5 pr-3">Terakhir</th>
                      <th className="py-2.5">Tindakan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((f) => (
                      <tr
                        key={f.account}
                        className="border-b border-hairline align-top transition hover:bg-canvas/70"
                      >
                        <td className="py-2.5 pr-3">
                          <span className="font-mono-data font-medium break-all text-ink">
                            {f.account}
                          </span>
                          {f.name ? <span className="block text-xs text-stone">{f.name}</span> : null}
                          {f.phoneMasked ? (
                            <span className="font-mono-data block text-xs text-stone">
                              {f.phoneMasked}
                            </span>
                          ) : null}
                        </td>
                        <td className="py-2.5 pr-3">
                          <SeverityBadge severity={f.severity} />
                        </td>
                        <td className="py-2.5 pr-3 text-xs text-stone">
                          {f.dataTypes.map((t) => DATA_TYPE_LABEL[t]).join(", ")}
                        </td>
                        <td className="py-2.5 pr-3">
                          <PasswordCell finding={f} />
                        </td>
                        <td className="py-2.5 pr-3 text-xs text-stone">
                          {f.systems.map((s) => (
                            <span key={s} className="font-mono-data block break-all text-ink">
                              {s}
                            </span>
                          ))}
                          {f.sources.join(", ")}
                        </td>
                        <td className="font-mono-data py-2.5 pr-3 text-xs whitespace-nowrap text-stone">
                          {f.lastSeen ?? "-"}
                        </td>
                        <td className="py-2.5 text-xs text-stone">
                          <ul className="list-disc space-y-0.5 pl-4">
                            {f.actions.map((a) => (
                              <li key={a}>{a}</li>
                            ))}
                          </ul>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {pages > 1 ? (
                <div className="mt-4 flex items-center gap-3 text-sm text-ink">
                  <button
                    type="button"
                    disabled={page === 0}
                    onClick={() => setPage((p) => p - 1)}
                    className="btn-editorial-secondary min-h-11 rounded-md px-3.5 text-xs font-semibold disabled:opacity-40"
                  >
                    Sebelumnya
                  </button>
                  <span className="font-mono-data tabular-nums text-xs text-stone">
                    Halaman {page + 1} dari {pages}
                  </span>
                  <button
                    type="button"
                    disabled={page >= pages - 1}
                    onClick={() => setPage((p) => p + 1)}
                    className="btn-editorial-secondary min-h-11 rounded-md px-3.5 text-xs font-semibold disabled:opacity-40"
                  >
                    Berikutnya
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
