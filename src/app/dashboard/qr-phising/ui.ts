import type { IocVerdict } from "@/lib/schemas/security";

export const CARD = "rounded-xl border border-slate-800 bg-[#0b1220]/90 p-5";
export const PRIMARY_BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-teal-500 px-5 py-2 text-sm font-bold text-slate-950 hover:bg-teal-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300 disabled:opacity-60";
export const INPUT =
  "min-h-11 rounded-lg border border-slate-700 bg-[#060b16] px-3 text-sm text-white placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-teal-300";
export const SECONDARY_BUTTON =
  "inline-flex min-h-11 items-center rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-semibold text-slate-100 hover:border-sky-400/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300 disabled:opacity-60";

export const VERDICT_STYLE: Record<IocVerdict, { badge: string; panel: string; stroke: string }> = {
  malicious: {
    badge: "border-rose-500/50 bg-rose-950/70 text-rose-200",
    panel: "border-rose-500/50",
    stroke: "#f43f5e",
  },
  suspicious: {
    badge: "border-amber-500/50 bg-amber-950/70 text-amber-200",
    panel: "border-amber-500/50",
    stroke: "#f59e0b",
  },
  benign: {
    badge: "border-emerald-500/50 bg-emerald-950/70 text-emerald-200",
    panel: "border-emerald-500/40",
    stroke: "#22c55e",
  },
  unknown: {
    badge: "border-slate-600 bg-slate-900 text-slate-200",
    panel: "border-slate-700",
    stroke: "#94a3b8",
  },
};
