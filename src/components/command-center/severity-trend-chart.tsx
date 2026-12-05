"use client";

import { useState, type KeyboardEvent } from "react";
import {
  ChartCard,
  LegendSwatch,
  chartTableClass,
  chartTdClass,
  chartThClass,
  useElementWidth,
} from "@/components/command-center/chart-card";
import { SEVERITY_LABEL, SEVERITY_ORDER, formatDayLabel, niceTicks } from "@/components/command-center/chart-math";
import type { DailySeverity } from "@/features/command-center/stats";
import type { ScanSeverity } from "@/features/scan-history/summarize";

export const SEVERITY_COLOR: Record<ScanSeverity, string> = {
  low: "var(--chart-sev-low)",
  medium: "var(--chart-sev-medium)",
  high: "var(--chart-sev-high)",
  critical: "var(--chart-sev-critical)",
};

const DEFAULT_HEIGHT = 230;
const PAD = { top: 12, right: 4, bottom: 26, left: 34 };
const SEGMENT_GAP = 2;
const MAX_BAR = 24;

function roundedTopPath(x: number, top: number, width: number, height: number): string {
  const r = Math.min(4, height, width / 2);
  const bottom = top + height;
  return `M${x},${bottom}V${top + r}Q${x},${top} ${x + r},${top}H${x + width - r}Q${x + width},${top} ${x + width},${top + r}V${bottom}Z`;
}

