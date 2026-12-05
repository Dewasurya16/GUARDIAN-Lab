"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

export interface LaunchModule {
  code: string;
  href: string;
  title: string;
  desc: string;
  comingSoon?: boolean;
}

export function ScanLauncher({ modules }: { modules: readonly LaunchModule[] }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls="scan-launcher-menu"
        onClick={() => setOpen((prev) => !prev)}
        className="btn-editorial-primary inline-flex min-h-11 items-center gap-2 rounded-md px-4 text-sm font-semibold"
      >
        <span className="sm:hidden">Scan</span>
        <span className="hidden sm:inline">Mulai Scan</span>
        <span aria-hidden="true" className={`text-xs transition ${open ? "rotate-180" : ""}`}>
          &#9662;
        </span>
      </button>
      {open ? (
        <ul
          id="scan-launcher-menu"
          aria-label="Pilih modul scan"
          className="absolute right-0 z-40 mt-2 w-[min(20rem,calc(100vw-2rem))] divide-y divide-hairline overflow-hidden rounded-lg border border-hairline bg-surface shadow-sm"
        >
          {modules.map((mod) => (
            <li key={mod.href}>
              <Link
                href={mod.href}
                onClick={() => setOpen(false)}
                className="flex min-h-11 items-start gap-3 px-3 py-2.5 transition hover:bg-[var(--table-row-hover)]"
              >
                <span className="font-mono-data mt-0.5 shrink-0 rounded border border-hairline bg-tag px-1.5 py-0.5 text-[10px] font-bold text-ink">
                  {mod.code}
                </span>
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-ink">
                    {mod.title}
                    {mod.comingSoon ? (
                      <span className="font-mono-data rounded border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-1.5 text-[10px] font-bold text-[var(--status-warn-text)] uppercase">
                        Segera
                      </span>
                    ) : null}
                  </span>
                  <span className="block text-xs text-stone">{mod.desc}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
