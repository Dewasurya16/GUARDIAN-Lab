"use client";

import { useState } from "react";
import { BotAssessmentResult } from "./bot-assessment-panel";
import type { IdentityNode } from "@/features/identity-osint/types";
import { calculateBotScore, type BotScoreInput } from "@/features/identity-osint/bot-score";

const fields = [
  { key: "ageDays", label: "Usia akun", unit: "hari", help: "Selisih tanggal pengamatan dan tanggal pembuatan akun." },
  { key: "postsPerDay", label: "Frekuensi posting", unit: "posting / hari", help: "(Jumlah sampel − 1) × 24 / rentang jam antara posting pertama dan terakhir." },
  { key: "intervalCv", label: "Variasi interval (CV)", unit: "rasio", help: "Simpangan baku interval ÷ rata-rata interval. Mendekati 0 berarti semakin teratur." },
  { key: "duplicatePercent", label: "Konten berulang", unit: "%", help: "Posting duplikat setelah kemunculan pertama ÷ jumlah sampel × 100." },
  { key: "sampleSize", label: "Jumlah sampel", unit: "posting", help: "Minimal 20 posting; gunakan sampel yang sama untuk semua parameter." },
  { key: "windowHours", label: "Rentang pengamatan", unit: "jam", help: "Minimal 24 jam antara posting pertama dan terakhir dalam sampel." },
] as const;
type Values = Record<keyof BotScoreInput, string>;
const empty: Values = { ageDays: "", postsPerDay: "", intervalCv: "", duplicatePercent: "", sampleSize: "", windowHours: "" };
const control = "mt-2 min-h-11 w-full rounded-xl border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white focus:outline-2 focus:outline-teal-400";

