"use client";

import Link from "next/link";
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { AiBriefingCard } from "@/components/command-center/ai-briefing-card";
import { SummaryActions } from "@/components/command-center/summary-actions";
import { ModuleBarsChart, VerdictBar } from "@/components/command-center/breakdown-charts";
import { relatedIds, type IndicatorLink } from "@/components/command-center/chart-math";
import { LEVEL_LABEL, plainSummary, type PlainSummary, type SecurityLevel } from "@/components/command-center/plain-language";
import { SeverityTrendChart } from "@/components/command-center/severity-trend-chart";
import { SeverityBadge } from "@/components/ui/badges";
import type { CommandStats, OrbitCase } from "@/features/command-center/stats";
import { SCAN_MODULE_LABEL } from "@/features/scan-history/labels";
import type { ScanSummaryModule } from "@/features/scan-history/summarize";

export type SideTab = "status" | "harian" | "alat";

const ROW = "flex min-h-11 w-full items-start gap-3 px-4 py-2.5 text-left transition";

function FocusCard({ record, related, onFocus, onClose }: { record: OrbitCase; related: OrbitCase[]; onFocus: (id: string) => void; onClose: () => void }) {
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  // Move keyboard focus into the card once, when it opens. Later switches come from the stepper buttons,
  // which must keep focus so the analyst can press "next" repeatedly; its live region announces the change.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
        <h3 ref={headingRef} tabIndex={-1} className="outline-none">
          <span className="font-mono-data block text-xs font-bold text-terracotta">{record.code}</span>
          <span className="mt-0.5 block text-sm font-semibold text-ink">{record.title}</span>
        </h3>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-xs">
          <dt className="text-stone">Tingkat bahaya</dt>
          <dd>
            <SeverityBadge severity={record.severity} />
          </dd>
          <dt className="text-stone">Alat pemeriksa</dt>
          <dd className="text-ink">{SCAN_MODULE_LABEL[record.sourceModule]}</dd>
          <dt className="text-stone">Sumber</dt>
          <dd className="font-mono-data break-all text-ink">{record.indicator ?? "Tidak ada"}</dd>
        </dl>
        <div>
          <p className="text-xs font-semibold text-ink">
            {related.length > 0 ? `${related.length} kasus lain dari sumber yang sama` : "Tidak ada kasus lain dari sumber yang sama"}
          </p>
          {related.length > 0 ? (
            <ul className="mt-1.5 divide-y divide-hairline rounded-md border border-hairline">
              {related.map((other) => (
                <li key={other.id}>
                  <button type="button" onClick={() => onFocus(other.id)} className={`${ROW} items-center px-3 py-2 hover:bg-[var(--table-row-hover)]`}>
                    <span className="font-mono-data shrink-0 text-xs font-bold text-terracotta">{other.code}</span>
                    <span className="min-w-0 flex-1 truncate text-xs text-ink">{other.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
      <div className="flex gap-2 border-t border-hairline px-4 py-2.5">
        <Link href={`/dashboard/kasus/${record.id}`} className="btn-editorial-primary inline-flex min-h-11 flex-1 items-center justify-center rounded-md px-3 text-xs font-semibold">
          Buka Detail Kasus
        </Link>
        <button type="button" onClick={onClose} className="btn-editorial-secondary inline-flex min-h-11 items-center rounded-md px-3 text-xs font-semibold">
          Kembali
        </button>
      </div>
    </div>
  );
}

/** "Kasus 2 dari 14" with previous and next, so every case is reachable without the 3D map. */
function CaseStepper({ cases, current, onFocus }: { cases: OrbitCase[]; current: string; onFocus: (id: string) => void }) {
  const index = cases.findIndex((record) => record.id === current);
  const step = (delta: number) => {
    const next = cases[(index + delta + cases.length) % cases.length];
    if (next) onFocus(next.id);
  };
  const button = "inline-flex h-11 w-11 items-center justify-center rounded-md text-base font-bold text-ink transition hover:bg-[var(--table-row-hover)] disabled:opacity-40";
  return (
    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-hairline px-2">
      <button type="button" aria-label="Kasus sebelumnya" disabled={cases.length < 2} onClick={() => step(-1)} className={button}>
        &#8249;
      </button>
      <p aria-live="polite" className="text-xs font-semibold text-stone">
        Kasus {index + 1} dari {cases.length}, paling gawat dulu
      </p>
      <button type="button" aria-label="Kasus berikutnya" disabled={cases.length < 2} onClick={() => step(1)} className={button}>
        &#8250;
      </button>
    </div>
  );
}

const LEVEL_TONE: Record<SecurityLevel, string> = {
  aman: "border-[var(--status-safe-border)] bg-[var(--status-safe-bg)] text-[var(--status-safe-text)]",
  waspada: "border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]",
  bahaya: "border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]",
};

function NoChecksYet({ days }: { days: number }) {
  return (
    <div className="py-6 text-center">
      <p className="text-sm font-semibold text-ink">Belum ada pemeriksaan dalam {days} hari terakhir</p>
      <p className="mt-1 text-xs text-stone">Grafik terisi setelah ada pemeriksaan selesai. Pakai tombol Mulai Scan di atas.</p>
    </div>
  );
}

function StatusTab({ stats, summary }: { stats: CommandStats; summary: PlainSummary }) {
  return (
    <>
      <section aria-label="Status keamanan" className={`rounded-lg border px-3 py-2.5 ${LEVEL_TONE[summary.level]}`}>
        <div className="flex min-h-6 items-center justify-between gap-2">
          <p className="text-[11px] font-bold tracking-wide uppercase">Status: {LEVEL_LABEL[summary.level]}</p>
          {stats.totals.activeCases > 0 ? (
            <Link href="/dashboard/kasus" className="-my-2.5 inline-flex min-h-11 shrink-0 items-center text-xs font-semibold underline underline-offset-2">
              Tangani Kasus
            </Link>
          ) : null}
        </div>
        <p className="mt-0.5 text-sm font-semibold">{summary.headline}</p>
        <p className="mt-1 text-xs leading-snug text-ink">{summary.detail}</p>
        {summary.comparison ? <p className="mt-1 text-xs leading-snug text-ink">{summary.comparison}</p> : null}
      </section>
      <SummaryActions stats={stats} summary={summary} />
      <AiBriefingCard days={stats.range.days} />
      {stats.totals.scans === 0 ? <NoChecksYet days={stats.range.days} /> : <VerdictBar plain verdicts={stats.verdicts} takeaway={summary.verdictMix} />}
    </>
  );
}

const TABS: Array<{ id: SideTab; label: string }> = [
  { id: "status", label: "Status" },
  { id: "harian", label: "Per Hari" },
  { id: "alat", label: "Per Alat" },
];

export function CommandSidePanel({
  stats,
  links,
  tab,
  onTabChange,
  focused,
  highlightedModule,
  onFocus,
  onClearFocus,
  onModuleHover,
  systemStatus,
}: {
  stats: CommandStats;
  links: IndicatorLink[];
  tab: SideTab;
  onTabChange: (tab: SideTab) => void;
  focused: OrbitCase | undefined;
  highlightedModule: ScanSummaryModule | null;
  onFocus: (id: string) => void;
  onClearFocus: () => void;
  onModuleHover: (module: ScanSummaryModule | null) => void;
  systemStatus: ReactNode;
}) {
  const tabRefs = useRef(new Map<SideTab, HTMLButtonElement>());
  const summary = plainSummary(stats);

  function handleTabKey(event: KeyboardEvent<HTMLDivElement>) {
    const index = TABS.findIndex((entry) => entry.id === tab);
    const next =
      event.key === "ArrowRight" ? TABS[(index + 1) % TABS.length]
      : event.key === "ArrowLeft" ? TABS[(index - 1 + TABS.length) % TABS.length]
      : event.key === "Home" ? TABS[0]
      : event.key === "End" ? TABS[TABS.length - 1]
      : undefined;
    if (!next) return;
    event.preventDefault();
    onTabChange(next.id);
    tabRefs.current.get(next.id)?.focus();
  }

  if (focused) {
    // A case picked in the 3D map takes over the panel until the analyst goes back to the charts.
    const related = relatedIds(links, focused.id).flatMap((id) => stats.orbit.filter((record) => record.id === id));
    return (
      <aside aria-label="Detail kasus" className="flex h-full min-h-0 flex-col overflow-hidden rounded-lg border border-hairline bg-surface">
        <CaseStepper cases={stats.orbit} current={focused.id} onFocus={onFocus} />
        <FocusCard record={focused} related={related} onFocus={onFocus} onClose={onClearFocus} />
      </aside>
    );
  }

  return (
    <aside aria-label="Grafik ringkasan" className="flex h-full min-h-0 flex-col overflow-hidden rounded-lg border border-hairline bg-surface">
      <div role="tablist" aria-label="Grafik ringkasan" onKeyDown={handleTabKey} className="grid shrink-0 grid-cols-3 border-b border-hairline">
        {TABS.map((entry) => {
          const selected = entry.id === tab;
          return (
            <button
              key={entry.id}
              ref={(element) => {
                if (element) tabRefs.current.set(entry.id, element);
                else tabRefs.current.delete(entry.id);
              }}
              type="button"
              role="tab"
              id={`side-tab-${entry.id}`}
              aria-selected={selected}
              aria-controls={`side-panel-${entry.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => onTabChange(entry.id)}
              className={`-mb-px inline-flex min-h-11 items-center justify-center border-b-2 text-sm font-semibold transition ${
                selected ? "border-[var(--accent-primary)] text-ink" : "border-transparent text-stone hover:text-ink"
              }`}
            >
              {entry.label}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id={`side-panel-${tab}`} aria-labelledby={`side-tab-${tab}`} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3">
        {tab === "status" ? (
          <StatusTab stats={stats} summary={summary} />
        ) : stats.totals.scans === 0 ? (
          <NoChecksYet days={stats.range.days} />
        ) : tab === "harian" ? (
          <SeverityTrendChart plain daily={stats.daily} height={220} takeaway={summary.busiestDay} />
        ) : (
          <ModuleBarsChart plain modules={stats.modules} highlighted={highlightedModule} onHighlight={onModuleHover} takeaway={summary.topModule} />
        )}
      </div>

      <div className="shrink-0 border-t border-hairline bg-canvas px-4 py-2">{systemStatus}</div>
    </aside>
  );
}
