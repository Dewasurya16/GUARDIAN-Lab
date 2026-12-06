"use client";

import Link from "next/link";
import { DeleteScanButton } from "@/components/scan-history/delete-scan-button";
import { SeverityBadge } from "@/components/ui/badges";
import { ButtonSpinner } from "@/components/ui/state-views";
import {
  SCAN_MODULE_LABEL,
  VERDICT_LABEL,
  formatScanTime,
} from "@/features/scan-history/labels";
import {
  FEATURE_HISTORY_DESCRIPTION,
  FEATURE_HISTORY_PAGE_SIZE,
  featureWorkspacePath,
  paginateSlice,
  scanDetailHref,
} from "@/features/scan-history/routes";
import type {
  ScanSummary,
  ScanSummaryModule,
} from "@/features/scan-history/summarize";

export interface HistoryRow {
  id: string;
  created_at: string;
  completed_at: string | null;
  caseId: string | null;
  caseCode: string | null;
  summary: ScanSummary;
}

interface FeatureHistorySectionProps {
  module: ScanSummaryModule;
  rows: HistoryRow[];
  page: number;
  onPageChange: (nextPage: number) => void;
  filingId: string | null;
  onFileAsCase: (scanJobId: string) => void;
  onDeleted: (scanJobId: string) => void;
}

/** Builds a compact numbered page list (e.g. [1, "...", 4, 5, 6, "...", 12]). */
export function buildPageTokens(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const tokens: Array<number | "ellipsis"> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);
  if (left > 2) tokens.push("ellipsis");
  for (let p = left; p <= right; p += 1) tokens.push(p);
  if (right < total - 1) tokens.push("ellipsis");
  tokens.push(total);
  return tokens;
}

