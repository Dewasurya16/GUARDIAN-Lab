"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { shareDianMood } from "@/components/assistant/nara/events";
import { AnimatedCount } from "@/components/command-center/animated-count";
import { COMMAND_RANGE_OPTIONS, indicatorLinks, type CommandRangeOption } from "@/components/command-center/chart-math";
import { CommandSidePanel, type SideTab } from "@/components/command-center/command-side-panel";
import { changeFrom, plainSummary, type ChangeTone } from "@/components/command-center/plain-language";
import { ScanLauncher, type LaunchModule } from "@/components/command-center/scan-launcher";
import { ThreatViewport } from "@/components/command-center/threat-viewport";
import { ButtonSpinner, ErrorStatePanel } from "@/components/ui/state-views";
import { Holo3DCubeLoader } from "@/components/ui/loader-3d";
import type { CommandStats } from "@/features/command-center/stats";
import type { ScanSummaryModule } from "@/features/scan-history/summarize";

const FALLBACK_ERROR = "Statistik ringkasan gagal dimuat. Coba lagi.";

const TONE_CLASS: Record<ChangeTone, string> = {
  bad: "text-[var(--status-danger-text)]",
  good: "text-[var(--status-safe-text)]",
  neutral: "text-stone",
};

function FlowKpis({ stats }: { stats: CommandStats }) {
  const { previous } = stats;
  const steps = [
    { value: stats.totals.scans, label: "diperiksa", change: previous ? changeFrom(stats.totals.scans, previous.scans, "neutral") : null },
    { value: stats.totals.dangerous, label: "berbahaya", change: previous ? changeFrom(stats.totals.dangerous, previous.dangerous, "more-is-bad") : null },
    { value: stats.totals.activeCases, label: stats.totals.criticalCases > 0 ? `kasus, ${stats.totals.criticalCases} kritis` : "kasus", change: null },
  ];
  return (
    <ol aria-label="Alur ancaman" className="grid grid-cols-3 gap-1.5 sm:flex sm:items-center sm:gap-1.5">
      {steps.map((step, index) => (
        <li key={step.label} className="flex min-w-0 items-center gap-1.5">
          {index > 0 ? (
            <span aria-hidden="true" className="hidden text-stone sm:inline">
              &rarr;
            </span>
          ) : null}
          <span className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-md border border-hairline bg-surface px-2 sm:px-2.5">
            <span className="font-mono-data inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm bg-[var(--accent-primary)] text-[11px] font-bold text-[var(--accent-fg)]">
              {index + 1}
            </span>
            <span className="flex min-w-0 flex-col leading-tight sm:flex-row sm:items-baseline sm:gap-1.5">
              <AnimatedCount value={step.value} className="font-mono-data text-base font-bold text-ink tabular-nums sm:text-lg" />
              <span className="truncate text-[11px] text-stone sm:text-xs">{step.label}</span>
              {step.change ? (
                <span className={`truncate text-[10px] font-semibold sm:text-[11px] ${TONE_CLASS[step.change.tone]}`}>
                  {step.change.text}
                  <span className="sr-only"> dibanding {stats.range.days} hari sebelumnya</span>
                </span>
              ) : null}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

export function CommandClient({ modules, systemStatus }: { modules: readonly LaunchModule[]; systemStatus: ReactNode }) {
  const [range, setRange] = useState<CommandRangeOption>(7);
  const [stats, setStats] = useState<CommandStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<SideTab>("status");
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [highlightedModule, setHighlightedModule] = useState<ScanSummaryModule | null>(null);
  const inFlight = useRef<AbortController | null>(null);

  const load = useCallback(async (days: CommandRangeOption) => {
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/dashboard/command?days=${days}`, { cache: "no-store", signal: controller.signal });
      const body = (await response.json().catch(() => ({}))) as { data?: CommandStats; error?: { message?: string } };
      if (!response.ok || !body.data) throw new Error(body.error?.message ?? FALLBACK_ERROR);
      setStats(body.data);
      shareDianMood({ level: plainSummary(body.data).level, criticalCases: body.data.totals.criticalCases });
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : FALLBACK_ERROR);
    } finally {
      if (inFlight.current === controller) {
        inFlight.current = null;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void load(range);
  }, [load, range]);

  useEffect(() => () => inFlight.current?.abort(), []);

  const links = useMemo(() => indicatorLinks(stats?.orbit ?? []), [stats]);

  // A refresh can close the focused case. Drop the stale id too, otherwise the panel would jump
  // back to that case if it ever reappears in a later range.
  useEffect(() => {
    if (focusedId && stats && !stats.orbit.some((record) => record.id === focusedId)) setFocusedId(null);
  }, [stats, focusedId]);
  const focused = focusedId ? stats?.orbit.find((record) => record.id === focusedId) : undefined;

  function clearFocus() {
    const wasFocused = focusedId !== null;
    setFocusedId(null);
    // The case card unmounts, so hand keyboard focus back to the open chart tab instead of losing it to <body>.
    if (wasFocused) window.requestAnimationFrame(() => document.getElementById(`side-tab-${tab}`)?.focus());
  }

  return (
    <div className="flex flex-col gap-3 lg:h-[calc(100dvh-7.25rem)] lg:min-h-[560px]">
      {/* Phones: title and controls on one row, the flow KPIs on the next. Desktop: everything on one row. */}
      <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 lg:grid-cols-[auto_minmax(0,1fr)_auto]">
        <h1 className="text-lg leading-tight font-bold tracking-tight text-ink sm:text-xl">Ringkasan</h1>
        <div className="col-span-2 row-start-2 min-w-0 lg:col-span-1 lg:col-start-2 lg:row-start-1">{stats ? <FlowKpis stats={stats} /> : null}</div>
        <div className="flex items-center gap-2 lg:col-start-3 lg:row-start-1">
          {loading && stats ? <ButtonSpinner /> : null}
          <div role="group" aria-label="Rentang waktu statistik" className="inline-flex overflow-hidden rounded-md border border-hairline bg-surface">
            {COMMAND_RANGE_OPTIONS.map((option) => {
              const selected = option === range;
              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={selected}
                  aria-label={`${option} hari terakhir`}
                  onClick={() => setRange(option)}
                  className={`inline-flex min-h-11 min-w-11 items-center justify-center px-2 text-sm font-semibold transition ${
                    selected ? "bg-[var(--accent-primary)] text-[var(--accent-fg)]" : "text-stone hover:text-ink"
                  }`}
                >
                  {option}h
                </button>
              );
            })}
          </div>
          <ScanLauncher modules={modules} />
        </div>
      </div>

      {error ? (
        <ErrorStatePanel
          title="Statistik gagal dimuat"
          message={stats ? `${error} Data yang tampil masih dari rentang sebelumnya.` : error}
          onRetry={() => void load(range)}
        />
      ) : null}

      {stats ? (
        <div
          aria-busy={loading}
          className={`grid min-h-0 flex-1 gap-3 transition-opacity lg:grid-cols-[minmax(0,1fr)_21rem] ${loading ? "opacity-70" : ""}`}
        >
          <div className="h-[58vh] min-h-[340px] lg:h-auto lg:min-h-0">
            <ThreatViewport
              stats={stats}
              links={links}
              focused={focused}
              highlightedId={highlightedId}
              highlightedModule={highlightedModule}
              onHover={setHighlightedId}
              onSelect={setFocusedId}
              onClearFocus={clearFocus}
              onModuleHover={setHighlightedModule}
            />
          </div>
          <div className="h-[480px] lg:h-auto lg:min-h-0">
            <CommandSidePanel
              stats={stats}
              links={links}
              tab={tab}
              onTabChange={setTab}
              focused={focused}
              highlightedModule={highlightedModule}
              onFocus={setFocusedId}
              onClearFocus={clearFocus}
              onModuleHover={setHighlightedModule}
              systemStatus={systemStatus}
            />
          </div>
        </div>
      ) : loading ? (
        <div role="status" className="flex min-h-[340px] flex-1 items-center justify-center rounded-lg border border-hairline bg-surface">
          <Holo3DCubeLoader size="lg" label="Menyiapkan peta alur ancaman" sublabel="Mengambil statistik scan dan kasus aktif..." />
        </div>
      ) : null}
    </div>
  );
}
