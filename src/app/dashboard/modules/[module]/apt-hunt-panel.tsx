"use client";

import React, { useState } from "react";
import type { HuntReport, HuntSourceStatus } from "@/features/apt-hunting/types";
import { safeIndicatorLabel } from "@/features/apt-hunting/display";
import { StagedHuntPanel } from "./staged-hunt-panel";

const stateLabels: Record<HuntSourceStatus["state"], string> = {
  ok: "Selesai", empty: "Tidak ditemukan", skipped: "Dilewati", unconfigured: "Belum dikonfigurasi", limited: "Batas kuota", error: "Tidak dapat diperiksa",
};
const stamp = (value: string | null) => value ? new Date(value).toLocaleString("id-ID") : "Waktu observasi tidak diketahui";
const relationLabels = { direct: "Kecocokan langsung", url_host: "Hostname pada URL", dns_resolution: "Hubungan melalui DNS", payload_hash: "Hubungan melalui hash payload" };
const panel = "rounded-2xl border border-slate-800 bg-[#0b1220]/95 p-5 sm:p-6";
const button = "inline-flex min-h-11 items-center justify-center rounded-lg border border-slate-600 px-4 py-2 text-sm font-semibold text-slate-100 hover:border-teal-400";

/** Export the review surface only. Never export hidden URL queries, raw payloads or credentials. */
export function makeHuntExport(report: HuntReport, reviewed: boolean, note: string) {
  return {
    schemaVersion: 1, checkedAt: report.checkedAt, target: safeIndicatorLabel(report.target), targetKind: report.targetKind,
    reputation: report.reputation, reputationMessage: report.reputationMessage, dataset: report.dataset,
    aptMatches: report.aptMatches.map(m => ({ ...m, indicator: safeIndicatorLabel(m.indicator),
      origins: m.origins.map(o => ({ ...o, raw: safeIndicatorLabel(o.raw) })) })),
    evidence: report.evidence.map(e => ({ ...e, indicator: safeIndicatorLabel(e.indicator) })),
    sourceStatus: report.sourceStatus, limitations: report.limitations,
    ...(report.analysis ? { stagedHunt: { ...report.analysis, pivots: report.analysis.pivots.map(p => ({ ...p, indicator: safeIndicatorLabel(p.indicator) })) } } : {}),
    review: { reviewed, note, scope: "Catatan pada ekspor ini; tidak disimpan ke server atau menetapkan atribusi." },
  };
}

