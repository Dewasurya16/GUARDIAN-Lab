import type { AccountAiAnalysis, AccountActivity, InstagramBotDetection } from "@/features/identity-osint/types";
import { REASON_LABELS } from "@/features/identity-osint/instagram-bot-labels";

export const accountVerdicts = {bot:"Bot (indikasi otomatisasi)",real:"Real (indikasi aktivitas manusia)",insufficient_data:"Belum cukup bukti"};
const factorLabels={posting_count:"Jumlah posting / aktivitas",account_age:"Umur akun",frequency:"Frekuensi posting",regularity:"Keteraturan waktu posting"};
const number=(value:number|null,suffix="")=>value===null?"Tidak tersedia":`${value.toLocaleString("id-ID",{maximumFractionDigits:2})}${suffix}`;

export function AccountScore({ analysis }: { analysis?: AccountAiAnalysis }) {
  if(!analysis) return <p className="mt-3 text-xs text-slate-400">Skor bot/real belum tersedia; aktifkan analisis AI atau periksa status layanan AI.</p>;
  return <div className="mt-3 space-y-2 rounded-lg border border-violet-400/30 bg-violet-400/5 p-3 text-xs">
    <p className="font-semibold text-violet-200">AI: {accountVerdicts[analysis.verdict]}</p>
    {analysis.botScore===null?<p className="text-slate-400">Skor tidak dihitung karena data atau analisis belum mencukupi.</p>:<>
      <p className="text-slate-200">Bot {analysis.botScore}/100 · Real {100-analysis.botScore}/100</p>
      <meter aria-label="Skor indikasi bot" min={0} max={100} value={analysis.botScore} className="block h-3 w-full accent-violet-400"/>
    </>}
    <p className="text-slate-400">Keyakinan {analysis.confidence==="medium"?"sedang":"rendah"}. Skor bukan probabilitas terkalibrasi atau verifikasi pemilik akun.</p>
  </div>;
}

