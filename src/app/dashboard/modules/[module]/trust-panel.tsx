"use client";

import React from "react";
import type { IdentityReport } from "@/features/identity-osint/types";
import { hasBotRiskEvidence } from "@/features/identity-osint/trust-score";
import type { RiskIndex, RiskLevel, TrustAssessment, TrustVerdict } from "@/features/identity-osint/trust-score";

const verdictTone: Record<TrustVerdict, { text: string; border: string }> = {
  valid: { text: "text-teal-300", border: "border-teal-400/40 bg-teal-400/5" },
  needs_review: { text: "text-amber-300", border: "border-amber-400/40 bg-amber-400/5" },
  scam_indication: { text: "text-red-300", border: "border-red-400/50 bg-red-400/5" },
  bot_indication: { text: "text-violet-300", border: "border-violet-400/40 bg-violet-400/5" },
  insufficient_data: { text: "text-slate-300", border: "border-slate-700 bg-[#0b1220]" },
};

const levelTone: Record<RiskLevel, { glyph: string; text: string; bar: string }> = {
  rendah: { glyph: "✓", text: "text-teal-300", bar: "bg-teal-400" }, sedang: { glyph: "!", text: "text-amber-300", bar: "bg-amber-400" }, tinggi: { glyph: "✕", text: "text-red-300", bar: "bg-red-400" },
};

