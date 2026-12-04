"use client";

import React from "react";
import type { AttributionConfidence, HuntAnalysis, HuntStage } from "@/features/apt-hunting/types";
import { safeIndicatorLabel } from "@/features/apt-hunting/display";

const panel = "rounded-2xl border border-slate-800 bg-[#0b1220]/95 p-5 sm:p-6";
const stageStyle: Record<HuntStage["status"], { label: string; dot: string }> = {
  done: { label: "Selesai", dot: "bg-teal-400" }, partial: { label: "Sebagian", dot: "bg-amber-300" },
  skipped: { label: "Dilewati", dot: "bg-slate-500" }, failed: { label: "Gagal", dot: "bg-rose-400" },
};
const confidenceStyle: Record<AttributionConfidence, string> = {
  rendah: "border-slate-500 text-slate-200", sedang: "border-amber-300 text-amber-200", tinggi: "border-rose-300 text-rose-200",
};
const basisLabel = { ai_validated: "Hipotesis AI yang telah divalidasi", deterministic: "Korelasi bukti deterministik", none: "Tidak ada kandidat" };

function Confidence({ value }: { value: AttributionConfidence }) {
  return <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${confidenceStyle[value]}`}>Keyakinan {value}</span>;
}

/** Stages 1–5 and the actor estimate. Categorical confidence only; never a probability. */
export function StagedHuntPanel({ analysis }: { analysis: HuntAnalysis }) {
  const { estimate, ai } = analysis;
  const evidence = new Map(analysis.evidenceIndex.map(e => [e.id, e]));
  return <section aria-label="Threat hunting bertahap dan perkiraan pelaku" className="space-y-5">
    <div className={panel}>
      <p className="text-xs font-semibold tracking-widest text-teal-300 uppercase">Perkiraan pelaku (atribusi)</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <h3 className="text-2xl font-bold text-white">{estimate.label}</h3><Confidence value={estimate.confidence}/>
      </div>
      <p className="mt-1 text-xs text-slate-400">Dasar: {basisLabel[estimate.basis]}</p>
      <p className="mt-3 text-sm leading-relaxed text-slate-300">{estimate.rationale}</p>
      {estimate.evidenceIds.length ? <details className="mt-3 text-sm text-slate-300"><summary className="min-h-11 cursor-pointer py-2">Bukti yang dikutip ({estimate.evidenceIds.length})</summary>
        <ul className="mt-2 space-y-2">{estimate.evidenceIds.map(id => { const e = evidence.get(id); return <li key={id} className="break-words text-xs leading-relaxed">
          <span className="text-sky-300">{e?.source ?? "?"} · {e?.relation}</span> — <span className="font-mono-data">{e ? safeIndicatorLabel(e.indicator) : id}</span><br/>{e?.summary}</li>; })}</ul></details> : null}
      <p className="mt-3 text-xs leading-relaxed text-amber-200">Perkiraan untuk membantu analis, bukan atribusi final. Keyakinan &quot;tinggi&quot; tidak pernah ditetapkan otomatis; memerlukan laporan yang menyebut kelompok untuk indikator yang sama dan verifikasi analis.</p>
    </div>

    <div className={panel}><h3 className="text-lg font-bold text-white">Tahapan hunting</h3>
      <ol className="mt-4 space-y-3">{analysis.stages.map((stage, i) => <li key={stage.id} className="flex gap-3">
        <span className={`mt-1.5 size-2.5 shrink-0 rounded-full ${stageStyle[stage.status].dot}`} aria-hidden/>
        <div className="min-w-0"><p className="text-sm font-semibold text-slate-100">{i + 1}. {stage.label} <span className="font-normal text-slate-400">· {stageStyle[stage.status].label}</span></p>
          <p className="mt-1 text-xs leading-relaxed text-slate-400 break-words">{stage.detail}</p></div>
      </li>)}</ol>
      {analysis.pivots.length ? <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[480px] text-left text-xs">
        <thead className="text-slate-400"><tr><th className="py-2 pr-3 font-medium">Indikator turunan</th><th className="py-2 pr-3 font-medium">Asal</th><th className="py-2 pr-3 font-medium">Laporan</th><th className="py-2 font-medium">Kecocokan APT baru</th></tr></thead>
        <tbody>{analysis.pivots.map(p => <tr key={p.indicator} className="border-t border-slate-800 text-slate-200">
          <td className="py-2 pr-3 font-mono-data break-all">{safeIndicatorLabel(p.indicator)}</td><td className="py-2 pr-3">{p.origin}</td>
          <td className={`py-2 pr-3 ${p.reported ? "text-rose-300" : ""}`}>{p.reported ? "Ada" : "Tidak ada"}</td><td className="py-2">{p.newAptMatches}</td></tr>)}</tbody>
      </table></div> : null}
    </div>

    {analysis.candidates.length ? <div className={panel}><h3 className="text-lg font-bold text-white">Kandidat kelompok</h3>
      <div className="mt-4 space-y-4">{analysis.candidates.map(c => <article key={c.actorId} className="border-t border-slate-800 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold text-amber-200">{c.actorName}</h4>
          <span className="text-xs text-slate-400">Batas keyakinan: <strong className="text-slate-200">{c.cap}</strong> · {c.evidenceIds.length} bukti</span></div>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed text-slate-400">{c.reasons.map(r => <li key={r}>{r}</li>)}</ul>
      </article>)}</div>
      {analysis.malwareFamilies.length ? <p className="mt-4 text-xs text-slate-400">Famili malware dilaporkan: <span className="text-slate-200">{analysis.malwareFamilies.join(", ")}</span> — label malware bukan identitas pelaku.</p> : null}
    </div> : null}

    <div className={panel}><h3 className="text-lg font-bold text-white">Analisis AI</h3>
      <p className="mt-2 text-xs text-slate-400">{ai.message}{ai.provider ? ` · ${ai.provider}${ai.model ? ` / ${ai.model}` : ""}` : ""}</p>
      {ai.summary ? <p className="mt-3 text-sm leading-relaxed text-slate-300">{ai.summary}</p> : null}
      {ai.hypotheses.length ? <div className="mt-4 space-y-4">{ai.hypotheses.map((h, i) => <article key={`${h.label}-${i}`} className="border-t border-slate-800 pt-3">
        <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-slate-400">{i === 0 ? "Utama" : `Alternatif ${i}`}</span>
          <h4 className="font-semibold text-slate-100">{h.label}</h4><Confidence value={h.confidence}/>
          <span className="text-xs text-slate-400">{h.basis === "evidence" ? "berbasis bukti" : "pengetahuan model (belum terbukti)"}</span></div>
        <p className="mt-2 text-sm leading-relaxed text-slate-300">{h.rationale}</p>
        {h.counterEvidence.length ? <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-slate-400">{h.counterEvidence.map(c => <li key={c}>Melemahkan: {c}</li>)}</ul> : null}
        {h.adjusted ? <p className="mt-2 text-xs text-amber-200">Disesuaikan validator: {h.adjusted}.</p> : null}
      </article>)}</div> : null}
      {ai.gaps.length || ai.nextSteps.length ? <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div><h4 className="text-sm font-semibold text-slate-300">Celah bukti</h4><ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed text-slate-400">{ai.gaps.map(g => <li key={g}>{g}</li>)}</ul></div>
        <div><h4 className="text-sm font-semibold text-slate-300">Langkah lanjutan</h4><ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed text-slate-400">{ai.nextSteps.map(s => <li key={s}>{s}</li>)}</ul></div>
      </div> : null}
    </div>
  </section>;
}