export function AptHuntPanel({ report }: { report: HuntReport }) {
  const [reviewed, setReviewed] = useState(false);
  const [note, setNote] = useState("");
  const direct = report.aptMatches.filter(m => m.relation === "direct");
  const actors = [...new Map(report.aptMatches.map(m => [m.actorId, m])).values()];
  function download() {
    const blob = new Blob([JSON.stringify(makeHuntExport(report, reviewed, note), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob); const a = document.createElement("a");
    a.href = url; a.download = "guardians-apt-hunt.json"; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <section aria-label="Hasil threat hunting APT" className="space-y-5" aria-live="polite">
    <div className={panel}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0"><p className="text-xs font-semibold tracking-widest text-teal-300 uppercase">Threat hunting / {report.targetKind}</p>
          <h2 className="mt-2 break-all font-mono-data text-xl font-bold text-white">{safeIndicatorLabel(report.target)}</h2>
          <p className="mt-2 text-xs text-slate-400">Diperiksa {stamp(report.checkedAt)}</p></div>
        <button type="button" onClick={download} className={button}>Ekspor laporan JSON</button>
      </div>
      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <div className="space-y-2"><h3 className="text-sm font-semibold text-slate-300">Reputasi indikator</h3>
          <p className={`text-lg font-bold ${report.reputation === "reported_malicious" ? "text-rose-300" : report.reputation === "needs_review" ? "text-amber-200" : "text-slate-100"}`}>
            {{ reported_malicious: "Ada laporan berbahaya", needs_review: "Perlu ditinjau", no_reports: "Belum ada laporan berbahaya", unavailable: "Belum dapat dinilai" }[report.reputation]}</p>
          <p className="text-sm leading-relaxed text-slate-400">{report.reputationMessage}</p></div>
        <div className="space-y-2"><h3 className="text-sm font-semibold text-slate-300">Kaitan kelompok APT</h3>
          <p className={`text-lg font-bold ${actors.length ? "text-amber-200" : "text-slate-100"}`}>{actors.length ? actors.map(a => a.actorName).join(" · ") : "Belum ada kecocokan"}</p>
          <p className="text-sm leading-relaxed text-slate-400">{direct.length ? "Kecocokan historis pada APT Mapping — perlu verifikasi." : actors.length ? "Hanya hubungan tidak langsung. Periksa setiap mata rantai bukti." : "Tidak ada kecocokan pada sumber yang diperiksa. Ini bukan jaminan aman."}</p>
        </div>
      </div>
    </div>

    {report.analysis ? <StagedHuntPanel analysis={report.analysis}/> : null}

    <div className={panel}><h3 className="text-lg font-bold text-white">Bukti pencocokan APT</h3>
      {report.aptMatches.length ? <div className="mt-4 space-y-4">{report.aptMatches.map((match, index) => <article key={`${match.actorId}-${index}`} className="border-t border-slate-700 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold text-amber-200">{match.actorName}</h4>
          <span className="text-xs text-sky-300">{relationLabels[match.relation]} · {match.matchType === "url_scheme_unknown" ? "URL tanpa skema" : "Indikator sama persis"}</span></div>
        <p className="mt-2 break-all font-mono-data text-sm text-slate-100">{safeIndicatorLabel(match.indicator)}</p>
        <p className="mt-2 text-xs text-slate-400">{stamp(match.observedAt)} · sumber hubungan: {match.sourceId}</p>
        <details className="mt-3 text-sm text-slate-300"><summary className="min-h-11 cursor-pointer py-2">Lihat asal bukti ({match.origins.length})</summary>
          <ul className="mt-2 space-y-2">{match.origins.map(o => <li key={`${o.sheet}-${o.cell}`} className="break-words text-xs leading-relaxed">
            {report.dataset.name} · sheet {o.sheet} · {o.cell}<br/>Label sumber: {o.actorLabel}</li>)}</ul></details>
        {match.relation !== "direct" ? <p className="text-xs leading-relaxed text-amber-200">Kaitan historis melalui indikator turunan; tidak menetapkan bahwa target atau IP bersama dikendalikan kelompok ini.</p> : null}
      </article>)}</div> : <p className="mt-3 text-sm text-slate-400">Tidak ditemukan hubungan langsung atau tidak langsung dengan indikator pada workbook.</p>}
    </div>

    <div className={panel}><h3 className="text-lg font-bold text-white">Cakupan sumber</h3>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">{report.sourceStatus.map(source => <div key={source.id} className="min-w-0 border-t border-slate-800 pt-3">
        <div className="flex flex-wrap justify-between gap-2 text-sm"><strong className="text-slate-100">{source.name}</strong>
          <span className={["error", "limited", "unconfigured"].includes(source.state) ? "text-amber-200" : "text-sky-300"}>{stateLabels[source.state]}</span></div>
        <p className="mt-2 text-xs leading-relaxed text-slate-400">{source.message}</p>
        <p className="mt-1 text-xs text-slate-500">{source.cached ? `Cache · diambil ${stamp(source.fetchedAt ?? null)}` : `Diperiksa ${stamp(source.checkedAt)}`}</p>
      </div>)}</div>
    </div>

    {report.evidence.length ? <div className={panel}><h3 className="text-lg font-bold text-white">Pengamatan sumber</h3>
      <div className="mt-4 space-y-4">{report.evidence.map((item, i) => <article key={`${item.id}-${i}`} className="border-t border-slate-800 pt-3 text-sm">
        <p className="font-semibold text-sky-300">{item.sourceId} · {item.relation}</p>
        <p className="mt-2 break-all font-mono-data text-slate-200">{safeIndicatorLabel(item.indicator)}</p>
        <p className="mt-2 text-slate-300">{item.summary}</p>
        <p className="mt-2 text-xs text-slate-400">Observasi: {stamp(item.observedAt)} · Diambil: {stamp(item.fetchedAt)}</p>
        {item.referenceUrl ? <a href={item.referenceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-sky-300 underline">Buka catatan sumber ↗</a> : null}
      </article>)}</div></div> : null}

    {actors.length ? <div className={panel}><h3 className="text-lg font-bold text-white">Konteks kelompok</h3>
      {actors.map(actor => <article key={actor.actorId} className="mt-4 border-t border-slate-800 pt-4">
        <h4 className="font-semibold text-slate-100">{actor.actorName}</h4><p className="mt-2 text-sm leading-relaxed text-slate-400">{actor.context.description}</p>
        <div className="mt-2 flex flex-wrap gap-x-5">{actor.context.references.map(ref => <a key={ref.url} href={ref.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-sm text-sky-300 underline">{ref.title} ↗</a>)}</div>
        {actor.context.techniques.length ? <><p className="text-xs leading-relaxed text-amber-200">Konteks ATT&amp;CK kelompok, bukan TTP yang teramati pada pencarian ini. {actor.context.attackGroupId} · versi sumber {actor.context.attackModified} · snapshot {actor.context.attackSnapshot}</p>
          <div className="mt-2 flex flex-wrap gap-x-5">{actor.context.techniques.map(t => <a key={t.id} href={t.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-xs text-sky-300 underline">{t.id} {t.name}</a>)}</div></>
          : <p className="text-xs text-slate-400">Relasi teknik ATT&amp;CK untuk kelompok ini belum dikurasi; tidak diturunkan dari alias workbook.</p>}
      </article>)}
    </div> : null}

    <div className={panel}><details><summary className="min-h-11 cursor-pointer py-2 font-semibold text-slate-200">Basis data dan keterbatasan</summary>
      <p className="mt-2 text-xs leading-relaxed text-slate-400">{report.dataset.name} · {report.dataset.acceptedRows} baris diterima · {report.dataset.uniquePairs} pasangan unik · {report.dataset.quarantinedRows} baris dikarantina. Impor {stamp(report.dataset.importedAt)}</p>
      <p className="mt-2 break-all font-mono-data text-xs text-slate-500">SHA-256: {report.dataset.version}</p>
      <ul className="mt-3 list-disc space-y-2 pl-5 text-xs leading-relaxed text-amber-200">{report.limitations.map(note => <li key={note}>{note}</li>)}</ul></details>
      <label className="mt-3 flex min-h-11 items-center gap-3 text-sm text-slate-200"><input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} className="accent-teal-400"/>Saya telah meninjau bukti untuk laporan ekspor ini</label>
      <label className="mt-2 block text-sm text-slate-300">Catatan analis (hanya disertakan pada ekspor)<textarea value={note} maxLength={2000} onChange={e => setNote(e.target.value)} rows={3} className="mt-2 w-full rounded-lg border border-slate-700 bg-[#060b16] p-3 text-white"/></label>
    </div>
  </section>;
}