/** One 0–100 risk index with its thresholds (30 medium, 60 high) and the signals behind it. */
function RiskCard({ title, risk, assessed = true }: { title: string; risk: RiskIndex; assessed?: boolean }) {
  if (!assessed) return <div><b>{title}</b><p className="mt-2 text-xs text-slate-400">Belum dapat dinilai — tidak ada metrik aktivitas atau hasil detektor bot yang memadai.</p></div>;
  const tone = levelTone[risk.level];
  return <div className="rounded-xl border border-slate-800 bg-[#060b16] p-3">
    <div className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="text-sm font-semibold text-white">{title}</h3>
      <p className={`font-mono-data text-sm font-bold ${tone.text}`}><span aria-hidden="true">{tone.glyph} </span>{risk.score}/100 · {risk.level}</p></div>
    <div className="relative mt-2 h-2 rounded-full bg-slate-800" role="img" aria-label={`${title} ${risk.score} dari 100, tingkat ${risk.level}`}>
      <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${risk.score}%` }} />
      <span className="absolute -top-1 -bottom-1 w-px bg-slate-500" style={{ left: "30%" }} /><span className="absolute -top-1 -bottom-1 w-px bg-slate-500" style={{ left: "60%" }} />
    </div>
    {risk.signals.length ? <ul className="mt-2 space-y-1 text-xs text-slate-400">{risk.signals.map(s => <li key={s.label}><span className="font-semibold text-slate-200">{s.label}</span> <span className="font-mono-data text-slate-300">{s.points > 0 ? "+" : ""}{s.points}</span> — {s.detail}</li>)}</ul>
      : <p className="mt-2 text-xs text-slate-500">Tidak ada sinyal pada sumber yang diperiksa.</p>}
  </div>;
}

export function TrustPanel({ trust, report }: { trust: TrustAssessment; report: IdentityReport }) {
  const showRiskIndices = report.kind !== "username";
  const tone = verdictTone[trust.verdict];
  const hits = report.abuse?.hits ?? [];
  const counts: [string, number][] = [
    ["Akun valid", trust.counts.validAccounts], ["Dikuatkan sumber", trust.counts.corroboratedAccounts ?? 0], ["Belum terkonfirmasi", trust.counts.unverifiedAccounts], ["Terhubung email/nomor", trust.counts.linkedAccounts],
    ["Laporan kuat", trust.counts.strongReports], ["Kecocokan lemah", trust.counts.weakReports], ["Akun mirip bot", trust.counts.botLikeAccounts], ["Bot Instagram", trust.counts.instagramLikelyBots ?? 0],
  ];
  return <section className={`rounded-2xl border p-4 sm:p-5 ${tone.border}`} aria-label="Verifikasi akun: aman, scam, atau bot">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <p className="font-mono-data text-xs tracking-widest text-teal-300 uppercase">Verifikasi akun // {trust.version}</p>
        <h2 className={`mt-1 text-xl font-bold ${tone.text}`}>{trust.label}</h2>
        <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-400">{showRiskIndices ? <>Skor 0–100: makin tinggi makin konsisten sebagai akun valid. Klasifikasi ditentukan dua indeks risiko: risiko scam ≥ 60 → scam, risiko bot ≥ 60 → bot, dan aman hanya bila skor ≥ 70 dengan kedua risiko di bawah 30; selain itu perlu tinjauan analis. Username dinilai terutama dari akunnya, email/nomor dari jejak registrasinya. Heuristik transparan, bukan probabilitas terkalibrasi atau verifikasi identitas.</> : "Skor 0-100 merangkum bukti publik yang mendukung validitas akun. Kecocokan username tidak memverifikasi identitas."}</p>
      </div>
      <p className={`font-mono-data text-4xl font-bold ${tone.text}`} aria-label={trust.score === null ? "Skor belum dihitung" : `Skor ${trust.score} dari 100`}>{trust.score === null ? "—" : trust.score}<span className="text-base text-slate-500">/100</span></p>
    </div>
    {showRiskIndices && trust.risks ? <div className="mt-4 grid gap-3 md:grid-cols-2"><RiskCard title="Risiko scam" risk={trust.risks.scam} /><RiskCard title="Risiko bot" risk={trust.risks.bot} assessed={hasBotRiskEvidence(trust)} /></div> : null}
    <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">{counts.map(([label, value]) => <div key={label} className="rounded-lg border border-slate-800 bg-[#060b16] p-3"><dt className="text-xs text-slate-400">{label}</dt><dd className="font-mono-data text-lg font-bold text-white">{value}</dd></div>)}</dl>
    <div className="mt-4 space-y-3">{trust.factors.map(f => <div key={f.key}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm"><span className="font-semibold text-white">{f.label} <span className="text-xs font-normal text-slate-500">· bobot {f.weight}%</span></span><span className="font-mono-data text-slate-200">{f.score === null ? "tidak tersedia" : `${f.score}/100`}</span></div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-800" role="presentation"><div className="h-full rounded-full bg-teal-400" style={{ width: `${f.score ?? 0}%` }} /></div>
      <p className="mt-1 text-xs text-slate-400">{f.detail} <span className="text-slate-500">Aturan: {f.rule}.</span></p>
    </div>)}</div>
    {trust.adjustments?.length ? <div className="mt-4 space-y-2 border-t border-slate-700 pt-3"><h3 className="text-sm font-semibold text-white">Pengurangan skor</h3>{trust.adjustments.map(a => <div key={a.key} className="text-xs"><p className="flex flex-wrap justify-between gap-2"><span className="font-semibold text-rose-200">{a.label}</span><span className="font-mono-data text-rose-300">{a.points}</span></p><p className="text-slate-400">{a.detail}</p></div>)}<p className="text-xs text-slate-500">Skor akhir = rata-rata berbobot faktor tersedia + total pengurangan ({trust.adjustments.reduce((s, a) => s + a.points, 0)}).</p></div> : null}
    {trust.reasons.length ? <ul className="mt-4 list-inside list-disc text-xs text-amber-200">{trust.reasons.map(r => <li key={r}>{r}</li>)}</ul> : null}
    {hits.length ? <div className="mt-4 space-y-2 border-t border-slate-700 pt-3"><h3 className="text-sm font-semibold text-white">Laporan ditemukan</h3>{hits.map((h, i) => <div key={i} className="text-xs"><p className={h.strength === "strong" ? "text-red-300" : "text-amber-200"}>{h.source} · {h.strength === "strong" ? "kuat" : "lemah"}{h.lastSeen ? ` · terakhir ${new Date(h.lastSeen).toLocaleDateString("id-ID")}` : ""}</p><p className="text-slate-400">{h.detail}</p>{h.url ? <a href={h.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center text-sky-300 underline">Lihat sumber ↗</a> : null}</div>)}</div> : null}
    <p className="mt-4 text-xs text-slate-500">Tidak ada laporan berarti tidak ditemukan di StopForumSpam/URLhaus/ThreatFox, bukan bebas catatan kriminal. Keputusan akhir tetap pada analis.</p>
  </section>;
}
