"use client";

import { useEffect, useId, useRef, useState, type MouseEvent } from "react";
import {
  THEME_MATERIAL_META,
  type ThemePreference,
  type ThemeTransitionOrigin,
} from "@/components/theme/theme-config";
import { useTheme } from "@/components/theme/theme-provider";

const MODE_OPTIONS: ReadonlyArray<{
  value: ThemePreference;
  label: string;
  material: string;
  canvasHex: string;
  accentHex: string;
}> = [
  {
    value: "light",
    label: "Terang",
    material: "Mineral Paper",
    canvasHex: THEME_MATERIAL_META.light.canvasHex,
    accentHex: THEME_MATERIAL_META.light.accentHex,
  },
  {
    value: "dark",
    label: "Gelap",
    material: "Raw Iron",
    canvasHex: THEME_MATERIAL_META.dark.canvasHex,
    accentHex: THEME_MATERIAL_META.dark.accentHex,
  },
  {
    value: "system",
    label: "Sistem",
    material: "Auto OS",
    canvasHex: "#8A8F8A",
    accentHex: "#1E4635",
  },
];

function getButtonOrigin(event: MouseEvent<HTMLButtonElement>): ThemeTransitionOrigin {
  const rect = event.currentTarget.getBoundingClientRect();
  return {
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2,
  };
}

function SunGlyph() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="currentColor"
      className="h-4 w-4 text-terracotta"
    >
      <path d="M10 2a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-1.5 0v-1.5A.75.75 0 0 1 10 2Zm0 13a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-1.5 0v-1.5A.75.75 0 0 1 10 15Zm8-5a.75.75 0 0 1-.75.75h-1.5a.75.75 0 0 1 0-1.5h1.5A.75.75 0 0 1 18 10ZM5 10a.75.75 0 0 1-.75.75h-1.5a.75.75 0 0 1 0-1.5h1.5A.75.75 0 0 1 5 10Zm10.657-5.657a.75.75 0 0 1 0 1.061l-1.06 1.06a.75.75 0 1 1-1.061-1.06l1.06-1.061a.75.75 0 0 1 1.061 0Zm-9.193 9.193a.75.75 0 0 1 0 1.06l-1.06 1.061a.75.75 0 0 1-1.061-1.06l1.06-1.061a.75.75 0 0 1 1.061 0Zm9.193 2.121a.75.75 0 0 1-1.061 0l-1.06-1.06a.75.75 0 0 1 1.06-1.061l1.061 1.06a.75.75 0 0 1 0 1.061ZM6.464 6.464a.75.75 0 0 1-1.06 0L4.343 5.404a.75.75 0 1 1 1.061-1.061l1.06 1.06a.75.75 0 0 1 0 1.061ZM10 6.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" />
    </svg>
  );
}

function MoonGlyph() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="currentColor"
      className="h-4 w-4 text-terracotta"
    >
      <path d="M17.293 13.293A8 8 0 0 1 6.707 2.707a8.001 8.001 0 1 0 10.586 10.586Z" />
    </svg>
  );
}

function SystemGlyph() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      className="h-4 w-4 text-terracotta"
    >
      <circle cx="10" cy="10" r="6.5" />
      <path d="M10 3.5a6.5 6.5 0 0 1 0 13V3.5Z" fill="currentColor" stroke="none" />
    </svg>
  );
}