export function FeatureHistorySection({
  module,
  rows,
  page,
  onPageChange,
  filingId,
  onFileAsCase,
  onDeleted,
}: FeatureHistorySectionProps) {
  const label = SCAN_MODULE_LABEL[module];
  const description = FEATURE_HISTORY_DESCRIPTION[module];
  const workspaceHref = featureWorkspacePath(module);
  const slice = paginateSlice(rows, page, FEATURE_HISTORY_PAGE_SIZE);
  const pageTokens = buildPageTokens(slice.page, slice.totalPages);

  function renderCaseControl(row: HistoryRow) {
    if (row.caseId) {
      return (
        <Link
          href={`/dashboard/kasus/${row.caseId}`}
          className="font-mono-data inline-flex min-h-11 items-center text-xs font-bold text-terracotta underline-offset-2 hover:underline"
        >
          {row.caseCode ?? "Lihat Kasus"}
        </Link>
      );
    }
    return (
      <button
        type="button"
        onClick={() => onFileAsCase(row.id)}
        disabled={filingId !== null}
        aria-label={`Jadikan kasus: ${row.summary.title}`}
        className="btn-editorial-secondary inline-flex min-h-11 items-center gap-2 rounded-md px-3 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60"
      >
        {filingId === row.id ? <ButtonSpinner /> : null}
        Jadikan Kasus
      </button>
    );
  }

  function renderDeleteControl(row: HistoryRow) {
    return (
      <DeleteScanButton
        jobId={row.id}
        label={row.summary.title}
        disabledReason={
          row.caseId ? `Menjadi bukti kasus ${row.caseCode ?? ""}`.trim() : undefined
        }
        onDeleted={onDeleted}
      />
    );
  }

  return (
    <section
      aria-labelledby={`riwayat-section-${module}`}
      className="overflow-hidden rounded-lg border border-hairline bg-surface"
    >
      <div className="flex flex-col gap-3 border-b border-hairline bg-canvas px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2
              id={`riwayat-section-${module}`}
              className="text-base font-bold tracking-tight text-ink sm:text-lg"
            >
              {label}
            </h2>
            <span className="font-mono-data tabular-nums rounded-md border border-hairline bg-tag px-2 py-0.5 text-xs font-semibold text-ink">
              {slice.total} riwayat
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-stone">{description}</p>
        </div>

        <Link
          href={workspaceHref}
          className="btn-editorial-secondary inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition"
        >
          <span>Buka {label}</span>
          <span aria-hidden="true">&rarr;</span>
        </Link>
      </div>

      {/* Mobile & Tablet Cards */}
      <ul className="divide-y divide-[var(--border-hairline)] xl:hidden">
        {slice.items.map((row) => {
          const detailHref = scanDetailHref(row.summary.module, row.id);
          return (
            <li key={row.id} className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono-data tabular-nums text-xs text-stone">
                  {formatScanTime(row.completed_at ?? row.created_at)}
                </span>
                <SeverityBadge severity={row.summary.severity} />
              </div>

              <Link
                href={detailHref}
                className="group mt-2 block rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
              >
                <p className="text-sm font-bold break-words text-ink transition group-hover:text-terracotta group-hover:underline">
                  {row.summary.title}
                </p>
                <p className="font-mono-data mt-0.5 text-xs break-all text-stone">
                  {row.summary.target}
                </p>
              </Link>

              <p className="mt-2 text-xs text-stone">
                Verdict:{" "}
                <span className="font-semibold text-ink">
                  {VERDICT_LABEL[row.summary.verdict]}
                </span>
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Link
                  href={detailHref}
                  className="btn-editorial-primary inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition"
                >
                  <span>Buka Hasil</span>
                  <span aria-hidden="true">&rarr;</span>
                </Link>
                {renderCaseControl(row)}
                {renderDeleteControl(row)}
              </div>
            </li>
          );
        })}
      </ul>

      {/* Desktop Table */}
      <div className="hidden xl:block">
        <table className="w-full table-fixed border-collapse text-left text-sm">
          <caption className="sr-only">Riwayat scan fitur {label}</caption>
          <thead>
            <tr className="border-b border-hairline bg-canvas/60 text-xs font-semibold text-stone uppercase">
              <th scope="col" className="w-36 px-4 py-3">
                Selesai
              </th>
              <th scope="col" className="px-4 py-3">
                Temuan &amp; Target
              </th>
              <th scope="col" className="w-28 px-4 py-3">
                Verdict
              </th>
              <th scope="col" className="w-24 px-4 py-3">
                Severity
              </th>
              <th scope="col" className="w-36 px-4 py-3">
                Kasus
              </th>
              <th scope="col" className="w-48 px-4 py-3">
                Aksi
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-hairline)]">
            {slice.items.map((row) => {
              const detailHref = scanDetailHref(row.summary.module, row.id);
              return (
                <tr
                  key={row.id}
                  className="transition hover:bg-canvas/70"
                >
                  <td className="font-mono-data tabular-nums px-4 py-3 align-top text-xs text-stone">
                    {formatScanTime(row.completed_at ?? row.created_at)}
                  </td>
                  <td className="px-4 py-3 align-top">
                    <Link
                      href={detailHref}
                      className="group block rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
                    >
                      <p className="font-semibold break-words text-ink transition group-hover:text-terracotta group-hover:underline">
                        {row.summary.title}
                      </p>
                      <p className="font-mono-data mt-0.5 text-[11px] break-all text-stone">
                        {row.summary.target}
                      </p>
                      <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-terracotta">
                        <span>Lihat di {label}</span>
                        <span aria-hidden="true">&rarr;</span>
                      </span>
                    </Link>
                  </td>
                  <td className="px-4 py-3 align-top text-xs text-ink">
                    {VERDICT_LABEL[row.summary.verdict]}
                  </td>
                  <td className="px-4 py-3 align-top">
                    <SeverityBadge severity={row.summary.severity} />
                  </td>
                  <td className="px-4 py-2 align-top">{renderCaseControl(row)}</td>
                  <td className="px-4 py-2 align-top">{renderDeleteControl(row)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer (10 rows per page) */}
      <div className="flex flex-col gap-3 border-t border-hairline bg-canvas/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <p className="font-mono-data tabular-nums text-xs text-stone">
          Menampilkan {slice.startIndex}-{slice.endIndex} dari {slice.total} riwayat
          {slice.totalPages > 1 ? ` (Halaman ${slice.page} dari ${slice.totalPages})` : ""}
        </p>

        {slice.totalPages > 1 ? (
          <nav
            aria-label={`Paginasi riwayat ${label}`}
            className="flex flex-wrap items-center gap-1.5"
          >
            <button
              type="button"
              disabled={slice.page <= 1}
              onClick={() => onPageChange(slice.page - 1)}
              className="btn-editorial-secondary inline-flex min-h-11 items-center rounded-md px-3 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-45"
            >
              Sebelumnya
            </button>

            {pageTokens.map((token, idx) =>
              token === "ellipsis" ? (
                <span
                  key={`ellipsis-${idx}`}
                  aria-hidden="true"
                  className="font-mono-data px-2 text-xs text-stone"
                >
                  ...
                </span>
              ) : (
                <button
                  key={token}
                  type="button"
                  onClick={() => onPageChange(token)}
                  aria-current={token === slice.page ? "page" : undefined}
                  aria-label={`Halaman ${token} untuk ${label}`}
                  className={`font-mono-data tabular-nums inline-flex min-h-11 min-w-11 items-center justify-center rounded-md px-3 text-xs font-bold transition ${
                    token === slice.page
                      ? "btn-editorial-primary"
                      : "border border-hairline bg-surface text-ink hover:border-terracotta hover:bg-tag"
                  }`}
                >
                  {token}
                </button>
              ),
            )}

            <button
              type="button"
              disabled={slice.page >= slice.totalPages}
              onClick={() => onPageChange(slice.page + 1)}
              className="btn-editorial-secondary inline-flex min-h-11 items-center rounded-md px-3 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-45"
            >
              Berikutnya
            </button>
          </nav>
        ) : null}
      </div>
    </section>
  );
}
