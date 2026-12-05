"use client";

import { RATES, type DianSettings } from "./dian-settings";

const RATE_LABEL: Record<DianSettings["rate"], string> = { 0.9: "Pelan", 1: "Normal", 1.15: "Agak cepat", 1.3: "Cepat" };
const TOGGLES: { key: "fillers" | "proactive" | "morning"; label: string; hint: string }[] = [
  { key: "fillers", label: "Respons cepat", hint: "Dian bilang \"sebentar ya\" selagi menyiapkan jawaban." },
  { key: "proactive", label: "Kabari kasus kritis baru", hint: "Dian melambai dan menulis catatan, tanpa bersuara." },
  { key: "morning", label: "Tawarkan ringkasan tiap hari", hint: "Di kunjungan pertama setiap hari." },
];

export function DianSettingsPanel({ settings, onChange, onClose }: { settings: DianSettings; onChange: (patch: Partial<DianSettings>) => void; onClose: () => void }) {
  return (
    <div className="mt-3 space-y-3 border-t border-slate-800 pt-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold">Pengaturan Dian</h2>
        <button type="button" onClick={onClose} className="-my-2 inline-flex min-h-11 items-center px-1 text-xs font-semibold text-teal-200 hover:text-white">Selesai</button>
      </div>
      <fieldset>
        <legend className="text-xs text-slate-400">Kecepatan bicara</legend>
        <div className="mt-1 grid grid-cols-4 gap-1">
          {RATES.map((rate) => (
            <label key={rate} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-1 text-center text-xs ${settings.rate === rate ? "border-teal-400/60 bg-teal-400/10 font-semibold text-teal-100" : "border-slate-700 text-slate-300 hover:border-slate-500"}`}>
              <input type="radio" name="dian-rate" value={rate} checked={settings.rate === rate} onChange={() => onChange({ rate })} className="sr-only" />
              {RATE_LABEL[rate]}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex min-h-11 cursor-pointer items-start gap-2.5 text-xs">
        <input type="checkbox" checked={settings.motion === "calm"} onChange={(event) => onChange({ motion: event.target.checked ? "calm" : "full" })} className="accent-teal-500 mt-0.5 h-4 w-4 shrink-0" />
        <span><span className="font-semibold">Gerakan tenang</span><span className="block text-slate-400">Tanpa gestur, anggukan, dan aksi santai.</span></span>
      </label>
      {TOGGLES.map((toggle) => (
        <label key={toggle.key} className="flex min-h-11 cursor-pointer items-start gap-2.5 text-xs">
          <input type="checkbox" checked={settings[toggle.key]} onChange={(event) => onChange({ [toggle.key]: event.target.checked })} className="accent-teal-500 mt-0.5 h-4 w-4 shrink-0" />
          <span><span className="font-semibold">{toggle.label}</span><span className="block text-slate-400">{toggle.hint}</span></span>
        </label>
      ))}
    </div>
  );
}