function ChevronGlyph({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      className={`h-3.5 w-3.5 text-stone transition-transform duration-150 ${
        open ? "rotate-180 text-terracotta" : ""
      }`}
    >
      <path d="M4 6.25 8 10l4-3.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export interface ThemeToggle3DControl {
  paused: boolean;
  onToggle: () => void;
}

export function ThemeToggle({
  compact = false,
  scene3D,
}: {
  compact?: boolean;
  scene3D?: ThemeToggle3DControl;
}) {
  const {
    theme,
    preference,
    contrast,
    texture,
    mounted,
    toggleTheme,
    setPreference,
    setContrast,
    setTexture,
  } = useTheme();
  const [panelOpen, setPanelOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const mobileTriggerRef = useRef<HTMLButtonElement | null>(null);
  const desktopTriggerRef = useRef<HTMLButtonElement | null>(null);
  const panelId = useId();

  const isLight = !mounted || theme === "light";
  const activePref: ThemePreference = mounted ? preference : "light";
  const activeContrast = mounted ? contrast : "standard";
  const activeTexture = mounted ? texture : "on";

  useEffect(() => {
    if (!panelOpen) return;

    function handlePointerDown(event: globalThis.MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setPanelOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setPanelOpen(false);
        const focusTarget =
          desktopTriggerRef.current && desktopTriggerRef.current.offsetParent !== null
            ? desktopTriggerRef.current
            : mobileTriggerRef.current;
        focusTarget?.focus();
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [panelOpen]);

  const activeGlyph = (
    <span
      aria-hidden="true"
      className="relative inline-flex h-4 w-4 shrink-0 items-center justify-center"
    >
      <span
        className={`absolute inset-0 inline-flex items-center justify-center transition-all duration-300 ease-out ${
          activePref !== "system" && isLight
            ? "scale-100 rotate-0 opacity-100"
            : "scale-50 -rotate-90 opacity-0"
        }`}
      >
        <SunGlyph />
      </span>
      <span
        className={`absolute inset-0 inline-flex items-center justify-center transition-all duration-300 ease-out ${
          activePref !== "system" && !isLight
            ? "scale-100 rotate-0 opacity-100"
            : "scale-50 rotate-90 opacity-0"
        }`}
      >
        <MoonGlyph />
      </span>
      <span
        className={`absolute inset-0 inline-flex items-center justify-center transition-all duration-300 ease-out ${
          activePref === "system"
            ? "scale-100 rotate-0 opacity-100"
            : "scale-50 rotate-45 opacity-0"
        }`}
      >
        <SystemGlyph />
      </span>
    </span>
  );

  const activeLabel =
    activePref === "system" ? "Auto" : isLight ? "Light" : "Dark";

  return (
    <div ref={wrapperRef} className="relative inline-flex items-center">
      {/* Mobile (< sm) single 44x44 trigger opening the full studio appearance panel */}
      <button
        ref={mobileTriggerRef}
        type="button"
        onClick={() => setPanelOpen((prev) => !prev)}
        aria-expanded={panelOpen}
        aria-controls={panelId}
        aria-label="Buka pengaturan tampilan Light dan Dark Mode"
        title="Pengaturan Tampilan (Alt + T untuk ganti cepat)"
        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-hairline bg-surface px-2.5 text-ink transition hover:border-terracotta hover:bg-tag sm:hidden"
      >
        {activeGlyph}
      </button>

      {/* Desktop (sm+) split control: instant 1-click radial flip + studio panel chevron */}
      <div className="hidden items-stretch overflow-hidden rounded-full border border-hairline bg-surface sm:inline-flex">
        <button
          type="button"
          onClick={(event) => toggleTheme(getButtonOrigin(event))}
          aria-pressed={!isLight}
          aria-label={
            isLight
              ? "Aktifkan Mode Gelap (Alt + T)"
              : "Aktifkan Mode Terang (Alt + T)"
          }
          title={
            isLight
              ? "Ganti ke Mode Gelap (Alt + T)"
              : "Ganti ke Mode Terang (Alt + T)"
          }
          className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 bg-surface pr-3 pl-3.5 text-xs font-semibold tracking-[0.14em] text-ink uppercase transition hover:bg-tag"
        >
          {activeGlyph}
          <span className={compact ? "hidden md:inline" : ""}>{activeLabel}</span>
        </button>

        <button
          ref={desktopTriggerRef}
          type="button"
          onClick={() => setPanelOpen((prev) => !prev)}
          aria-expanded={panelOpen}
          aria-controls={panelId}
          aria-label="Opsi tampilan lanjutan (Sistem, Kontras, Tekstur)"
          title="Pengaturan Tampilan Editorial"
          className="inline-flex min-h-11 min-w-11 items-center justify-center border-l border-hairline bg-surface transition hover:bg-tag"
        >
          <ChevronGlyph open={panelOpen} />
        </button>
      </div>

      {/* Editorial Appearance Studio Popover */}
      {panelOpen ? (
        <div
          id={panelId}
          role="dialog"
          aria-label="Panel Tampilan Editorial"
          className="fixed top-16 right-4 z-50 w-[min(19.5rem,calc(100vw-2rem))] rounded-lg border border-hairline bg-surface p-4 text-left sm:absolute sm:top-[calc(100%+0.5rem)] sm:right-0"
        >
          <div className="flex items-center justify-between border-b border-hairline pb-2.5">
            <div>
              <p className="font-mono-data text-[10px] font-bold tracking-[0.18em] text-terracotta uppercase">
                Studio Tampilan
              </p>
              <p className="mt-0.5 text-xs font-semibold text-ink">
                {THEME_MATERIAL_META[isLight ? "light" : "dark"].materialName}
              </p>
            </div>
            <kbd className="font-mono-data rounded border border-hairline bg-tag px-2 py-0.5 text-[10px] font-semibold text-ink">
              Alt + T
            </kbd>
          </div>

          {/* 3-Way Mode Selector */}
          <div className="mt-3">
            <p className="font-mono-data text-[10px] font-semibold tracking-[0.16em] text-stone uppercase">
              Mode Warna
            </p>
            <div
              role="radiogroup"
              aria-label="Pilih mode warna"
              className="mt-2 grid grid-cols-3 gap-1.5"
            >
              {MODE_OPTIONS.map((option) => {
                const selected = activePref === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={(event) => {
                      setPreference(option.value, getButtonOrigin(event));
                    }}
                    className={`flex min-h-11 flex-col items-start justify-between rounded-md border px-2.5 py-2 text-left transition ${
                      selected
                        ? "border-terracotta bg-[var(--accent-tint-bg)] text-[var(--accent-tint-text)]"
                        : "border-hairline bg-canvas text-ink hover:border-terracotta hover:bg-tag"
                    }`}
                  >
                    <span className="flex w-full items-center justify-between gap-1">
                      <span
                        aria-hidden="true"
                        className="inline-flex h-3.5 w-3.5 overflow-hidden rounded-full border border-hairline"
                        style={
                          option.value === "system"
                            ? {
                                background:
                                  "linear-gradient(135deg, #F5F6F4 50%, #141312 50%)",
                              }
                            : { backgroundColor: option.canvasHex }
                        }
                      />
                      {option.value !== "system" ? (
                        <span
                          aria-hidden="true"
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: option.accentHex }}
                        />
                      ) : null}
                    </span>
                    <span className="mt-1.5 text-[11px] font-bold leading-tight">
                      {option.label}
                    </span>
                    <span className="font-mono-data text-[9px] text-stone">
                      {option.material}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Reading Contrast & Material Texture Controls */}
          <div className="mt-3.5 space-y-2 border-t border-hairline pt-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-ink">Kontras Baca</p>
                <p className="text-[11px] text-stone">
                  Pertegas teks &amp; garis hairline
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={activeContrast === "high"}
                onClick={() =>
                  setContrast(activeContrast === "high" ? "standard" : "high")
                }
                className={`font-mono-data inline-flex min-h-11 shrink-0 items-center rounded-md border px-3 text-[11px] font-bold tracking-[0.1em] uppercase transition ${
                  activeContrast === "high"
                    ? "btn-editorial-primary"
                    : "border-hairline bg-canvas text-ink hover:border-terracotta hover:bg-tag"
                }`}
              >
                {activeContrast === "high" ? "Tinggi" : "Standar"}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-ink">Tekstur Material</p>
                <p className="text-[11px] text-stone">
                  {isLight ? "Serat kertas mineral" : "Permukaan besi matte"}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={activeTexture === "on"}
                onClick={() => setTexture(activeTexture === "on" ? "off" : "on")}
                className={`font-mono-data inline-flex min-h-11 shrink-0 items-center rounded-md border px-3 text-[11px] font-bold tracking-[0.1em] uppercase transition ${
                  activeTexture === "on"
                    ? "btn-editorial-primary"
                    : "border-hairline bg-canvas text-ink hover:border-terracotta hover:bg-tag"
                }`}
              >
                {activeTexture === "on" ? "Aktif" : "Mati"}
              </button>
            </div>

            {scene3D ? (
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-ink">Animasi 3D</p>
                  <p className="text-[11px] text-stone">
                    {scene3D.paused
                      ? "Panggung 3D dijeda"
                      : "Panggung 3D aktif berputar"}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={!scene3D.paused}
                  onClick={scene3D.onToggle}
                  className={`font-mono-data inline-flex min-h-11 shrink-0 items-center rounded-md border px-3 text-[11px] font-bold tracking-[0.1em] uppercase transition ${
                    !scene3D.paused
                      ? "btn-editorial-primary"
                      : "border-hairline bg-canvas text-ink hover:border-terracotta hover:bg-tag"
                  }`}
                >
                  {scene3D.paused ? "Jeda" : "Aktif"}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
