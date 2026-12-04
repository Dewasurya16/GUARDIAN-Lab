"use client";
import type { IdentityAiReport, IdentityNode } from "@/features/identity-osint/types";

export const reviewLabels = {
  profile_supported: "Profil publik didukung bukti", needs_review: "Perlu ditinjau", insufficient_evidence: "Belum cukup bukti",
};

export function IdentityAiPanel({ ai, nodes }: { ai: IdentityAiReport; nodes: IdentityNode[] }) {
  const cite = (ids: string[]) => <span className="ml-1 inline-flex flex-wrap gap-2 text-xs text-sky-300">{ids.map(id=><a key={id} href={ai.evidence.find(e=>e.id===id)?.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline">[{id}]</a>)}</span>;
  return <section aria-label="Verifikasi bukti dan profil AI" className="space-y-4 rounded-2xl border border-violet-400/30 bg-violet-400/5 p-5">
    <div><h2 className="text-lg font-bold text-white">Penjelasan bukti / AI Assistant</h2><p className="mt-1 text-sm text-slate-300">{ai.message}</p><p className="mt-2 text-xs text-slate-400">Penjelasan AI melengkapi tinjauan bukti. Skor pada panel akun dihitung dengan rumus berbobot dari metrik publik.</p></div>
    {ai.profile ? <>
      <p className="text-xs text-violet-300">Keyakinan {ai.profile.confidence==="low"?"rendah":"sedang"} terhadap ringkasan bukti</p>
      <p className="text-sm leading-relaxed text-white">{ai.profile.summary}{cite(ai.profile.evidenceIds)}</p>
      {ai.profile.consolidations?.length ? <div className="space-y-2"><h3 className="font-semibold text-slate-200">Analisis penggabungan Maigret + Sherlock</h3>{ai.profile.consolidations.map(c=><article key={c.nodeId} className="rounded-xl border border-teal-400/20 p-3 text-sm text-slate-300"><p className="font-semibold text-teal-200">{nodes.find(n=>n.id===c.nodeId)?.label}: {c.decision==="same_account"?"Duplikat akun yang sama":"Perlu peninjauan"}</p><p className="mt-1">{c.reason}{cite(c.evidenceIds)}</p></article>)}</div> : null}
      {ai.profile.observations.length ? <div className="space-y-2"><h3 className="font-semibold text-slate-200">Profil jejak digital</h3>{ai.profile.observations.map((o,i)=><p key={i} className="text-sm text-slate-300">{o.text}{cite(o.evidenceIds)}</p>)}</div> : null}
      <div className="grid gap-3 md:grid-cols-2">{ai.profile.reviews.map(review=><article key={review.nodeId} className="rounded-xl border border-slate-700 bg-[#0b1220] p-4">
        <p className="font-semibold text-white">{nodes.find(n=>n.id===review.nodeId)?.label}</p>
        <p className="mt-3 text-sm text-slate-300">{reviewLabels[review.verdict]}: {review.reason}{cite(review.evidenceIds)}</p>
      </article>)}</div>
      <div className="space-y-1 text-xs text-amber-200">{ai.profile.limitations.map((l,i)=><p key={i}>{l}</p>)}<p>AI tidak memverifikasi identitas asli atau memastikan semua akun dimiliki orang yang sama.</p></div>
    </> : null}
    {ai.evidence.length ? <details className="rounded-xl border border-slate-700 p-3"><summary className="cursor-pointer text-sm text-slate-200">Bukti yang dinilai AI ({ai.evidence.length})</summary><div className="mt-3 space-y-3">{ai.evidence.map(e=><article id={`ai-evidence-${e.id}`} key={e.id} className="scroll-mt-24 break-words text-xs text-slate-400"><p className="font-semibold text-slate-200">{e.id}</p><p className="mt-1">{e.observation}</p><a href={e.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center text-sky-300 underline">Buka sumber</a></article>)}</div></details> : null}
  </section>;
}