export function AccountActivityDetails({ activity }: { activity?: AccountActivity }) {
  if(!activity) return <p className="mt-3 text-xs text-slate-400">Jumlah posting, tanggal pembuatan, dan riwayat waktu belum tersedia dari sumber publik ini. Data yang tidak tersedia tidak ditebak.</p>;
  return <div className="mt-3 space-y-3 text-xs text-slate-400">
    <dl className="grid grid-cols-2 gap-3">
      <div><dt>Akun dibuat</dt><dd className="mt-1 text-slate-200">{activity.createdAt?activity.createdAtPrecision==="month"?`${new Date(activity.createdAt).toLocaleDateString("id-ID",{month:"long",year:"numeric",timeZone:"UTC"})} (presisi bulan)`:new Date(activity.createdAt).toLocaleDateString("id-ID"):"Tidak tersedia"}</dd></div>
      <div><dt>Umur akun</dt><dd className="mt-1 text-slate-200">{activity.accountAgeDays!==null&&activity.createdAtPrecision==="month"?"Sekitar ":""}{number(activity.accountAgeDays," hari")}</dd></div>
      <div><dt>Total posting/status</dt><dd className="mt-1 text-slate-200">{number(activity.totalPosts)}</dd></div>
      <div><dt>Sampel {activity.sampleKind==="posts"?"posting":"event publik"}</dt><dd className="mt-1 text-slate-200">{activity.sampleSize}</dd></div>
      <div><dt>Rentang sampel</dt><dd className="mt-1 text-slate-200">{number(activity.windowHours," jam")}</dd></div>
      <div><dt>Frekuensi sampel</dt><dd className="mt-1 text-slate-200">{number(activity.postsPerDay," / hari")}</dd></div>
      <div><dt>Median interval</dt><dd className="mt-1 text-slate-200">{number(activity.medianIntervalMinutes," menit")}</dd></div>
      <div><dt>Variasi interval (CV)</dt><dd className="mt-1 text-slate-200">{number(activity.intervalVariation)}</dd></div>
    </dl>
    <a href={activity.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center text-sky-300 underline">Sumber metrik: {activity.source}</a>
    <details><summary className="cursor-pointer">Keterbatasan data aktivitas</summary><div className="mt-2 space-y-2">{activity.limitations.map(item=><p key={item}>{item}</p>)}</div></details>
  </div>;
}

export function AccountFactorScores({ analysis }: { analysis: AccountAiAnalysis }) {
  return <div className="mt-3 space-y-3">{analysis.factors.map(item=><div key={item.factor} className="rounded-lg border border-slate-700 p-3 text-xs text-slate-300">
    <p className="font-semibold text-white">{factorLabels[item.factor]} · {item.score===null?"Skor tidak tersedia":`${item.score}/100 indikasi otomatisasi`}</p><p className="mt-1">{item.explanation}</p>
  </div>)}</div>;
}

const riskText={low:"Risiko rendah",medium:"Risiko sedang",high:"Risiko tinggi"} as const;
const riskClass={low:"text-teal-200",medium:"text-amber-200",high:"text-rose-200"} as const;

/** Result of the Apify actor automation-lab/instagram-bot-detector for one Instagram account. */
export function InstagramBotDetails({ detection }: { detection?: InstagramBotDetection }) {
  if(!detection) return null;
  if(detection.status!=="ok"||detection.botScore===null) return <p className="mt-3 text-xs text-slate-400">Deteksi bot Instagram: {detection.status==="not_found"?"profil tidak ditemukan oleh Actor.":detection.status==="private"?"profil privat; sinyal terbatas.":"Actor tidak memberi skor untuk akun ini."}</p>;
  const m=detection.metrics;
  return <div className="mt-3 space-y-2 rounded-lg border border-pink-400/30 bg-pink-400/5 p-3 text-xs">
    <p className="font-semibold text-pink-200">Deteksi bot Instagram (Apify) · <span className={detection.riskLevel?riskClass[detection.riskLevel]:"text-slate-300"}>{detection.riskLevel?riskText[detection.riskLevel]:"Risiko tidak diketahui"}</span>{detection.isLikelyBot?<span className="text-rose-200"> · kemungkinan bot/akun palsu</span>:null}</p>
    {detection.displayName?<p className="text-slate-300">Nama tampilan: {detection.displayName}</p>:null}
    <p className="text-slate-200">Skor bot {detection.botScore}/100{detection.confidence!==null?` · keyakinan bukti ${Math.round(detection.confidence*100)}%`:""}</p>
    <meter aria-label="Skor bot Instagram" min={0} max={100} low={40} high={70} optimum={0} value={detection.botScore} className="block h-3 w-full"/>
    {detection.reasonTags.length?<ul className="flex flex-wrap gap-1">{detection.reasonTags.map(tag=><li key={tag} className="rounded-full border border-slate-600 px-2 py-0.5 text-slate-300">{REASON_LABELS[tag]??tag.replace(/_/g," ")}</li>)}</ul>:null}
    <dl className="grid grid-cols-2 gap-2 text-slate-400">
      <div><dt>Pengikut / mengikuti</dt><dd className="text-slate-200">{number(m.followers)} / {number(m.following)}</dd></div>
      <div><dt>Total posting</dt><dd className="text-slate-200">{number(m.postsCount)}</dd></div>
      <div><dt>Rata-rata like / komentar</dt><dd className="text-slate-200">{m.avgLikes===null&&m.avgComments===null?"Tidak tersedia":`${m.avgLikes===null?"–":Math.round(m.avgLikes).toLocaleString("id-ID")} / ${m.avgComments===null?"–":Math.round(m.avgComments).toLocaleString("id-ID")} (${m.recentPostsSampled??0} posting)`}</dd></div>
      <div><dt>Engagement rate</dt><dd className="text-slate-200">{m.engagementRate===null?"Tidak tersedia":`${(m.engagementRate*100).toLocaleString("id-ID",{maximumFractionDigits:3})}%`}</dd></div>
      <div><dt>Sampel posting</dt><dd className="text-slate-200">{number(m.recentPostsSampled)}</dd></div>
    </dl>
    <p className="text-slate-500">Model berbasis aturan dari metadata publik dan ≤6 posting terbaru ({new Date(detection.sampledAt).toLocaleString("id-ID")}). Indikasi, bukan bukti; dipakai sebagai faktor &quot;Deteksi bot Instagram&quot; pada skor verifikasi.</p>
  </div>;
}
