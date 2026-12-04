"use client";

import { useState } from "react";
import { assessAccountActivity, type BotAssessment } from "@/features/identity-osint/bot-score";
import type { IdentityNode, IdentityReport } from "@/features/identity-osint/types";

const format = (n: number | null | undefined, suffix = "") => n == null ? "Belum tersedia" : `${n.toLocaleString("id-ID", { maximumFractionDigits: 2 })}${suffix}`;
const tone = (score: number | null) => score === null ? "text-slate-400" : score >= 70 ? "text-rose-300" : score >= 31 ? "text-amber-300" : "text-teal-300";
const accent = (score: number | null) => score === null ? "#64748b" : score >= 70 ? "#fb7185" : score >= 31 ? "#fbbf24" : "#2dd4bf";

export function BotAssessmentResult({ result }: { result: BotAssessment }) {
  return <div className="space-y-5">
    <div className="flex flex-col items-center gap-5 rounded-2xl bg-[#060b16] p-5 sm:flex-row">
      <div role="img" aria-label={result.score === null ? "Skor belum tersedia" : `Skor indikasi otomatisasi ${result.score} dari 100`} className="flex h-36 w-36 shrink-0 items-center justify-center rounded-full p-2" style={{ background: `conic-gradient(${accent(result.score)} ${(result.score ?? 0) * 3.6}deg, #1e293b 0deg)` }}>
        <div className="flex h-full w-full flex-col items-center justify-center rounded-full bg-[#060b16]"><span className={`font-mono-data text-4xl font-bold ${tone(result.score)}`}>{result.score ?? "—"}</span><span className="mt-1 text-xs text-slate-400">dari 100</span></div>
      </div>
      <div><p className="text-xs tracking-widest text-slate-400 uppercase">Indikasi otomatisasi</p><h3 className={`mt-2 text-lg font-semibold ${tone(result.score)}`}>{result.label}</h3><p className="mt-2 text-xs leading-relaxed text-slate-400">0–30 rendah · 31–69 perlu ditinjau · 70–100 tinggi</p><p className="mt-3 text-sm text-slate-300">Cakupan parameter <strong>{result.coverage}%</strong></p></div>
    </div>
    {result.reasons.length ? <div className="rounded-xl border border-amber-400/20 bg-amber-400/5 p-4"><p className="text-sm font-semibold text-amber-200">Lengkapi bukti sebelum menyimpulkan</p><ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-relaxed text-amber-100">{result.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul></div> : null}
    <div className="space-y-4"><h4 className="text-sm font-semibold text-white">Kontribusi parameter</h4>{result.factors.map(factor => <div key={factor.label}>
      <div className="flex justify-between gap-3 text-xs"><span className="text-slate-300">{factor.label} <span className="text-slate-500">/ bobot {factor.weight}%</span></span><span className="font-mono-data text-slate-200">{factor.score === null ? "Tidak tersedia" : `${factor.score.toFixed(1)}/100`}</span></div>
      <div className="mt-2 h-1.5 rounded-full bg-slate-800"><div className="h-full rounded-full bg-teal-400" style={{ width: `${factor.score ?? 0}%` }}/></div>
      <p className="mt-1 text-xs text-slate-400">{factor.score === null ? "Dikecualikan; data kosong tidak dianggap nol." : result.score === null ? "Kontribusi akhir menunggu syarat kecukupan data." : `${(factor.score * factor.weight / result.coverage).toFixed(2)} poin terhadap skor akhir`}</p>
    </div>)}</div>
    <details className="rounded-xl border border-slate-700 p-3 text-xs leading-relaxed text-slate-400"><summary className="cursor-pointer text-slate-200">Rumus dan ambang penilaian</summary><p className="mt-3">Skor = pembulatan Σ(skor parameter × bobot) ÷ Σ(bobot tersedia). Minimal 20 posting, rentang 24 jam, cakupan bobot 80%, frekuensi dan CV interval wajib tersedia.</p><ul className="mt-3 space-y-2">{result.factors.map(f => <li key={f.label}>{f.label} ({f.weight}%): {f.rule}.</li>)}</ul><p className="mt-3">{result.version}: bobot dan ambang merupakan rancangan heuristik; belum dikalibrasi per platform atau dataset berlabel. Usia akun hanya sinyal pendukung, bukan bukti bot.</p></details>
    <p className="text-xs leading-relaxed text-slate-400">Skor bukan probabilitas atau verifikasi manusia. Akun milik manusia yang memakai penjadwalan dapat mendapat skor tinggi. Tinjau konten, konteks, serta pola percakapan sebelum menyimpulkan.</p>
  </div>;
}

function AssessmentDetail({ node, target, checkedAt }: { node: IdentityNode; target: string; checkedAt: string }) {
  const assessment = node.botAssessment ?? assessAccountActivity(node.activity);
  const activity = node.activity;
  function download() {
    const blob = new Blob([JSON.stringify({ target, account: node.label, profileUrl: node.url, checkedAt, assessment, activity, sourceStatus: node.activityStatus, notice: "Skor heuristik, bukan probabilitas bot atau verifikasi identitas." }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a"); link.href = url; link.download = "guardian-osint-account.json"; document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <article className="min-w-0 space-y-5 rounded-2xl border border-slate-700 bg-[#0b1220] p-5 sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs tracking-widest text-teal-300 uppercase">Penilaian per akun</p><h3 className="mt-1 break-words text-xl font-bold text-white">{node.label}</h3><p className="mt-1 text-xs text-slate-400">Target @{target} · {new Date(checkedAt).toLocaleString("id-ID")}</p></div><button type="button" onClick={download} className="min-h-11 rounded-xl border border-slate-700 px-4 text-xs font-semibold text-slate-200 hover:border-teal-400">Unduh laporan JSON</button></div>
    <BotAssessmentResult result={assessment}/>
    <div className="grid grid-cols-2 gap-3">{[
      ["Usia akun", format(activity?.accountAgeDays, activity?.createdAtPrecision === "month" ? " hari (perkiraan)" : " hari")],
      ["Total posting akun", format(activity?.totalPosts)],
      ["Sampel dianalisis", activity ? `${activity.sampleSize} ${activity.sampleKind === "posts" ? "posting" : "event"}` : "Belum tersedia"],
      ["Rentang sampel", format(activity?.windowHours, " jam")],
      ["Frekuensi", format(activity?.postsPerDay, " / hari")],
      ["Variasi interval (CV)", format(activity?.intervalVariation)],
      ["Konten berulang", format(activity?.duplicatePercent, "%")],
      ["Teks dalam sampel duplikat", format(activity?.duplicateSampleSize)],
    ].map(([label, value]) => <div key={label} className="min-w-0 rounded-xl border border-slate-800 p-3"><p className="text-xs text-slate-400">{label}</p><p className="mt-1 break-words text-sm font-semibold text-slate-100">{value}</p></div>)}</div>
    <div className="space-y-2 border-t border-slate-800 pt-4 text-xs leading-relaxed text-slate-400"><p>Sumber metrik: {activity?.source ?? "Belum tersedia"}</p>{activity ? <p>Diambil {new Date(activity.checkedAt).toLocaleString("id-ID")}</p> : null}{node.activityStatus ? <p className="text-amber-200">{node.activityStatus.message}</p> : null}{node.url ? <a className="inline-flex min-h-11 items-center break-all text-sky-300 underline" href={node.url} target="_blank" rel="noopener noreferrer">Buka profil sumber ↗</a> : null}{activity ? <a className="ml-4 inline-flex min-h-11 items-center text-sky-300 underline" href={activity.sourceUrl} target="_blank" rel="noopener noreferrer">Sumber metrik ↗</a> : null}
      <details><summary className="cursor-pointer text-slate-300">Batasan pengamatan</summary><ul className="mt-2 list-disc space-y-2 pl-4">{(activity?.limitations ?? ["Platform ini belum menyediakan metrik posting publik yang dapat dinilai."]).map(l => <li key={l}>{l}</li>)}<li>Konten berulang hanya dihitung jika teks seluruh posting dalam sampel tersedia; pencocokan teks persis setelah normalisasi huruf dan spasi. Gambar dan kemiripan makna belum dibandingkan.</li><li>Skor berlaku untuk sampel akun ini. Kesamaan username tidak membuktikan pemilik yang sama.</li></ul></details>
    </div>
  </article>;
}

export function AccountBotDashboard({ report }: { report: IdentityReport }) {
  const nodes = report.nodes.filter(n => n.kind === "profile");
  const [selected, setSelected] = useState(() => nodes.find(n => (n.botAssessment ?? assessAccountActivity(n.activity)).score !== null)?.id ?? nodes[0]?.id);
  const [filter, setFilter] = useState("all");
  const scored = nodes.filter(n => (n.botAssessment ?? assessAccountActivity(n.activity)).score !== null);
  const visible = nodes.filter(n => { const score = (n.botAssessment ?? assessAccountActivity(n.activity)).score; return filter === "all" || (filter === "scored" ? score !== null : score === null); });
  const current = visible.find(n => n.id === selected) ?? visible[0];
  return <section aria-label="Hasil skor akun sosial" className="space-y-5">
    <div><p className="text-xs tracking-widest text-teal-300 uppercase">Account intelligence</p><h2 className="mt-2 text-2xl font-bold text-white">Bukti menjadi dasar penilaian.</h2><p className="mt-2 text-sm text-slate-400">Pilih akun untuk melihat skor, parameter, dan sumbernya. Skor dihitung dari metrik publik, terpisah dari penjelasan AI.</p></div>
    <div className="grid grid-cols-3 gap-3">{[["Akun ditemukan", nodes.length], ["Dapat diberi skor", scored.length], ["Data belum cukup", nodes.length - scored.length]].map(([label, count]) => <div key={label} className="rounded-xl border border-slate-800 bg-[#0b1220] p-4"><p className="font-mono-data text-2xl font-bold text-white">{count}</p><p className="mt-1 text-xs text-slate-400">{label}</p></div>)}</div>
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(220px,0.75fr)_minmax(0,1.5fr)]"><div className="space-y-3"><label className="block text-xs text-slate-400">Tampilkan akun<select value={filter} onChange={e => setFilter(e.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-slate-700 bg-[#0b1220] px-3 text-sm text-white"><option value="all">Semua akun ({nodes.length})</option><option value="scored">Memiliki skor ({scored.length})</option><option value="missing">Data belum cukup ({nodes.length - scored.length})</option></select></label><div className="max-h-[650px] space-y-2 overflow-y-auto">{visible.map(node => { const a = node.botAssessment ?? assessAccountActivity(node.activity); return <button type="button" key={node.id} aria-pressed={current?.id === node.id} onClick={() => setSelected(node.id)} className={`w-full rounded-xl border p-4 text-left transition focus-visible:outline-2 focus-visible:outline-teal-400 ${current?.id === node.id ? "border-teal-400 bg-teal-400/10" : "border-slate-800 bg-[#0b1220] hover:border-slate-500"}`}><span className="flex items-center justify-between gap-3"><span className="break-words text-sm font-semibold text-white">{node.label}</span><span className={`shrink-0 font-mono-data text-lg font-bold ${tone(a.score)}`}>{a.score === null ? "—" : `${a.score}/100`}</span></span><span className={`mt-2 block text-xs ${tone(a.score)}`}>{a.label}</span><span className="mt-2 block text-xs text-slate-400">{node.activity ? `${node.activity.sampleSize} ${node.activity.sampleKind === "posts" ? "posting" : "event"} · cakupan ${a.coverage}%` : "Metrik belum tersedia"}</span></button>; })}</div></div>
      {current ? <AssessmentDetail key={current.id} node={current} target={report.target} checkedAt={report.checkedAt}/> : <div className="rounded-2xl border border-dashed border-slate-700 p-8 text-center text-sm text-slate-400">{nodes.length ? "Tidak ada akun yang cocok dengan filter ini. Pilih filter lainnya." : "Belum ada profil yang ditemukan. Periksa username atau ketersediaan sumber, lalu coba kembali."}</div>}
    </div>
  </section>;
}