export function SeverityTrendChart({
  daily,
  height: HEIGHT = DEFAULT_HEIGHT,
  plain = false,
  takeaway,
}: {
  daily: DailySeverity[];
  height?: number;
  plain?: boolean;
  takeaway?: string | null;
}) {
  const [wrapRef, width] = useElementWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);

  const ticks = niceTicks(Math.max(0, ...daily.map((day) => day.total)));
  const top = ticks[ticks.length - 1] ?? 1;
  const plotW = Math.max(width - PAD.left - PAD.right, 0);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const band = daily.length > 0 ? plotW / daily.length : 0;
  const barW = Math.min(MAX_BAR, Math.max(band * 0.62, 2));
  const y = (value: number) => PAD.top + plotH - (value / top) * plotH;
  // Only label as many days as fit side by side, always ending on today.
  const labelEvery = Math.max(1, Math.ceil(daily.length / Math.max(1, Math.floor(plotW / 52))));
  const activeDay = active === null ? undefined : daily[active];

  function handleKeyDown(event: KeyboardEvent<SVGSVGElement>) {
    if (daily.length === 0) return;
    const last = daily.length - 1;
    const current = active ?? last;
    const next =
      event.key === "ArrowLeft" ? Math.max(0, current - 1)
      : event.key === "ArrowRight" ? Math.min(last, current + 1)
      : event.key === "Home" ? 0
      : event.key === "End" ? last
      : null;
    if (next === null) return;
    event.preventDefault();
    setActive(next);
  }

  const table = (
    <div className="overflow-x-auto">
      <table className={chartTableClass}>
        <caption className="sr-only">Jumlah pemeriksaan per hari menurut tingkat bahaya</caption>
        <thead>
          <tr>
            <th scope="col" className={chartThClass}>Tanggal</th>
            {SEVERITY_ORDER.map((severity) => (
              <th key={severity} scope="col" className={chartThClass}>{SEVERITY_LABEL[severity]}</th>
            ))}
            <th scope="col" className={chartThClass}>Total</th>
          </tr>
        </thead>
        <tbody>
          {[...daily].reverse().map((day) => (
            <tr key={day.date}>
              <th scope="row" className={`${chartTdClass} font-medium`}>{formatDayLabel(day.date)}</th>
              {SEVERITY_ORDER.map((severity) => (
                <td key={severity} className={chartTdClass}>{day[severity]}</td>
              ))}
              <td className={`${chartTdClass} font-semibold`}>{day.total}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <ChartCard plain={plain} title="Pemeriksaan per hari" subtitle="Satu batang satu hari, warnanya tingkat bahaya" table={table} takeaway={takeaway}>
      <ul aria-label="Legenda severity" className="mb-3 flex flex-wrap gap-x-4 gap-y-1">
        {SEVERITY_ORDER.map((severity) => (
          <LegendSwatch key={severity} color={SEVERITY_COLOR[severity]} label={SEVERITY_LABEL[severity]} />
        ))}
      </ul>
      <div ref={wrapRef} className="relative w-full" style={{ height: HEIGHT }}>
        {width > 0 ? (
          <svg
            width={width}
            height={HEIGHT}
            tabIndex={0}
            role="img"
            aria-label={`Grafik tren severity ${daily.length} hari. Gunakan panah kiri dan kanan untuk membaca tiap hari.`}
            onKeyDown={handleKeyDown}
            onFocus={() => setActive((prev) => prev ?? daily.length - 1)}
            onBlur={() => setActive(null)}
            onMouseLeave={() => setActive(null)}
            className="block rounded-sm"
          >
            {ticks.map((tick) => (
              <g key={tick}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} stroke="var(--chart-grid)" strokeWidth={1} />
                <text x={PAD.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--text-secondary)" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {tick}
                </text>
              </g>
            ))}

            {active !== null ? (
              <rect x={PAD.left + band * active} y={PAD.top} width={band} height={plotH} fill="var(--table-row-hover)" />
            ) : null}

            {daily.map((day, index) => {
              const x = PAD.left + band * index + (band - barW) / 2;
              const present = SEVERITY_ORDER.filter((severity) => day[severity] > 0);
              const topSeverity = present[present.length - 1];
              let base = 0;
              return (
                <g key={day.date} className="chart-grow-y" style={{ animationDelay: `${Math.min(index * 22, 400)}ms` }}>
                  {present.map((severity) => {
                    const yBottom = y(base);
                    base += day[severity];
                    const yTop = y(base);
                    const isTop = severity === topSeverity;
                    // The 2px surface gap sits on top of every segment except the last one in the stack.
                    const segTop = isTop ? yTop : yTop + SEGMENT_GAP;
                    const segHeight = Math.max(yBottom - segTop, 0.5);
                    return isTop ? (
                      <path key={severity} d={roundedTopPath(x, segTop, barW, segHeight)} fill={SEVERITY_COLOR[severity]} />
                    ) : (
                      <rect key={severity} x={x} y={segTop} width={barW} height={segHeight} fill={SEVERITY_COLOR[severity]} />
                    );
                  })}
                </g>
              );
            })}

            {daily.map((day, index) =>
              (daily.length - 1 - index) % labelEvery === 0 ? (
                <text key={day.date} x={PAD.left + band * index + band / 2} y={HEIGHT - 8} textAnchor="middle" fontSize={11} fill="var(--text-secondary)">
                  {formatDayLabel(day.date)}
                </text>
              ) : null,
            )}

            {daily.map((day, index) => (
              <rect
                key={day.date}
                x={PAD.left + band * index}
                y={PAD.top}
                width={band}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setActive(index)}
              />
            ))}
          </svg>
        ) : null}

        {activeDay ? (
          <div
            role="status"
            className="pointer-events-none absolute top-0 z-10 w-44 rounded-md border border-hairline bg-surface p-3 text-xs shadow-sm"
            style={{
              left: Math.min(
                Math.max(PAD.left + band * (active ?? 0) + band / 2 - 88, 0),
                Math.max(width - 176, 0),
              ),
            }}
          >
            <p className="font-semibold text-ink">{formatDayLabel(activeDay.date)}</p>
            <ul className="mt-1.5 space-y-1">
              {[...SEVERITY_ORDER].reverse().map((severity) => (
                <li key={severity} className="flex items-center justify-between gap-3 text-stone">
                  <span className="inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="inline-block h-2 w-2 rounded-sm" style={{ background: SEVERITY_COLOR[severity] }} />
                    {SEVERITY_LABEL[severity]}
                  </span>
                  <span className="text-ink tabular-nums">{activeDay[severity]}</span>
                </li>
              ))}
            </ul>
            <p className="mt-1.5 flex justify-between border-t border-hairline pt-1.5 font-semibold text-ink">
              <span>Total</span>
              <span className="tabular-nums">{activeDay.total}</span>
            </p>
          </div>
        ) : null}
      </div>
    </ChartCard>
  );
}
