"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FeatureHistorySection,
  type HistoryRow,
} from "@/app/dashboard/riwayat/feature-history-section";
import { UserScopeFilter } from "@/components/access/user-scope-filter";
import { AskDianButton } from "@/components/assistant/ask-dian-button";
import {
  EmptyStatePanel,
  ErrorStatePanel,
  LoadingSkeletonRows,
} from "@/components/ui/state-views";
import { historySpoken } from "@/features/assistant/dian-speech";
import { toScanHistoryCsv } from "@/features/scan-history/csv";
import { SCAN_MODULE_LABEL } from "@/features/scan-history/labels";
import {
  featureWorkspacePath,
  groupRowsByFeature,
} from "@/features/scan-history/routes";
import type {
  ScanSeverity,
  ScanSummaryModule,
} from "@/features/scan-history/summarize";

// OSINT Identitas is not here: its lookups are not kept as history.
const ACTIVE_FEATURE_TABS: readonly ScanSummaryModule[] = [
  "osint_phishing",
  "qr_phishing",
  "malware_scan",
  "web_security",
  "os_hardening",
  "data_breach",
];

const SEVERITY_OPTIONS: Array<{ value: "" | ScanSeverity; label: string }> = [
  { value: "", label: "Semua Severity" },
  { value: "critical", label: "Kritis" },
  { value: "high", label: "Tinggi" },
  { value: "medium", label: "Sedang" },
  { value: "low", label: "Rendah" },
];

const FETCH_LIMIT = 200;
const FIELD_CLASS =
  "mt-1 block min-h-11 w-full rounded-md border border-hairline bg-canvas px-3 py-2 text-sm text-ink";

