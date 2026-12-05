"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { SeverityBadge } from "@/components/ui/badges";
import { EmptyStatePanel, ErrorStatePanel, LoadingSkeletonRows } from "@/components/ui/state-views";
import { toScanHistoryCsv } from "@/features/scan-history/csv";
import { SCAN_MODULE_LABEL, VERDICT_LABEL, formatScanTime } from "@/features/scan-history/labels";
import type { ScanSeverity, ScanSummary } from "@/features/scan-history/summarize";

interface HistoryRow {
  id: string;
  created_at: string;
  completed_at: string | null;
  caseId: string | null;
  summary: ScanSummary;
}

const MODULE_OPTIONS = [
  { value: "", label: "Semua Modul" },
  { value: "osint_phishing", label: "Phishing & Email" },
  { value: "malware_scan", label: "Malware" },
  { value: "web_security", label: "Web Security & QR" },
  { value: "os_hardening", label: "OS Hardening" },
] as const;

const SEVERITY_OPTIONS: Array<{ value: "" | ScanSeverity; label: string }> = [
  { value: "", label: "Semua Severity" },
  { value: "critical", label: "Kritis" },
  { value: "high", label: "Tinggi" },
  { value: "medium", label: "Sedang" },
  { value: "low", label: "Rendah" },
];

const PAGE_SIZE = 100;
const FIELD_CLASS = "mt-1 block min-h-11 w-full rounded-md border border-hairline bg-canvas px-3 py-2 text-sm text-ink";

