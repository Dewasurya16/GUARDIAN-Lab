"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/** Tracks an element's content width so SVG charts can lay out in real pixels (text stays 11px on phones). */
export function useElementWidth<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return [ref, width] as const;
}

export function ChartCard({
  title,
  subtitle,
  table,
  className = "",
  plain = false,
  takeaway,
  children,
}: {
  title: string;
  subtitle?: string;
  /** Table twin of the chart; when given, a toggle switches between the two. */
  table?: ReactNode;
  className?: string;
  /** Drops the card frame, for charts that sit inside another panel. */
  plain?: boolean;
  /** One everyday-language sentence saying what the chart means, shown under it. */
  takeaway?: string | null;
  children: ReactNode;
}) {
  const headingId = useId();
  const [showTable, setShowTable] = useState(false);

  return (
    <section aria-labelledby={headingId} className={`min-w-0 ${plain ? "" : "rounded-lg border border-hairline bg-surface p-4 sm:p-5"} ${className}`}>
      <div className={`flex items-start justify-between gap-3 ${plain ? "" : "flex-wrap"}`}>
        <div className="min-w-0">
          <h3 id={headingId} className={`${plain ? "text-sm" : "text-base"} font-semibold text-ink`}>
            {title}
          </h3>
          {subtitle ? <p className="mt-0.5 text-xs text-stone">{subtitle}</p> : null}
        </div>
        {table ? (
          <button
            type="button"
            aria-pressed={showTable}
            onClick={() => setShowTable((prev) => !prev)}
            className="btn-editorial-secondary inline-flex min-h-11 shrink-0 items-center rounded-md px-3 text-xs font-semibold"
          >
            {plain ? (showTable ? "Grafik" : "Tabel") : showTable ? "Lihat Grafik" : "Lihat Tabel"}
          </button>
        ) : null}
      </div>
      <div className={plain ? "mt-2" : "mt-4"}>{showTable && table ? table : children}</div>
      {takeaway ? (
        <p className="mt-2 rounded-md bg-tag px-2.5 py-1.5 text-xs leading-relaxed text-ink">
          <span className="font-semibold">Artinya: </span>
          {takeaway}
        </p>
      ) : null}
    </section>
  );
}

export function LegendSwatch({ color, label }: { color: string; label: string }) {
  return (
    <li className="inline-flex items-center gap-1.5 text-xs text-stone">
      <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: color }} />
      {label}
    </li>
  );
}

export const chartTableClass = "w-full min-w-[20rem] border-collapse text-left text-sm";
export const chartThClass = "border-b border-hairline py-2 pr-3 text-xs font-semibold text-stone";
export const chartTdClass = "border-b border-hairline py-2 pr-3 text-ink tabular-nums";