function downloadCsv(rows: HistoryRow[]) {
  const csv = toScanHistoryCsv(
    rows.map((row) => ({
      completedAt: row.completed_at ?? row.created_at,
      summary: row.summary,
      caseCode: row.caseCode,
    })),
  );
  // The BOM makes Excel read the file as UTF-8.
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `riwayat-scan-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export function RiwayatClient({
  isAdmin,
  initialUser,
}: {
  isAdmin: boolean;
  initialUser: string;
}) {
  const [userFilter, setUserFilter] = useState(initialUser);
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [featureFilter, setFeatureFilter] = useState<"all" | ScanSummaryModule>("all");
  const [severityFilter, setSeverityFilter] = useState<"" | ScanSeverity>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [pageByFeature, setPageByFeature] = useState<
    Partial<Record<ScanSummaryModule, number>>
  >({});
  const inFlight = useRef<AbortController | null>(null);
  const [filing, setFiling] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const fetchRows = useCallback(async () => {
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: String(FETCH_LIMIT) });
      if (severityFilter) params.set("severity", severityFilter);
      if (isAdmin && userFilter) params.set("user", userFilter);
      const response = await fetch(`/api/modules/jobs?${params.toString()}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const body = (await response.json().catch(() => ({}))) as {
        data?: HistoryRow[];
        error?: { message?: string };
      };
      if (!response.ok) {
        throw new Error(
          body.error?.message ?? "Riwayat scan gagal dimuat. Coba lagi.",
        );
      }
      setRows(body.data ?? []);
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(
        err instanceof Error
          ? err.message
          : "Riwayat scan gagal dimuat. Coba lagi.",
      );
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [severityFilter, isAdmin, userFilter]);

  useEffect(() => {
    void fetchRows();
    return () => inFlight.current?.abort();
  }, [fetchRows]);

  const searchedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (row) =>
        row.summary.title.toLowerCase().includes(q) ||
        row.summary.target.toLowerCase().includes(q) ||
        (row.caseCode?.toLowerCase().includes(q) ?? false) ||
        SCAN_MODULE_LABEL[row.summary.module].toLowerCase().includes(q),
    );
  }, [rows, searchQuery]);

  const countsByFeature = useMemo(() => {
    const counts = new Map<ScanSummaryModule, number>();
    for (const row of searchedRows) {
      counts.set(row.summary.module, (counts.get(row.summary.module) ?? 0) + 1);
    }
    return counts;
  }, [searchedRows]);

  const visibleRows = useMemo(() => {
    if (featureFilter === "all") return searchedRows;
    return searchedRows.filter((row) => row.summary.module === featureFilter);
  }, [searchedRows, featureFilter]);

  const groupedSections = useMemo(
    () => groupRowsByFeature(visibleRows),
    [visibleRows],
  );

  const extraFeatureTabs = useMemo(() => {
    const extras: ScanSummaryModule[] = [];
    for (const key of ["network_anomaly", "other"] as const) {
      if ((countsByFeature.get(key) ?? 0) > 0) extras.push(key);
    }
    return extras;
  }, [countsByFeature]);

  const hasFilter = Boolean(
    featureFilter !== "all" || severityFilter || searchQuery.trim(),
  );

  async function fileAsCase(scanJobId: string) {
    setFiling(scanJobId);
    setFileError(null);
    try {
      const response = await fetch("/api/cases", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scanJobId }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!response.ok && response.status !== 409) {
        throw new Error(body.error?.message ?? "Kasus gagal dibuat. Coba lagi.");
      }
      await fetchRows();
    } catch (err) {
      setFileError(
        err instanceof Error ? err.message : "Kasus gagal dibuat. Coba lagi.",
      );
    } finally {
      setFiling(null);
    }
  }

  function handleDeleted(jobId: string) {
    setRows((current) => current.filter((item) => item.id !== jobId));
  }

  function handleFeatureChange(next: "all" | ScanSummaryModule) {
    setFeatureFilter(next);
    if (next !== "all") {
      setPageByFeature((prev) => ({ ...prev, [next]: 1 }));
    }
  }

  function resetAllFilters() {
    setFeatureFilter("all");
    setSeverityFilter("");
    setSearchQuery("");
    setPageByFeature({});
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 border-b border-hairline pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-terracotta uppercase">
            Lintas Modul
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Riwayat Scan
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-stone">
            Seluruh riwayat dari Phishing &amp; Email, QR Phishing, Malware, Web
            Security, OS Hardening, dan Data Breach dipisahkan rapi per fitur (10 baris
            per halaman). Pencarian OSINT Identitas tidak disimpan di sini. Klik temuan untuk langsung membuka hasilnya di
            halaman fitur terkait.
          </p>
          <div className="mt-3 max-w-md">
            <UserScopeFilter
              isAdmin={isAdmin}
              value={userFilter}
              onChange={(nextUser) => {
                setUserFilter(nextUser);
                setPageByFeature({});
              }}
              subject="riwayat scan"
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <AskDianButton
            text={() =>
              historySpoken(
                visibleRows.map((row) => row.summary),
                hasFilter,
              )
            }
            disabled={loading}
          />
          <button
            type="button"
            onClick={() => downloadCsv(visibleRows)}
            disabled={loading || visibleRows.length === 0}
            className="btn-editorial-primary inline-flex min-h-11 items-center justify-center rounded-md px-4 py-2 text-xs font-bold tracking-[0.12em] uppercase transition disabled:cursor-not-allowed disabled:opacity-50"
          >
            Unduh CSV
          </button>
        </div>
      </div>

      {/* Filter Bar & Feature Selector */}
      <div className="space-y-4 rounded-lg border border-hairline bg-surface p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="riwayat-search"
              className="block text-xs font-semibold text-ink"
            >
              Cari Target atau Judul Temuan
            </label>
            <input
              id="riwayat-search"
              type="search"
              value={searchQuery}
              onChange={(event) => {
                setSearchQuery(event.target.value);
                setPageByFeature({});
              }}
              placeholder="Contoh: instansi.go.id, invoice.pdf, KS-2026..."
              className={FIELD_CLASS}
            />
          </div>
          <div>
            <label
              htmlFor="riwayat-severity"
              className="block text-xs font-semibold text-ink"
            >
              Severity
            </label>
            <select
              id="riwayat-severity"
              value={severityFilter}
              onChange={(event) => {
                setSeverityFilter(event.target.value as "" | ScanSeverity);
                setPageByFeature({});
              }}
              className={FIELD_CLASS}
            >
              {SEVERITY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <p className="mb-2 text-xs font-semibold text-ink">Filter per Fitur</p>
          <div
            role="group"
            aria-label="Filter riwayat berdasarkan fitur"
            className="flex flex-wrap gap-2"
          >
            <button
              type="button"
              onClick={() => handleFeatureChange("all")}
              aria-pressed={featureFilter === "all"}
              className={`inline-flex min-h-11 items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-semibold transition ${
                featureFilter === "all"
                  ? "btn-editorial-primary border-transparent"
                  : "border-hairline bg-canvas text-ink hover:border-terracotta hover:bg-tag"
              }`}
            >
              <span>Semua Fitur</span>
              <span className="font-mono-data tabular-nums opacity-85">
                ({searchedRows.length})
              </span>
            </button>

            {[...ACTIVE_FEATURE_TABS, ...extraFeatureTabs].map((mod) => {
              const count = countsByFeature.get(mod) ?? 0;
              const active = featureFilter === mod;
              return (
                <button
                  key={mod}
                  type="button"
                  onClick={() => handleFeatureChange(mod)}
                  aria-pressed={active}
                  className={`inline-flex min-h-11 items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? "btn-editorial-primary border-transparent"
                      : "border-hairline bg-canvas text-ink hover:border-terracotta hover:bg-tag"
                  }`}
                >
                  <span>{SCAN_MODULE_LABEL[mod]}</span>
                  <span className="font-mono-data tabular-nums opacity-85">
                    ({count})
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {loading ? (
        <LoadingSkeletonRows rows={5} label="Memuat riwayat scan..." />
      ) : error ? (
        <ErrorStatePanel
          title="Riwayat scan gagal dimuat"
          message={error}
          onRetry={() => void fetchRows()}
        />
      ) : groupedSections.length === 0 ? (
        featureFilter !== "all" && !severityFilter && !searchQuery.trim() ? (
          <EmptyStatePanel
            title={`Belum ada riwayat untuk ${SCAN_MODULE_LABEL[featureFilter]}`}
            description="Jalankan pemindaian pada fitur ini terlebih dahulu. Hasilnya akan muncul otomatis di sini."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Link
                  href={featureWorkspacePath(featureFilter)}
                  className="btn-editorial-primary inline-flex min-h-11 items-center rounded-md px-4 py-2 text-sm font-semibold"
                >
                  Buka {SCAN_MODULE_LABEL[featureFilter]}
                </Link>
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="btn-editorial-secondary inline-flex min-h-11 items-center rounded-md px-4 py-2 text-sm font-semibold"
                >
                  Lihat Semua Fitur
                </button>
              </div>
            }
          />
        ) : hasFilter ? (
          <EmptyStatePanel
            title="Tidak ada hasil untuk filter ini"
            description="Ubah pilihan fitur, severity, atau kata kunci pencarian untuk melihat hasil scan lain."
            action={
              <button
                type="button"
                onClick={resetAllFilters}
                className="btn-editorial-secondary inline-flex min-h-11 items-center rounded-md px-4 py-2 text-sm font-semibold"
              >
                Hapus Filter
              </button>
            }
          />
        ) : (
          <EmptyStatePanel
            title="Belum ada hasil scan"
            description="Jalankan scan dari salah satu fitur. Hasilnya akan dikelompokkan rapi per fitur di sini."
            action={
              <Link
                href="/dashboard"
                className="btn-editorial-primary inline-flex min-h-11 items-center rounded-md px-4 py-2 text-sm font-semibold"
              >
                Buka Daftar Modul
              </Link>
            }
          />
        )
      ) : (
        <div className="space-y-6">
          <p className="font-mono-data tabular-nums text-xs text-stone" aria-live="polite">
            Total {visibleRows.length} riwayat dalam {groupedSections.length} tabel fitur
            {rows.length === FETCH_LIMIT
              ? ` (menampilkan ${FETCH_LIMIT} scan terbaru)`
              : ""}
          </p>

          {fileError ? (
            <p
              role="alert"
              className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-sm text-[var(--status-danger-text)]"
            >
              {fileError}
            </p>
          ) : null}

          {groupedSections.map((group) => (
            <FeatureHistorySection
              key={group.module}
              module={group.module}
              rows={group.rows}
              page={pageByFeature[group.module] ?? 1}
              onPageChange={(nextPage) =>
                setPageByFeature((prev) => ({
                  ...prev,
                  [group.module]: nextPage,
                }))
              }
              filingId={filing}
              onFileAsCase={(scanJobId) => void fileAsCase(scanJobId)}
              onDeleted={handleDeleted}
            />
          ))}
        </div>
      )}
    </div>
  );
}