function downloadCsv(rows: HistoryRow[]) {
  const csv = toScanHistoryCsv(rows.map((row) => ({ completedAt: row.completed_at, summary: row.summary, caseCode: null })));
  // The BOM makes Excel read the file as UTF-8.
  const blob = new Blob([`﻿${csv}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `riwayat-scan-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export function RiwayatClient() {
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [moduleFilter, setModuleFilter] = useState("");
  const [severityFilter, setSeverityFilter] = useState<"" | ScanSeverity>("");
  const inFlight = useRef<AbortController | null>(null);

  const fetchRows = useCallback(async () => {
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
      if (moduleFilter) params.set("module", moduleFilter);
      if (severityFilter) params.set("severity", severityFilter);
      const response = await fetch(`/api/modules/jobs?${params.toString()}`, { cache: "no-store", signal: controller.signal });
      const body = (await response.json().catch(() => ({}))) as { data?: HistoryRow[]; error?: { message?: string } };
      if (!response.ok) throw new Error(body.error?.message ?? "Riwayat scan gagal dimuat. Coba lagi.");
      setRows(body.data ?? []);
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : "Riwayat scan gagal dimuat. Coba lagi.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [moduleFilter, severityFilter]);

  useEffect(() => {
    void fetchRows();
    return () => inFlight.current?.abort();
  }, [fetchRows]);

  const hasFilter = Boolean(moduleFilter || severityFilter);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 border-b border-hairline pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-terracotta uppercase">Lintas Modul</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink sm:text-3xl">Riwayat Scan</h1>
          <p className="mt-1 text-sm text-stone">
            Semua hasil scan dari Phishing, Malware, Web Security, QR, dan OS Hardening di satu tempat, diurutkan dari yang terbaru.
          </p>
        </div>
        <button
          type="button"
          onClick={() => downloadCsv(rows)}
          disabled={loading || rows.length === 0}
          className="btn-editorial-primary inline-flex min-h-11 items-center justify-center rounded-md px-4 py-2 text-xs font-bold tracking-[0.12em] uppercase transition disabled:cursor-not-allowed disabled:opacity-50"
        >
          Unduh CSV
        </button>
      </div>

      <div className="grid gap-3 rounded-lg border border-hairline bg-surface p-4 sm:grid-cols-2">
        <div>
          <label htmlFor="riwayat-module" className="block text-xs font-semibold text-ink">Modul</label>
          <select id="riwayat-module" value={moduleFilter} onChange={(event) => setModuleFilter(event.target.value)} className={FIELD_CLASS}>
            {MODULE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="riwayat-severity" className="block text-xs font-semibold text-ink">Severity</label>
          <select
            id="riwayat-severity"
            value={severityFilter}
            onChange={(event) => setSeverityFilter(event.target.value as "" | ScanSeverity)}
            className={FIELD_CLASS}
          >
            {SEVERITY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </div>
      </div>

      {loading ? (
        <LoadingSkeletonRows rows={5} label="Memuat riwayat scan..." />
      ) : error ? (
        <ErrorStatePanel title="Riwayat scan gagal dimuat" message={error} onRetry={() => void fetchRows()} />
      ) : rows.length === 0 ? (
        hasFilter ? (
          <EmptyStatePanel
            title="Tidak ada hasil untuk filter ini"
            description="Ubah pilihan modul atau severity untuk melihat hasil scan lain."
            action={
              <button
                type="button"
                onClick={() => { setModuleFilter(""); setSeverityFilter(""); }}
                className="btn-editorial-secondary inline-flex min-h-11 items-center rounded-md px-4 py-2 text-sm font-semibold"
              >
                Hapus Filter
              </button>
            }
          />
        ) : (
          <EmptyStatePanel
            title="Belum ada hasil scan"
            description="Jalankan scan dari salah satu modul. Hasilnya akan muncul di sini."
            action={
              <Link href="/dashboard" className="btn-editorial-primary inline-flex min-h-11 items-center rounded-md px-4 py-2 text-sm font-semibold">
                Buka Daftar Modul
              </Link>
            }
          />
        )
      ) : (
        <>
          <p className="font-mono-data text-xs text-stone" aria-live="polite">
            {rows.length} hasil{rows.length === PAGE_SIZE ? ` (menampilkan ${PAGE_SIZE} terbaru)` : ""}
          </p>

          <ul className="space-y-3 md:hidden">
            {rows.map((row) => (
              <li key={row.id} className="rounded-lg border border-hairline bg-surface p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono-data rounded border border-hairline bg-tag px-2 py-0.5 text-[11px] font-semibold text-ink">
                    {SCAN_MODULE_LABEL[row.summary.module]}
                  </span>
                  <SeverityBadge severity={row.summary.severity} />
                </div>
                <p className="mt-2.5 text-sm font-bold break-words text-ink">{row.summary.title}</p>
                <p className="font-mono-data mt-1 text-xs break-all text-stone">{row.summary.target}</p>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <dt className="text-stone">Verdict</dt>
                    <dd className="font-semibold text-ink">{VERDICT_LABEL[row.summary.verdict]}</dd>
                  </div>
                  <div>
                    <dt className="text-stone">Selesai</dt>
                    <dd className="font-mono-data text-ink">{formatScanTime(row.completed_at)}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>

          <div className="hidden overflow-hidden rounded-lg border border-hairline bg-surface md:block">
            <table className="w-full table-fixed border-collapse text-left text-sm">
              <caption className="sr-only">Riwayat scan lintas modul</caption>
              <thead>
                <tr className="border-b border-hairline bg-canvas text-xs font-semibold text-stone uppercase">
                  <th scope="col" className="w-40 px-4 py-3">Selesai</th>
                  <th scope="col" className="w-36 px-4 py-3">Modul</th>
                  <th scope="col" className="px-4 py-3">Temuan</th>
                  <th scope="col" className="w-32 px-4 py-3">Verdict</th>
                  <th scope="col" className="w-28 px-4 py-3">Severity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="font-mono-data px-4 py-3 align-top text-xs text-stone">{formatScanTime(row.completed_at)}</td>
                    <td className="px-4 py-3 align-top text-xs font-semibold text-ink">{SCAN_MODULE_LABEL[row.summary.module]}</td>
                    <td className="px-4 py-3 align-top">
                      <p className="font-semibold break-words text-ink">{row.summary.title}</p>
                      <p className="font-mono-data mt-0.5 text-[11px] break-all text-stone">{row.summary.target}</p>
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-ink">{VERDICT_LABEL[row.summary.verdict]}</td>
                    <td className="px-4 py-3 align-top"><SeverityBadge severity={row.summary.severity} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
