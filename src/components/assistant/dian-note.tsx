"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

export interface DianNoteData {
  /** Why it shows; a new note of the same kind replaces the old one. */
  kind: "alert" | "morning" | "result";
  text: string;
  tone: "danger" | "info" | "safe";
  primary?: { label: string; onClick: () => void };
  link?: { label: string; href: string };
  /** Closes by itself after this long (for news that needs no answer). */
  autoCloseMs?: number;
}

const TONE: Record<DianNoteData["tone"], string> = {
  danger: "border-rose-400/50",
  info: "border-teal-400/40",
  safe: "border-emerald-400/40",
};

/**
 * A short written note beside Dian. Written, not spoken: an assistant that starts talking by itself in an office
 * is soon switched off. A status region, so screen readers announce it once without moving focus.
 */
export function DianNote({ note, onClose, side }: { note: DianNoteData; onClose: () => void; side: "left" | "right" }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!note.autoCloseMs) return;
    const timer = window.setTimeout(() => closeRef.current(), note.autoCloseMs);
    return () => window.clearTimeout(timer);
  }, [note]);

  return (
    <div role="status" className={`relative w-[min(300px,calc(100vw-2rem))] rounded-2xl border bg-[#0b1220]/95 p-3 text-sm text-slate-100 shadow-2xl backdrop-blur ${TONE[note.tone]}`}>
      <div className="flex items-start gap-2">
        <p className="flex-1 pt-2 leading-snug">{note.text}</p>
        <button type="button" onClick={onClose} aria-label="Tutup catatan Dian" className="-mt-1 -mr-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-lg text-slate-400 hover:text-slate-100">
          ×
        </button>
      </div>
      {note.primary || note.link ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {note.primary ? (
            <button type="button" onClick={note.primary.onClick} className="inline-flex min-h-11 items-center rounded-xl bg-teal-400 px-4 text-xs font-bold text-slate-950 hover:bg-teal-300">
              {note.primary.label}
            </button>
          ) : null}
          {note.link ? (
            <Link href={note.link.href} onClick={onClose} className="inline-flex min-h-11 items-center rounded-xl border border-teal-400/50 px-4 text-xs font-semibold text-teal-200 hover:bg-[var(--accent-tint-bg)]">
              {note.link.label}
            </Link>
          ) : null}
        </div>
      ) : null}
      <span aria-hidden="true" className={`absolute -bottom-[7px] h-3 w-3 rotate-45 border-r border-b bg-[#0b1220] ${side === "right" ? "right-8" : "left-8"} ${TONE[note.tone]}`} />
    </div>
  );
}
