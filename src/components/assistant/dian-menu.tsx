"use client";

import { useEffect, useRef } from "react";

/** Options beside Dian: move her to the other corner, open her settings, or fold her away. */
export function DianMenu({ open, onOpenChange, side, onMove, onSettings, onHide }: {
  open: boolean; onOpenChange: (open: boolean) => void; side: "left" | "right";
  onMove: () => void; onSettings: () => void; onHide: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { onOpenChange(false); toggle.current?.focus(); }
    };
    const onPointer = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) onOpenChange(false); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onPointer); };
  }, [open, onOpenChange]);

  const choose = (action: () => void) => () => { onOpenChange(false); action(); };
  const item = "flex min-h-11 w-full items-center rounded-lg px-3 text-left text-xs text-slate-100 hover:bg-[var(--accent-tint-bg)] focus-visible:bg-[var(--accent-tint-bg)]";
  return (
    <div ref={box} className="relative">
      <button ref={toggle} type="button" onClick={() => onOpenChange(!open)} aria-haspopup="menu" aria-expanded={open} aria-label="Opsi Dian"
        className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-slate-700 bg-[#0b1220]/90 text-slate-300 shadow-lg hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300">
        <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4" fill="currentColor"><circle cx="3" cy="8" r="1.5" /><circle cx="8" cy="8" r="1.5" /><circle cx="13" cy="8" r="1.5" /></svg>
      </button>
      {open ? (
        <div role="menu" aria-label="Opsi Dian" className={`absolute bottom-12 w-48 rounded-xl border border-slate-700 bg-[#0b1220]/95 p-1 shadow-2xl backdrop-blur ${side === "right" ? "right-0" : "left-0"}`}>
          <button type="button" role="menuitem" onClick={choose(onMove)} className={item}>{side === "right" ? "Pindah ke kiri" : "Pindah ke kanan"}</button>
          <button type="button" role="menuitem" onClick={choose(onSettings)} className={item}>Pengaturan Dian</button>
          <button type="button" role="menuitem" onClick={choose(onHide)} className={item}>Sembunyikan Dian</button>
        </div>
      ) : null}
    </div>
  );
}
