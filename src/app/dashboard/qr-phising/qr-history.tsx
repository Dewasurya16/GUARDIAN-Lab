"use client";

import { useState } from "react";
import { CARD, SECONDARY_BUTTON, VERDICT_STYLE } from "@/app/dashboard/qr-phising/ui";
import { DeleteScanButton } from "@/components/scan-history/delete-scan-button";
import { ErrorStatePanel, LoadingSkeletonRows } from "@/components/ui/state-views";
import { VERDICT_TEXT } from "@/features/qr-phishing/labels";
import type { QrHistoryEntry } from "@/features/qr-phishing/use-qr-scan";
import type { IocVerdict } from "@/lib/schemas/security";

const FILTERS: Array<IocVerdict | "all"> = ["all", "malicious", "suspicious", "benign", "unknown"];

interface QrHistoryProps {
  entries: QrHistoryEntry[];
  loading: boolean;
  error: string | null;
  onReload: () => void;
  onOpen: (entry: QrHistoryEntry) => void;
  onDeleted: (id: string) => void;
}

export function QrHistory({ entries, loading, error, onReload, onOpen, onDeleted }: QrHistoryProps) {
  const [filter, setFilter] = useState<IocVerdict | "all">("all");
  const visible = entries.filter((entry) => filter === "all" || entry.report.verdict === filter);

  return (
    <section className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-white">Riwayat pemeriksaan QR</h2>
          <p className="text-xs text-slate-400">Sampai 20 pemeriksaan terakhir</p>
        </div>
        <button type="button" onClick={onReload} className={SECONDARY_BUTTON}>
          Muat Ulang
        </button>
      </div>

      {error ? (
        <div className="mt-3">
          <ErrorStatePanel title="Gagal memuat riwayat" message={error} onRetry={onReload} />
        </div>
      ) : loading ? (
        <div className="mt-3">
          <LoadingSkeletonRows rows={2} label="Memuat riwayat QR..." />
        </div>
      ) : entries.length === 0 ? (
        <p className="mt-3 text-sm text-slate-400">
          Belum ada tautan QR yang diperiksa. Hasil pemeriksaan akan muncul di sini.
        </p>
      ) : (
        <>
          <div role="group" aria-label="Saring riwayat menurut hasil" className="mt-3 flex flex-wrap gap-2">
            {/* Empty categories are left out, except the one currently selected. */}
            {FILTERS.filter(
              (value) => value === "all" || value === filter || entries.some((e) => e.report.verdict === value),
            ).map((value) => {
              const count =
                value === "all" ? entries.length : entries.filter((e) => e.report.verdict === value).length;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={filter === value}
                  onClick={() => setFilter(value)}
                  className={`min-h-11 rounded-full border px-4 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-sky-300 ${
                    filter === value
                      ? "border-teal-400 bg-teal-950 text-teal-200"
                      : "border-slate-700 text-slate-300"
                  }`}
                >
                  {value === "all" ? "Semua" : VERDICT_TEXT[value].label} ({count})
                </button>
              );
            })}
          </div>
          {visible.length === 0 ? (
            <p className="mt-3 text-sm text-slate-400">Tidak ada riwayat dengan hasil ini.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {visible.map((entry) => (
                <li key={entry.id} className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpen(entry)}
                    className="flex min-h-11 min-w-0 flex-1 flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#060b16] px-3 py-2 text-left hover:border-sky-400/50 focus-visible:outline-2 focus-visible:outline-sky-300"
                  >
                    <span className="font-mono-data min-w-0 flex-1 basis-48 text-xs break-all text-slate-200">
                      {entry.report.inputUrl}
                    </span>
                    <span
                      className={`rounded border px-2 py-0.5 text-xs font-semibold ${VERDICT_STYLE[entry.report.verdict].badge}`}
                    >
                      {VERDICT_TEXT[entry.report.verdict].label} {entry.report.riskScore}
                    </span>
                    <span className="text-xs text-slate-400">
                      {new Date(entry.createdAt).toLocaleString("id-ID")}
                    </span>
                  </button>
                  <DeleteScanButton
                    jobId={entry.id}
                    label={entry.report.inputUrl}
                    disabledReason={entry.caseId ? `Menjadi bukti kasus ${entry.caseCode ?? ""}`.trim() : undefined}
                    onDeleted={onDeleted}
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