export function BotScoreWorkspace({ nodes = [] }: { nodes?: IdentityNode[] }) {
  const [values, setValues] = useState<Values>(empty);
  const [account, setAccount] = useState("");
  const [source, setSource] = useState("Input manual analis");
  const [result, setResult] = useState<ReturnType<typeof calculateBotScore> | null>(null);
  const profiles = nodes.filter(n => n.activity?.sampleKind === "posts");
  function update(key: keyof Values, value: string) {
    setValues(v => ({ ...v, [key]: value })); setResult(null);
  }
  return <section aria-label="Analisis indikasi bot" className="space-y-5">
    <header className="rounded-2xl border border-teal-400/20 bg-gradient-to-br from-teal-400/10 via-[#0b1220] to-[#0b1220] p-6">
      <p className="font-mono-data text-xs tracking-widest text-teal-300">SOCIAL ACCOUNT INTELLIGENCE / 01</p>
      <h2 className="mt-3 text-2xl font-bold text-white">Kenali pola di balik akun.</h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">Analisis indikasi bot dari aktivitas publik. Masukkan metrik pengamatan, telusuri kontribusi parameter, lalu tinjau skor otomatisasi.</p>
      <div className="mt-5 flex flex-wrap gap-2 text-xs text-teal-200"><span className="rounded-full border border-teal-400/20 px-3 py-1">4 parameter berbobot</span><span className="rounded-full border border-teal-400/20 px-3 py-1">Perhitungan transparan</span><span className="rounded-full border border-teal-400/20 px-3 py-1">Heuristik v1</span></div>
    </header>
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(320px,1fr)]">
      <form onSubmit={e => { e.preventDefault(); const number = (key: keyof Values) => values[key].trim() === "" ? null : Number(values[key]); setResult(calculateBotScore({ ageDays: number("ageDays"), postsPerDay: number("postsPerDay"), intervalCv: number("intervalCv"), duplicatePercent: number("duplicatePercent"), sampleSize: number("sampleSize") ?? 0, windowHours: number("windowHours") ?? 0 })); }} className="space-y-5 rounded-2xl border border-slate-800 bg-[#0b1220] p-5">
        <div><h3 className="font-semibold text-white">01 / Data pengamatan</h3><p className="mt-1 text-xs text-slate-400">Kosongkan metrik yang tidak diketahui. Username saja tidak mengambil data otomatis.</p></div>
        {profiles.length ? <label className="block text-sm text-slate-300">Gunakan hasil OSINT<select className={control} defaultValue="" onChange={e => { const node = profiles.find(n => n.id === e.target.value); if (!node?.activity) return; const a = node.activity; setAccount(node.label); setSource(`${a.source} · ${a.sourceUrl} · ${a.checkedAt}`); setValues({ ageDays: String(a.accountAgeDays ?? ""), postsPerDay: String(a.postsPerDay ?? ""), intervalCv: String(a.intervalVariation ?? ""), duplicatePercent: "", sampleSize: String(a.sampleSize), windowHours: String(a.windowHours) }); setResult(null); }}><option value="" disabled>Pilih akun dengan metrik posting</option>{profiles.map(n => <option key={n.id} value={n.id}>{n.label}</option>)}</select></label> : null}
        <label className="block text-sm text-slate-300">Username / URL profil<input className={control} value={account} onChange={e => { setAccount(e.target.value); setResult(null); }} placeholder="@username atau URL profil" maxLength={500}/></label>
        <label className="block text-sm text-slate-300">Sumber dan waktu pengamatan<input className={control} value={source} onChange={e => { setSource(e.target.value); setResult(null); }} maxLength={1000}/></label>
        <div className="grid gap-4 sm:grid-cols-2">{fields.map(f => <label key={f.key} className="block text-sm text-slate-300">{f.label}<span className="ml-2 text-xs text-slate-500">{f.unit}</span><input type="number" min="0" max={f.key === "duplicatePercent" ? 100 : undefined} step={f.key === "sampleSize" ? 1 : "any"} className={control} value={values[f.key]} placeholder="Belum tersedia" onChange={e => update(f.key, e.target.value)}/><span className="mt-2 block text-xs leading-relaxed text-slate-400">{f.help}</span></label>)}</div>
        <div className="flex flex-wrap gap-3"><button type="submit" data-assistant-action="run" data-assistant-label="Hitung skor bot" className="min-h-11 rounded-xl bg-teal-400 px-5 text-sm font-bold text-slate-950 hover:bg-teal-300">Hitung skor indikasi</button><button type="button" onClick={() => { setValues(empty); setAccount(""); setSource("Input manual analis"); setResult(null); }} className="min-h-11 rounded-xl border border-slate-700 px-4 text-sm text-slate-300">Reset</button></div>
      </form>
      <aside aria-live="polite" className="space-y-4 rounded-2xl border border-slate-800 bg-[#0b1220] p-5">
        <h3 className="font-semibold text-white">02 / Hasil perhitungan manual</h3>
        <p className="break-words text-sm text-slate-300">{account || "Akun belum diberi label"}</p>
        {result ? <BotAssessmentResult result={result}/> : <p className="rounded-xl border border-dashed border-slate-700 p-8 text-sm leading-relaxed text-slate-400">Isi data pengamatan, lalu pilih Hitung skor indikasi. Skor dan kontribusi tiap parameter akan tampil di sini.</p>}
        <p className="break-words text-xs text-slate-400">Sumber: {source || "Belum dicatat"}</p>
        <p className="text-xs leading-relaxed text-amber-200">Data manual berasal dari input analis dan belum diverifikasi oleh server. Gunakan periode serta sampel yang sama untuk seluruh parameter.</p>
      </aside>
    </div>
    <details className="rounded-2xl border border-slate-800 p-5 text-sm text-slate-300"><summary className="cursor-pointer font-semibold">03 / Dasar perhitungan & batasan</summary><p className="mt-4">Skor = pembulatan Σ(skor parameter × bobot) ÷ Σ(bobot tersedia). Data yang kosong tidak dianggap bernilai nol. Minimal cakupan 80%, 20 posting, rentang 24 jam, serta frekuensi dan CV wajib tersedia.</p><ul className="mt-3 space-y-2">{calculateBotScore({ ageDays: null, postsPerDay: null, intervalCv: null, duplicatePercent: null, sampleSize: 0, windowHours: 0 }).factors.map(f => <li key={f.label}>{f.label} ({f.weight}%): {f.rule}.</li>)}</ul><p className="mt-3 text-xs text-slate-400">Gunakan posting dari periode dan akun yang sama. CV dihitung dari interval antarposting berurutan. Untuk duplikat, bandingkan teks setelah spasi dan kapitalisasi dinormalisasi. Periksa konteks konten, sumber, serta pola percakapan sebelum mengambil kesimpulan. Event GitHub tidak diperlakukan sebagai posting sosial.</p></details>
  </section>;
}
