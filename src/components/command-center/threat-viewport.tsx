"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ORBIT_RINGS,
  SEVERITY_ORDER,
  type IndicatorLink,
} from "@/components/command-center/chart-math";
import { ORBIT_THEMES } from "@/components/command-center/flow-math";
import { ThreatOrbitCanvas } from "@/components/command-center/threat-orbit-canvas";
import { useTheme } from "@/components/theme/theme-provider";
import type { CommandStats, OrbitCase } from "@/features/command-center/stats";
import { SCAN_MODULE_LABEL } from "@/features/scan-history/labels";
import type { ScanSummaryModule } from "@/features/scan-history/summarize";

// The viewport follows the theme, so overlays sit on a translucent surface and use the theme's text tokens.
export const HUD_SURFACE =
  "bg-[color-mix(in_srgb,var(--bg-surface)_86%,transparent)] backdrop-blur-[2px]";
const ICON_BUTTON = `inline-flex h-11 w-11 items-center justify-center rounded-md border border-hairline ${HUD_SURFACE} text-sm font-bold text-ink transition hover:border-[var(--accent-primary)]`;

export function ThreatViewport({
  stats,
  links,
  focused,
  highlightedId,
  highlightedModule,
  onHover,
  onSelect,
  onClearFocus,
  onModuleHover,
}: {
  stats: CommandStats;
  links: IndicatorLink[];
  focused: OrbitCase | undefined;
  highlightedId: string | null;
  highlightedModule: ScanSummaryModule | null;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
  onClearFocus: () => void;
  onModuleHover: (module: ScanSummaryModule | null) => void;
}) {
  const { theme } = useTheme();
  const palette = ORBIT_THEMES[theme];
  const [paused, setPaused] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const [helpOpen, setHelpOpen] = useState(false);
  // Without WebGL the canvas shows a plain case list; the camera controls and the map legend would be dead weight.
  const [webgl, setWebgl] = useState(true);

  useEffect(() => {
    const probe = document.createElement("canvas");
    setWebgl(Boolean(probe.getContext("webgl2") ?? probe.getContext("webgl")));
  }, []);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches)
      setPaused(true);
  }, []);

  useEffect(() => {
    if (!helpOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setHelpOpen(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [helpOpen]);

  const ringLabels = useMemo(
    () => ORBIT_RINGS.map((module) => SCAN_MODULE_LABEL[module]).join(", "),
    [],
  );

  return (
    <div
      className="relative h-full min-h-[340px] overflow-hidden rounded-lg border border-hairline"
      style={{ background: palette.background }}
    >
      <ThreatOrbitCanvas
        cases={stats.orbit}
        links={links}
        modules={stats.modules}
        totals={stats.totals}
        theme={theme}
        highlightedId={highlightedId}
        focusedId={focused?.id ?? null}
        highlightedModule={highlightedModule}
        paused={paused}
        resetSignal={resetSignal}
        onHover={onHover}
        onSelect={onSelect}
        onClearFocus={onClearFocus}
        onModuleHover={onModuleHover}
        className="h-full"
      />

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-2.5">
        <div className="pointer-events-auto flex min-w-0 flex-wrap gap-2">
          {focused ? (
            <button
              type="button"
              onClick={onClearFocus}
              className={`${ICON_BUTTON} w-auto gap-2 px-3 text-xs`}
            >
              <span className="font-mono-data text-terracotta">
                {focused.code}
              </span>
              <span>Keluar Fokus</span>
            </button>
          ) : null}
          {stats.truncated ? (
            <p
              className={`rounded-md border border-[var(--status-warn-border)] px-2.5 py-1.5 text-[11px] text-[var(--status-warn-text)] ${HUD_SURFACE}`}
            >
              Hanya pemeriksaan terbaru yang dihitung, angka sebenarnya bisa
              lebih besar
            </p>
          ) : null}
        </div>
        {webgl ? (
          <div className="pointer-events-auto flex shrink-0 gap-1.5">
            <button
              type="button"
              aria-label="Reset kamera ke sudut awal"
              title="Reset kamera"
              onClick={() => {
                onClearFocus();
                setResetSignal((value) => value + 1);
              }}
              className={ICON_BUTTON}
            >
              &#8634;
            </button>
            <button
              type="button"
              aria-pressed={paused}
              aria-label={paused ? "Putar animasi orbit" : "Jeda animasi orbit"}
              title={paused ? "Putar orbit" : "Jeda orbit"}
              onClick={() => setPaused((prev) => !prev)}
              className={ICON_BUTTON}
            >
              {paused ? "▶" : "❚❚"}
            </button>
            <button
              type="button"
              aria-expanded={helpOpen}
              aria-controls="orbit-help"
              aria-label="Cara membaca peta"
              title="Cara membaca peta"
              onClick={() => setHelpOpen((prev) => !prev)}
              className={ICON_BUTTON}
            >
              ?
            </button>
          </div>
        ) : null}
      </div>

      {helpOpen ? (
        <div
          id="orbit-help"
          role="dialog"
          aria-label="Cara membaca peta"
          className={`absolute top-16 right-2.5 z-10 w-[min(22rem,calc(100%-1.25rem))] rounded-lg border border-hairline p-4 text-xs text-stone shadow-sm ${HUD_SURFACE}`}
        >
          <ol className="space-y-2">
            <li>
              <span className="font-semibold text-ink">
                Peta ini dibaca dari belakang ke depan.
              </span>{" "}
              Tiap tautan, berkas, atau perangkat yang diperiksa berjalan dari
              menara, lewat inti, lalu yang berbahaya menjadi titik kasus.
            </li>
            <li>
              <span className="font-semibold text-ink">1 Menara:</span> satu
              menara untuk satu alat pemeriksa. Makin tinggi, makin sering
              dipakai. Bagian atas yang berwarna menunjukkan berapa yang
              berbahaya.
            </li>
            <li>
              <span className="font-semibold text-ink">2 Inti:</span> tempat
              semua hasil diperiksa. Butiran cahaya yang mengalir masuk
              menunjukkan kesibukannya.
            </li>
            <li>
              <span className="font-semibold text-ink">3 Titik kasus:</span>{" "}
              tiap titik satu masalah yang perlu ditangani. Makin tinggi dan
              terang, makin gawat. Lingkaran dari dalam ke luar: {ringLabels}.
            </li>
            <li>
              <span className="font-semibold text-ink">Garis lengkung:</span>{" "}
              menghubungkan kasus dengan sumber yang sama, kemungkinan dari
              pelaku yang sama.
            </li>
            <li>
              <span className="font-semibold text-ink">Cara pakai:</span> seret
              untuk memutar, klik titik untuk melihat detailnya, tekan Escape
              untuk kembali. Dengan keyboard: pilih peta lalu tekan Enter untuk
              membuka kasus paling gawat.
            </li>
          </ol>
          <button
            type="button"
            onClick={() => setHelpOpen(false)}
            className="btn-editorial-secondary mt-3 inline-flex min-h-11 items-center rounded-md px-3 text-xs font-semibold"
          >
            Tutup Panduan
          </button>
        </div>
      ) : null}

      {webgl ? (
        <ul
          aria-label="Legenda peta"
          className={`pointer-events-none absolute bottom-2.5 left-2.5 flex max-w-[calc(100%-1.25rem)] flex-wrap gap-x-3 gap-y-1 rounded-md border border-hairline px-2.5 py-1.5 text-[11px] text-ink ${HUD_SURFACE}`}
        >
          <li className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block h-2 w-2 rounded-full ring-1 ring-black/15"
              style={{ background: palette.flowDanger }}
            />
            Berbahaya
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block h-2 w-2 rounded-full ring-1 ring-black/15"
              style={{ background: palette.flowSafe }}
            />
            Tidak berbahaya
          </li>
          <li className="inline-flex items-center gap-1">
            <span aria-hidden="true" className="inline-flex gap-0.5">
              {SEVERITY_ORDER.map((severity) => (
                <span
                  key={severity}
                  className="inline-block h-2 w-2 rounded-full ring-1 ring-black/15"
                  style={{ background: palette.severity[severity] }}
                />
              ))}
            </span>
            Kasus ringan ke gawat
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block h-0.5 w-4"
              style={{ background: palette.link }}
            />
            Sumber sama
          </li>
        </ul>
      ) : null}
    </div>
  );
}
