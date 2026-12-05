"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { IncidentStatusBadge, SeverityBadge } from "@/components/ui/badges";
import { ErrorStatePanel, LoadingSkeletonRows } from "@/components/ui/state-views";
import type { CaseRecord } from "@/features/cases/types";
import { SCAN_MODULE_LABEL, formatScanTime } from "@/features/scan-history/labels";
import type { ScanSummary } from "@/features/scan-history/summarize";

interface RecentScan {
  id: string;
  completed_at: string | null;
  summary: ScanSummary;
}

type Load<T> = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; items: T[] };

function useRecent<T>(url: string, failure: string) {
  const [state, setState] = useState<Load<T>>({ kind: "loading" });
  const load = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      const response = await fetch(url, { cache: "no-store" });
      const body = (await response.json().catch(() => ({}))) as { data?: T[]; error?: { message?: string } };
      if (!response.ok) throw new Error(body.error?.message ?? failure);
      setState({ kind: "ready", items: body.data ?? [] });
    } catch (err) {
      setState({ kind: "error", message: err instanceof Error ? err.message : failure });
    }
  }, [url, failure]);
  useEffect(() => {
    void load();
  }, [load]);
  return { state, reload: load };
}

function Panel<T>({ title, href, linkLabel, empty, state, reload, render }: {
  title: string;
  href: string;
  linkLabel: string;
  empty: string;
  state: Load<T>;
  reload: () => void;
  render: (item: T) => ReactNode;
}) {
  return (
    <section aria-label={title} className="rounded-lg border border-hairline bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
        <h2 className="text-base font-bold text-ink">{title}</h2>
        <Link href={href} className="font-mono-data inline-flex min-h-11 items-center text-xs font-semibold text-terracotta">
          {linkLabel} &rarr;
        </Link>
      </div>
      <div className="mt-3">
        {state.kind === "loading" ? (
          <LoadingSkeletonRows rows={3} label={`Memuat ${title.toLowerCase()}...`} />
        ) : state.kind === "error" ? (
          <ErrorStatePanel title={`${title} gagal dimuat`} message={state.message} onRetry={reload} />
        ) : state.items.length === 0 ? (
          <p className="py-4 text-sm text-stone">{empty}</p>
        ) : (
          <ul className="divide-y divide-[var(--border-hairline)]">{state.items.map(render)}</ul>
        )}
      </div>
    </section>
  );
}

export function DashboardRecent() {
  const cases = useRecent<CaseRecord>("/api/cases?limit=5", "Kasus terbaru gagal dimuat. Coba lagi.");
  const scans = useRecent<RecentScan>("/api/modules/jobs?limit=5", "Scan terbaru gagal dimuat. Coba lagi.");

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Panel
        title="Kasus Terbaru"
        href="/dashboard/kasus"
        linkLabel="Semua Kasus"
        empty="Belum ada kasus. Temuan berbahaya dari scan akan muncul di sini secara otomatis."
        state={cases.state}
        reload={() => void cases.reload()}
        render={(record) => (
          <li key={record.id}>
            <Link href={`/dashboard/kasus/${record.id}`} className="block py-3 transition hover:text-terracotta">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono-data text-xs font-bold text-terracotta">{record.code}</span>
                <SeverityBadge severity={record.severity} />
                <IncidentStatusBadge status={record.status} />
              </div>
              <p className="mt-1 text-sm font-semibold break-words text-ink">{record.title}</p>
            </Link>
          </li>
        )}
      />
      <Panel
        title="Scan Terbaru"
        href="/dashboard/riwayat"
        linkLabel="Riwayat Scan"
        empty="Belum ada hasil scan. Jalankan scan dari salah satu modul di atas."
        state={scans.state}
        reload={() => void scans.reload()}
        render={(scan) => (
          <li key={scan.id} className="py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono-data rounded border border-hairline bg-tag px-2 py-0.5 text-[11px] font-semibold text-ink">
                {SCAN_MODULE_LABEL[scan.summary.module]}
              </span>
              <SeverityBadge severity={scan.summary.severity} />
              <span className="font-mono-data text-[11px] text-stone">{formatScanTime(scan.completed_at)}</span>
            </div>
            <p className="mt-1 text-sm font-semibold break-words text-ink">{scan.summary.title}</p>
          </li>
        )}
      />
    </div>
  );
}
