"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

export interface EditorialModuleSpec {
  slug: string;
  code: string;
  shortLabel: string;
  tags: string;
  title: string;
  subtitle: string;
  queueName: string;
  accentHex: string;
  policyLabel: string;
  category: "intelligence" | "forensics" | "hardening";
}

interface EditorialModuleDrawerProps {
  open: boolean;
  onClose: () => void;
  modules: EditorialModuleSpec[];
  selectedSlug: string | null;
  onSelectModule: (mod: EditorialModuleSpec) => void;
}

const FILTER_TABS = [
  { id: "all", label: "Semua (5)" },
  { id: "intelligence", label: "Intelijen & Phishing" },
  { id: "forensics", label: "Forensik Berkas" },
  { id: "hardening", label: "Web & OS Audit" },
] as const;

type FilterCategory = (typeof FILTER_TABS)[number]["id"];

/**
 * Slide-out editorial criteria/module panel modeled after gallery-panel drawers:
 * crisp 1px structural dividers, category filters, animated selection checks,
 * and a sticky action footer.
 */
export function EditorialModuleDrawer({
  open,
  onClose,
  modules,
  selectedSlug,
  onSelectModule,
}: EditorialModuleDrawerProps) {
  const [filter, setFilter] = useState<FilterCategory>("all");

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const visibleModules =
    filter === "all"
      ? modules
      : modules.filter((mod) => mod.category === filter);

  const activeModule =
    modules.find((mod) => mod.slug === selectedSlug) ?? visibleModules[0] ?? modules[0];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Katalog dan Filter 5 Modul Sensor GUARDIANS"
      className="fixed inset-0 z-50 flex justify-end"
    >
      <button
        type="button"
        aria-label="Tutup panel katalog modul"
        onClick={onClose}
        className="flex-1 bg-slate-950/65 backdrop-blur-xs"
      />

      <aside className="editorial-drawer-panel animate-editorial-drawer-right relative flex h-full w-full max-w-lg flex-col border-l border-slate-800 shadow-2xl">
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-5">
          <div>
            <p className="font-mono-data text-[10px] font-semibold tracking-[0.22em] text-teal-400 uppercase">
              Katalog Sensor // 05 Modul
            </p>
            <h2 className="font-editorial mt-1 text-3xl font-bold leading-none text-white">
              Pilih Modul Fokus 3D
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panel katalog"
            className="ui-wipe-btn inline-flex min-h-11 min-w-11 items-center justify-center rounded-[3px] border border-slate-700 px-3 text-xs font-bold tracking-wider text-slate-200 uppercase focus-visible:outline-2 focus-visible:outline-teal-400"
          >
            <span className="ui-wipe-label">Tutup</span>
          </button>
        </div>

        {/* Category Filter Strip */}
        <div
          role="tablist"
          aria-label="Filter kategori modul keamanan"
          className="grid grid-cols-2 gap-1.5 border-b border-slate-800 px-6 py-3.5 sm:grid-cols-4"
        >
          {FILTER_TABS.map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-active={active ? "true" : "false"}
                onClick={() => setFilter(tab.id)}
                className={`ui-wipe-btn min-h-11 rounded-[3px] border px-2 text-[11px] font-bold tracking-wider uppercase focus-visible:outline-2 focus-visible:outline-teal-400 ${
                  active
                    ? "border-teal-400 text-teal-300"
                    : "border-slate-800 text-slate-400 hover:text-white"
                }`}
              >
                <span className="ui-wipe-label block truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable 1px-Divided Checklist */}
        <div className="flex-1 overflow-y-auto px-6 py-2">
          <ul className="divide-y divide-slate-800">
            {visibleModules.map((mod) => {
              const selected = activeModule?.slug === mod.slug;
              return (
                <li key={mod.slug} className="py-4">
                  <button
                    type="button"
                    onClick={() => onSelectModule(mod)}
                    aria-pressed={selected}
                    className="group flex w-full items-start justify-between gap-4 text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-400"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="font-mono-data text-xs font-bold"
                          style={{ color: mod.accentHex }}
                        >
                          {mod.code}
                        </span>
                        <span className="font-mono-data rounded-[3px] border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                          {mod.queueName}
                        </span>
                      </div>

                      <p className="mt-1.5 text-base font-bold text-white transition group-hover:text-teal-300">
                        {mod.title}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-400">
                        {mod.subtitle}
                      </p>
                      <p className="font-mono-data mt-2 text-[10px] tracking-wider text-slate-500">
                        {mod.tags}
                      </p>
                    </div>

                    {/* Crisp Square Selection Check Indicator */}
                    <span
                      aria-hidden="true"
                      className={`mt-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[3px] border transition ${
                        selected
                          ? "border-teal-400 bg-teal-500/20 text-teal-300"
                          : "border-slate-700 text-transparent group-hover:border-slate-500"
                      }`}
                    >
                      <svg viewBox="0 0 16 16" fill="none" className="h-3.5 w-3.5">
                        <path
                          d="M3.5 8.5L6.5 11.5L12.5 4.5"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="square"
                        />
                      </svg>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Sticky Bottom Gradient Action Bar */}
        {activeModule ? (
          <div className="border-t border-slate-800 bg-[#050a14]/95 px-6 py-4 backdrop-blur-md">
            <div className="mb-3 flex items-center justify-between gap-2 text-xs">
              <span className="font-mono-data text-slate-400 uppercase">
                Fokus 3D Aktif
              </span>
              <span className="truncate font-bold text-white">
                {activeModule.code} &bull; {activeModule.title}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <Link
                href={`/dashboard/modules/${activeModule.slug}`}
                onClick={onClose}
                className="editorial-solid-cta ui-wipe-btn ui-wipe-primary inline-flex min-h-11 items-center justify-center rounded-[3px] bg-teal-400 px-4 text-xs font-bold tracking-[0.16em] text-slate-950 uppercase focus-visible:outline-2 focus-visible:outline-teal-300"
              >
                <span className="ui-wipe-label">Buka Modul &rarr;</span>
              </Link>
              <Link
                href="/dashboard"
                onClick={onClose}
                className="ui-wipe-btn inline-flex min-h-11 items-center justify-center rounded-[3px] border border-slate-700 px-4 text-xs font-bold tracking-[0.16em] text-slate-200 uppercase focus-visible:outline-2 focus-visible:outline-teal-400"
              >
                <span className="ui-wipe-label">Ruang Komando</span>
              </Link>
            </div>
          </div>
        ) : null}
      </aside>
    </div>
  );
}
