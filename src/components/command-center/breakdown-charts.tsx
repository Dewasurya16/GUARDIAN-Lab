"use client";

import { useState } from "react";
import {
  ChartCard,
  LegendSwatch,
  chartTableClass,
  chartTdClass,
  chartThClass,
  useElementWidth,
} from "@/components/command-center/chart-card";
import { segmentShares } from "@/components/command-center/chart-math";
import type { CommandStats } from "@/features/command-center/stats";
import { SCAN_MODULE_LABEL, VERDICT_LABEL } from "@/features/scan-history/labels";
import type { ScanSummaryModule } from "@/features/scan-history/summarize";
import type { IocVerdict } from "@/lib/schemas/security";

export function ModuleBarsChart({
  modules,
  highlighted,
  onHighlight,
  plain = false,
  takeaway,
}: {
  plain?: boolean;
  takeaway?: string | null;
  modules: CommandStats["modules"];
  highlighted: ScanSummaryModule | null;
  onHighlight: (module: ScanSummaryModule | null) => void;
}) {
  const max = Math.max(1, ...modules.map((entry) => entry.count));
  return (
    <ChartCard plain={plain} title="Alat pemeriksa yang dipakai" subtitle="Arahkan ke baris untuk menyorot menaranya di peta 3D" takeaway={takeaway}>
      <ul aria-label="Legenda alat pemeriksa" className="mb-3 flex flex-wrap gap-x-4 gap-y-1">
        <LegendSwatch color="var(--chart-sev-high)" label="Berbahaya" />
        <LegendSwatch color="var(--chart-sev-low)" label="Aman atau ringan" />
      </ul>
      <ul className="space-y-1" onMouseLeave={() => onHighlight(null)}>
        {modules.map((entry, index) => {
          const active = highlighted === entry.module;
          const dimmed = highlighted !== null && !active;
          return (
            <li key={entry.module}>
              <div
                tabIndex={0}
                role="img"
                aria-label={`${SCAN_MODULE_LABEL[entry.module]}: ${entry.count} pemeriksaan, ${entry.dangerous} berbahaya`}
                onMouseEnter={() => onHighlight(entry.module)}
                onFocus={() => onHighlight(entry.module)}
                onBlur={() => onHighlight(null)}
                className={`grid min-h-11 grid-cols-[7rem_minmax(0,1fr)] items-center gap-3 rounded-md px-1.5 transition sm:grid-cols-[8.5rem_minmax(0,1fr)] ${
                  active ? "bg-[var(--table-row-hover)]" : ""
                } ${dimmed ? "opacity-55" : ""}`}
              >
                <span className="truncate text-sm text-ink">{SCAN_MODULE_LABEL[entry.module]}</span>
                <div className="flex min-w-0 items-center gap-2">
                  {entry.count > 0 ? (
                    <div
                      aria-hidden="true"
                      className="chart-grow-x flex h-5 overflow-hidden rounded-r-[4px]"
                      style={{ width: `calc((100% - 4.5rem) * ${entry.count / max})`, animationDelay: `${index * 60}ms`, gap: entry.dangerous > 0 && entry.dangerous < entry.count ? 2 : 0 }}
                    >
                      {entry.dangerous > 0 ? <div className="h-full" style={{ flex: `${entry.dangerous} 1 0px`, background: "var(--chart-sev-high)" }} /> : null}
                      {entry.count > entry.dangerous ? (
                        <div className="h-full" style={{ flex: `${entry.count - entry.dangerous} 1 0px`, background: "var(--chart-sev-low)" }} />
                      ) : null}
                    </div>
                  ) : null}
                  <span className="font-mono-data text-xs font-semibold whitespace-nowrap text-ink tabular-nums">
                    {entry.count}
                    {entry.dangerous > 0 ? <span className="text-stone"> ({entry.dangerous})</span> : null}
                  </span>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </ChartCard>
  );
}

const VERDICT_ORDER: readonly IocVerdict[] = ["malicious", "suspicious", "benign", "unknown"];

export const VERDICT_COLOR: Record<IocVerdict, { fill: string; ink: string }> = {
  malicious: { fill: "var(--chart-verdict-malicious)", ink: "var(--chart-on-malicious)" },
  suspicious: { fill: "var(--chart-verdict-suspicious)", ink: "var(--chart-on-suspicious)" },
  benign: { fill: "var(--chart-verdict-benign)", ink: "var(--chart-on-benign)" },
  unknown: { fill: "var(--chart-verdict-unknown)", ink: "var(--chart-on-unknown)" },
};

const BLOCK_GAP = 2;
// Approximate width of a 12px semibold digit or percent sign, plus 8px padding on each side.
const labelWidth = (label: string) => label.length * 7.5 + 16;

export function VerdictBar({ verdicts, plain = false, takeaway }: { verdicts: CommandStats["verdicts"]; plain?: boolean; takeaway?: string | null }) {
  const [wrapRef, width] = useElementWidth<HTMLDivElement>();
  const [active, setActive] = useState<IocVerdict | null>(null);
  const parts = segmentShares(VERDICT_ORDER.map((key) => ({ key, value: verdicts[key] })));
  const total = parts.reduce((sum, part) => sum + part.value, 0);
  const usable = Math.max(width - BLOCK_GAP * Math.max(parts.length - 1, 0), 0);
  const activePart = parts.find((part) => part.key === active);

  const table = (
    <div className="overflow-x-auto">
      <table className={chartTableClass}>
        <caption className="sr-only">Hasil pemeriksaan</caption>
        <thead>
          <tr>
            <th scope="col" className={chartThClass}>Verdict</th>
            <th scope="col" className={chartThClass}>Jumlah</th>
            <th scope="col" className={chartThClass}>Porsi</th>
          </tr>
        </thead>
        <tbody>
          {VERDICT_ORDER.map((key) => (
            <tr key={key}>
              <th scope="row" className={`${chartTdClass} font-medium`}>{VERDICT_LABEL[key]}</th>
              <td className={chartTdClass}>{verdicts[key]}</td>
              <td className={chartTdClass}>{total > 0 ? `${Math.round((verdicts[key] / total) * 100)}%` : "0%"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <ChartCard plain={plain} title="Hasil pemeriksaan" subtitle="Aman, mencurigakan, atau berbahaya" table={table} takeaway={takeaway}>
      <div ref={wrapRef} className="flex h-7 w-full" style={{ gap: BLOCK_GAP }} onMouseLeave={() => setActive(null)}>
        {parts.map((part, index) => {
          const fits = usable * part.share >= labelWidth(part.label);
          return (
            <div
              key={part.key}
              tabIndex={0}
              role="img"
              aria-label={`${VERDICT_LABEL[part.key]}: ${part.value} pemeriksaan, ${part.label}`}
              onMouseEnter={() => setActive(part.key)}
              onFocus={() => setActive(part.key)}
              onBlur={() => setActive(null)}
              className="chart-grow-x flex h-7 min-w-0 items-center rounded-[4px] px-2 text-xs font-semibold"
              style={{
                flex: `${part.value} 1 0px`,
                background: VERDICT_COLOR[part.key].fill,
                color: VERDICT_COLOR[part.key].ink,
                animationDelay: `${index * 80}ms`,
              }}
            >
              {fits ? part.label : null}
            </div>
          );
        })}
      </div>
      <p role="status" className="mt-2 min-h-5 text-xs text-stone">
        {activePart
          ? `${VERDICT_LABEL[activePart.key]}: ${activePart.value} dari ${total} pemeriksaan (${activePart.label})`
          : `${total} pemeriksaan. Arahkan kursor atau fokus ke blok untuk detail.`}
      </p>
      <ul aria-label="Legenda verdict" className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
        {parts.map((part) => (
          <LegendSwatch key={part.key} color={VERDICT_COLOR[part.key].fill} label={VERDICT_LABEL[part.key]} />
        ))}
      </ul>
    </ChartCard>
  );
}
