"use client";

import "./report.css";
import Link from "next/link";
import React, { useEffect, useState } from "react";
import { GuardiansLogoMark } from "@/components/brand/guardians-logo";
import { EmailReportButton, pdfSource } from "@/components/reports/email-report-button";
import { PdfDownloadButton } from "@/components/reports/pdf-download-button";
import { REASON_LABELS } from "@/features/identity-osint/instagram-bot-labels";
import { KIND_LABEL, PROFILE_REPORT_STORAGE_KEY, STRENGTH_LABEL, buildIdentityProfile, type AccountStrength, type ProfileTally } from "@/features/identity-osint/profile";
import { toolSelectionText } from "@/features/identity-osint/tools";
import { isCorroborated, isValidAccount, type TrustAssessment, type TrustVerdict } from "@/features/identity-osint/trust-score";
import type { IdentityAiReport, IdentityNode, IdentityReport, InstagramBotDetection } from "@/features/identity-osint/types";
import { prepareIdentityReportForPrint, publicProfileRegions, trustForPrint } from "@/features/identity-osint/print-data";

type Tone = "good" | "warning" | "serious" | "critical" | "neutral";
/** Status colours never stand alone: every tone ships with a glyph and a text label. */
const TONE_GLYPH: Record<Tone, string> = { good: "✓", warning: "!", serious: "◆", critical: "✕", neutral: "i" };
const VERDICT_TONE: Record<TrustVerdict, Tone> = { valid: "good", needs_review: "warning", bot_indication: "serious", scam_indication: "critical", insufficient_data: "neutral" };
const VERDICT_SHORT: Record<TrustVerdict, string> = { valid: "AMAN", needs_review: "PERLU TINJAUAN", bot_indication: "BOT", scam_indication: "SCAM", insufficient_data: "DATA BELUM CUKUP" };
const STRENGTH_COLOR: Record<AccountStrength, string> = { corroborated: "var(--pr-series-1)", username_only: "var(--pr-series-2)", unverified: "var(--pr-series-3)" };
const SOURCE_STATUS: Record<IdentityReport["sources"][number]["status"], { text: string; tone: Tone }> = {
  ok: { text: "Berhasil", tone: "good" }, empty: { text: "Tidak ada hasil", tone: "neutral" }, limited: { text: "Terbatas", tone: "warning" },
  unavailable: { text: "Tidak tersedia", tone: "warning" }, blocked: { text: "Diblokir", tone: "critical" },
};
const httpUrl = (url?: string | null) => (url && /^https?:\/\//i.test(url) ? url : null);
const dateTime = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("id-ID", { dateStyle: "long", timeStyle: "short" }); };
const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

function Dot({ tone }: { tone: Tone }) {
  return <span className="pr-dot" data-tone={tone} aria-hidden="true">{TONE_GLYPH[tone]}</span>;
}

/** Half-circle gauge for the 0–100 verification score. The number is the headline; the arc is supporting. */
function ScoreGauge({ score, tone }: { score: number | null; tone: Tone }) {
  const r = 70, length = Math.PI * r;
  const filled = score === null ? 0 : (Math.max(0, Math.min(100, score)) / 100) * length;
  return <svg viewBox="0 0 180 112" role="img" aria-label={score === null ? "Skor verifikasi belum dapat dihitung" : `Skor verifikasi ${score} dari 100`}>
    <path d="M 20 96 A 70 70 0 0 1 160 96" fill="none" stroke="#e7e7e7" strokeWidth={14} strokeLinecap="round" />
    {filled > 0 ? <path d="M 20 96 A 70 70 0 0 1 160 96" fill="none" stroke={`var(--pr-${tone})`} strokeWidth={14} strokeLinecap="round" strokeDasharray={`${filled} ${length}`} /> : null}
    <text x={90} y={86} textAnchor="middle" fontSize={40} fontWeight={700} fill="#191919">{score === null ? "—" : score}</text>
    <text x={90} y={106} textAnchor="middle" fontSize={11} fill="#666666">dari 100</text>
    <text x={20} y={111} textAnchor="middle" fontSize={9} fill="#666666">0</text>
    <text x={160} y={111} textAnchor="middle" fontSize={9} fill="#666666">100</text>
  </svg>;
}

function Bars({ rows }: { rows: { key: string; label: string; hint?: string; value: number | null; max: number; display: string }[] }) {
  return <div className="pr-bars">{rows.map(row => <div key={row.key} className="pr-bar">
    <span className="pr-bar-label">{row.label}{row.hint ? <small> · {row.hint}</small> : null}</span>
    {row.value === null ? <div className="pr-track pr-na" /> : <div className="pr-track"><div className="pr-fill" style={{ width: `${row.max ? Math.max(0, Math.min(100, (row.value / row.max) * 100)) : 0}%` }} /></div>}
    <span className={`pr-bar-value pr-num${row.value === null ? " pr-na" : ""}`}>{row.display}</span>
  </div>)}</div>;
}

function TallyLine({ items, empty, max = 4 }: { items: ProfileTally[]; empty: string; max?: number }) {
  if (!items.length) return <dd><span>{empty}</span></dd>;
  return <dd>{items.slice(0, max).map((item, i) => <React.Fragment key={item.value}>{i ? ", " : ""}{item.value}{item.count > 1 ? <span> ({item.count}×)</span> : null}</React.Fragment>)}{items.length > max ? <span> +{items.length - max} lainnya</span> : null}</dd>;
}

function InstagramReportCard({ handle, detection: d }: { handle: string; detection: InstagramBotDetection }) {
  const flagged = d.isLikelyBot === true || d.riskLevel === "high";
  const status = {
    not_found: "Akun tidak ditemukan oleh Apify", private: "Akun privat", error: "Apify gagal menilai akun",
    ok: flagged ? "Terindikasi bot" : d.riskLevel === "medium" ? "Risiko sedang"
      : d.botScore == null ? "Skor belum tersedia" : "Tidak terindikasi bot",
  }[d.status];
  const tone: Tone = d.status !== "ok" ? "neutral" : flagged ? "critical"
    : d.riskLevel === "medium" ? "warning" : d.botScore == null ? "neutral" : "good";
  const m = d.metrics;
  const number = (n?: number | null) => n?.toLocaleString("id-ID", { maximumFractionDigits: 2 }) ?? "—";
  const yesNo = (value?: boolean | null) => value == null ? "—" : value ? "Ya" : "Tidak";
  const metrics = [
    ["Skor bot", d.botScore == null ? "—" : `${d.botScore}/100`],
    ["Keyakinan bukti", d.confidence == null ? "—" : `${Math.round(d.confidence * 100)}%`],
    ["Pengikut", number(m?.followers)], ["Mengikuti", number(m?.following)], ["Total posting", number(m?.postsCount)],
    ["Posting dalam sampel", number(m?.recentPostsSampled)], ["Rata-rata suka", number(m?.avgLikes)],
    ["Rata-rata komentar", number(m?.avgComments)], ["Rasio pengikut / mengikuti", number(m?.followerFollowingRatio)],
    ["Engagement", m?.engagementRate == null ? "—" : `${number(m.engagementRate * 100)}%`],
    ["Terverifikasi", yesNo(m?.isVerified)], ["Privat", yesNo(m?.isPrivate)], ["Foto bawaan", yesNo(m?.hasDefaultProfilePic)],
  ];
  return <article className="pr-card pr-ig-card" data-tone={tone}>
    <div className="pr-risk-head"><h3 className="pr-h3">{handle}</h3><span className="pr-level"><Dot tone={tone} />{status}</span></div>
    {d.displayName ? <p className="pr-note">Nama tampilan: {d.displayName}</p> : null}
    <p className="pr-note">Sumber: {d.source} · Diperiksa {dateTime(d.sampledAt)}</p>
    {d.botScore != null ? <div className="pr-track" role="img" aria-label={`Skor bot ${d.botScore} dari 100`}>
      <div className="pr-fill" style={{ width: `${d.botScore}%` }} /></div> : null}
    <dl className="pr-kv">{metrics.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className="pr-num">{value}</dd></div>)}</dl>
    {d.reasonTags?.length ? <ul className="pr-chips" style={{ marginTop: 8 }}>
      {[...new Set(d.reasonTags)].map(tag => <li key={tag}>{REASON_LABELS[tag] ?? tag.replace(/_/g, " ")}</li>)}</ul> : null}
  </article>;
}

function AiProfileDetails({ ai, nodes }: { ai: IdentityAiReport; nodes: IdentityNode[] }) {
  const labels = new Map(nodes.map(node => [node.id, node.label]));
  const evidence = new Map(ai.evidence.map(item => [item.id, item]));
  const citations = (ids: string[]) => [...new Set(ids)].map(id => {
    const url = httpUrl(evidence.get(id)?.sourceUrl);
    return url ? <React.Fragment key={id}> <a href={url}>[{id}]</a></React.Fragment> : null;
  });
  const profile = ai.profile;
  return <>
    <p className="pr-note">{ai.message}{ai.model ? ` · Model: ${ai.model}` : ""}</p>
    {profile ? <>
      <p className="pr-lead">{profile.summary}{citations(profile.evidenceIds)}</p>
      <p className="pr-note">Keyakinan ringkasan: {profile.confidence === "low" ? "rendah" : "sedang"}. Bukan verifikasi identitas.</p>
      {profile.observations.length ? <ul className="pr-steps">
        {profile.observations.map((item, i) => <li key={i}>{item.text}{citations(item.evidenceIds)}</li>)}
      </ul> : null}
      {profile.reviews.length ? <div className="pr-table-wrap"><table className="pr-table">
        <thead><tr><th>Akun</th><th>Tinjauan AI</th><th>Rincian dan sumber</th></tr></thead>
        <tbody>{profile.reviews.map(review => <tr key={review.nodeId}>
          <td>{labels.get(review.nodeId) ?? review.nodeId}</td>
          <td>{{ profile_supported: "Profil publik didukung bukti", needs_review: "Perlu ditinjau", insufficient_evidence: "Belum cukup bukti" }[review.verdict]}</td>
          <td>{review.reason}{citations(review.evidenceIds)}</td>
        </tr>)}</tbody>
      </table></div> : null}
      {profile.limitations.length ? <ul className="pr-steps">
        {[...new Set(profile.limitations)].map(limit => <li key={limit}>{limit}</li>)}
      </ul> : null}
    </> : null}
    {evidence.size ? <div className="pr-table-wrap"><table className="pr-table">
      <thead><tr><th>Bukti yang dinilai</th><th>Observasi</th></tr></thead>
      <tbody>{[...evidence.values()].map(item => <tr key={item.id}>
        <td>{labels.get(item.nodeId) ?? item.nodeId}{citations([item.id])}</td><td>{item.observation}</td>
      </tr>)}</tbody>
    </table></div> : null}
  </>;
}

/** Radial map: the target in the centre, the most relevant findings around it. Only direct links between shown nodes are drawn. */
const MAP_KINDS = [
  { key: "profile", label: "Akun", color: "#257de0", glyph: "●" }, { key: "email", label: "Email", color: "#f47230", glyph: "@" }, { key: "phone", label: "Nomor", color: "#00b894", glyph: "☎" },
  { key: "platform", label: "Platform terdaftar", color: "#f2a600", glyph: "▣" }, { key: "place", label: "Lokasi bisnis", color: "#ee7fac", glyph: "⌖" }, { key: "report", label: "Laporan", color: "#dc3c3d", glyph: "!" },
  { key: "other", label: "Lainnya", color: "#8a8a8a", glyph: "#" },
] as const;
type MapKind = typeof MAP_KINDS[number]["key"];
const MAP_LIMIT = 28;
function mapKind(node: IdentityNode): MapKind {
  if (node.kind === "profile" || node.kind === "social") return "profile";
  if (node.kind === "email") return "email";
  if (node.kind === "phone_info") return "phone";
  if (node.kind === "platform" || node.kind === "place" || node.kind === "report") return node.kind;
  return "other";
}
function mapRank(node: IdentityNode): number {
  if (node.kind === "report") return 0;
  if (node.kind === "email") return 1;
  if (node.kind === "phone_info") return node.evidence === "metadata" ? 9 : 2;
  if (node.kind === "place") return 3;
  if (node.kind === "profile") return isValidAccount(node) ? (isCorroborated(node) ? 4 : 7) : 9;
  if (node.kind === "platform") return 5;
  if (node.kind === "username") return 6;
  return 9;
}
function RelationMap({ report }: { report: IdentityReport }) {
  const target = report.nodes.find(n => n.kind === "target");
  const candidates = report.nodes.filter(n => n.kind !== "target" && mapRank(n) < 9).sort((a, b) => mapRank(a) - mapRank(b));
  const shown = candidates.slice(0, MAP_LIMIT);
  if (!target || !shown.length) return <p className="pr-note">Belum ada hubungan yang dapat digambarkan.</p>;
  // Two facing arcs (right: reports, contacts, places; left: accounts and platforms) keep every label outside the ring and unstacked.
  const W = 760, cx = W / 2, RX = 190;
  const right = shown.slice(0, Math.ceil(shown.length / 2)), left = shown.slice(right.length);
  const rows = Math.max(right.length, left.length);
  const RY = Math.max(120, Math.min(330, rows * 13)), H = RY * 2 + 70, cy = H / 2;
  const SPREAD = (Math.PI / 180) * 66;
  const pos = new Map<string, { x: number; y: number; side: 1 | -1 }>([[target.id, { x: cx, y: cy, side: 1 }]]);
  const place = (list: IdentityNode[], side: 1 | -1) => list.forEach((node, i) => {
    const t = list.length === 1 ? 0 : -SPREAD + (i / (list.length - 1)) * SPREAD * 2;
    pos.set(node.id, { x: cx + side * Math.cos(t) * RX, y: cy + Math.sin(t) * RY, side });
  });
  place(right, 1); place(left, -1);
  const edges = report.edges.filter(e => pos.has(e.from) && pos.has(e.to) && e.from !== e.to);
  const used = new Set(shown.map(mapKind));
  return <>
    <div className="pr-map"><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Peta hubungan: ${target.label} dan ${shown.length} temuan terkait`}>
      {edges.map((e, i) => { const a = pos.get(e.from)!, b = pos.get(e.to)!; return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#c2c2c2" strokeWidth={1.2} strokeDasharray={e.evidence === "candidate" ? "4 4" : undefined} />; })}
      {shown.map(node => {
        const p = pos.get(node.id)!; const kind = MAP_KINDS.find(k => k.key === mapKind(node))!;
        const anchor = p.side === 1 ? "start" : "end";
        const lx = p.x + p.side * 15, ly = p.y + 3.5;
        return <g key={node.id}>
          <circle cx={p.x} cy={p.y} r={10} fill={kind.color} stroke="#ffffff" strokeWidth={2} />
          <text x={p.x} y={p.y + 3.5} textAnchor="middle" fontSize={10} fontWeight={700} fill={kind.key === "platform" ? "#0b0b0b" : "#ffffff"}>{kind.glyph}</text>
          <text x={lx} y={ly} textAnchor={anchor} fontSize={10.5} fill="#191919">{cut(node.label, 26)}</text>
        </g>;
      })}
      <circle cx={cx} cy={cy} r={30} fill="#0b1220" stroke="#2dd4bf" strokeWidth={3} />
      <text x={cx} y={cy - 2} textAnchor="middle" fontSize={9} fill="#5eead4">TARGET</text>
      <text x={cx} y={cy + 11} textAnchor="middle" fontSize={9.5} fontWeight={700} fill="#ffffff">{cut(target.label, 11)}</text>
    </svg></div>
    <ul className="pr-legend">{MAP_KINDS.filter(k => used.has(k.key)).map(k => <li key={k.key}><span className="pr-swatch" style={{ background: k.color, borderRadius: "50%" }} />{k.label}</li>)}
      <li>— hubungan dari sumber</li><li>┄ kandidat</li></ul>
    <p className="pr-note">Menampilkan {shown.length} dari {report.nodes.length - 1} node (laporan, kontak, lokasi, lalu akun yang dikuatkan sumber didahulukan). Garis hanya digambar untuk hubungan langsung antar node yang ditampilkan; graph lengkap dan interaktif tersedia di aplikasi.</p>
  </>;
}

export function IdentityReportDocument({ report: original, trust, analyst }: { report: IdentityReport; trust: TrustAssessment | null; analyst: string }) {
  const report = prepareIdentityReportForPrint(original);
  const profile = buildIdentityProfile({ ...report, trust: trust ?? undefined }, { includeRiskIndices: false });
  const regions = publicProfileRegions(original.nodes);
  const tone: Tone = trust ? VERDICT_TONE[trust.verdict] : "neutral";
  const stats = profile.accountStats;
  const instagram = profile.accounts.flatMap(a => a.instagram ? [{ account: a, detection: a.instagram }] : []);
  const instagramSource = report.sources.find(source => source.name === "Deteksi bot Instagram (Apify)");
  const hasInstagram = profile.accounts.some(account => /^https?:\/\/(?:www\.)?instagram\.com\//i.test(account.url ?? ""));
  const activityNodes = report.nodes.filter(node => node.kind === "profile" && (node.activity || node.activityStatus));
  const technicalNodes = report.nodes.filter(node => node.kind === "domain" || (node.kind === "phone_info" && node.evidence === "metadata"));
  const maxCategory = Math.max(1, ...profile.categories.map(c => c.count));
  const strengths = (["corroborated", "username_only", "unverified"] as const).filter(s => stats[s] > 0);
  let no = 0;
  const num = () => String(++no).padStart(2, "0");
  return <article className="pr-paper">
    <header className="pr-cover">
      <div className="pr-brand">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <GuardiansLogoMark size={18} style={{ color: "#5eead4" }} />
          GUARDIANS · Identity OSINT
        </span>
        <span>Rahasia · untuk analis</span>
      </div>
      <h1>{profile.target}</h1>
      <p className="pr-sub">Laporan profil OSINT · {KIND_LABEL[profile.kind]}</p>
      <div className="pr-cover-row">
        <span className="pr-pill"><Dot tone={tone} />{trust ? trust.label : "Belum dinilai"}</span>
        <p className="pr-meta"><span>Diperiksa <b>{dateTime(profile.checkedAt)}</b></span><span>Analis <b>{analyst}</b></span><span>Metode <b>{trust?.version ?? "—"}</b></span></p>
      </div>
      {report.justification ? <p className="pr-meta"><span>Nomor kasus / surat tugas <b>{report.justification.caseRef}</b></span><span>Tujuan <b>{report.justification.purpose}</b></span></p> : null}
    </header>

    <div className="pr-hero pr-keep">
      <div className="pr-card pr-gauge">
        <h2 className="pr-h3">Skor verifikasi</h2>
        <ScoreGauge score={trust?.score ?? null} tone={tone} />
        <p><b>{trust ? VERDICT_SHORT[trust.verdict] : "—"}</b> · makin tinggi makin konsisten sebagai akun valid</p>
      </div>
    </div>
    <dl className="pr-tiles">{([["Akun ditemukan", stats.total], ["Dikuatkan sumber", stats.corroborated], ["Email", profile.emails.length], ["Nomor telepon", profile.phones.length], ["Platform terdaftar", profile.registeredPlatforms.length], ["Laporan", profile.reports.length]] as const)
      .map(([label, value]) => <div key={label} className="pr-tile"><dt>{label}</dt><dd className="pr-num">{value}</dd></div>)}</dl>

    <section className="pr-section">
      <h2 className="pr-h2"><span className="pr-no">{num()}</span>Ringkasan profil</h2>
      <p className="pr-lead">{profile.headline}</p>
      <dl className="pr-attrs">
        <div className="pr-attr"><dt>Nama pada profil</dt><TallyLine items={profile.names} empty="Tidak ada nama yang dipublikasikan" /></div>
        <div className="pr-attr"><dt>Username</dt><TallyLine items={profile.usernames} empty="Tidak ada" /></div>
        <div className="pr-attr"><dt>Email</dt><dd>{profile.emails.length ? profile.emails.slice(0, 4).map(e => e.value).join(", ") : <span>Tidak ada</span>}{profile.emails.length > 4 ? <span> +{profile.emails.length - 4} lainnya</span> : null}</dd></div>
        <div className="pr-attr"><dt>Nomor telepon</dt><dd>{profile.phones.length ? profile.phones.slice(0, 4).map(p => p.value).join(", ") : <span>Tidak ada</span>}</dd></div>
        <div className="pr-attr"><dt>Lokasi umum pada profil</dt><dd>{regions.length ? regions.slice(0, 3).map(region => region.value).join(", ") : "Tidak ada"}</dd></div>
        <div className="pr-attr"><dt>Lokasi estimasi</dt><dd>{profile.location?.candidate ? <b>{profile.location.candidate}</b> : "Tidak dapat disimpulkan"}{profile.location?.candidate ? <span className="pr-note"> · kepercayaan {profile.location.confidence} (inferensi, bukan fakta)</span> : null}</dd></div>
        <div className="pr-attr"><dt>Organisasi / bisnis</dt><TallyLine items={profile.organizations} empty="Tidak ada" max={3} /></div>
      </dl>
      {profile.bios.length ? <p className="pr-note">Bio: {profile.bios.slice(0, 2).map(b => `"${cut(b.text, 140)}" (${b.account})`).join(" · ")}</p> : null}
    </section>

    <section className="pr-section pr-cols">
      <div>
        <h2 className="pr-h2"><span className="pr-no">{num()}</span>Temuan utama</h2>
        {profile.findings.length ? <ul className="pr-list">{profile.findings.map((f, i) => <li key={i}><Dot tone={f.tone} /><span>{f.text}</span></li>)}</ul> : <p className="pr-note">Belum ada temuan.</p>}
      </div>
      <div>
        <h2 className="pr-h2"><span className="pr-no">{num()}</span>Rekomendasi</h2>
        {profile.recommendations.length ? <ol className="pr-steps">{profile.recommendations.map(r => <li key={r}>{r}</li>)}</ol> : <p className="pr-note">Tidak ada rekomendasi khusus.</p>}
      </div>
    </section>

    {report.ai ? <section className="pr-section">
      <h2 className="pr-h2"><span className="pr-no">{num()}</span>Profil AI dan bukti</h2>
      <AiProfileDetails ai={report.ai} nodes={original.nodes} />
    </section> : null}

    {trust ? <section className="pr-section">
      <h2 className="pr-h2"><span className="pr-no">{num()}</span>Rincian penilaian <small>skor tiap faktor 0–100 · bobot tersedia {trust.coverage}%</small></h2>
      <Bars rows={trust.factors.map(f => ({ key: f.key, label: f.label, hint: `bobot ${f.weight}%`, value: f.score, max: 100, display: f.score === null ? "tidak tersedia" : `${f.score}/100` }))} />
      {trust.adjustments.length ? <div className="pr-table-wrap" style={{ marginTop: 10 }}><table className="pr-table"><thead><tr><th>Pengurangan skor</th><th>Rincian</th><th className="pr-r">Poin</th></tr></thead>
        <tbody>{trust.adjustments.map(a => <tr key={a.key}><td>{a.label}</td><td>{a.detail}</td><td className="pr-r pr-num"><b>{a.points}</b></td></tr>)}</tbody></table></div> : null}
      {trust.reasons.length ? <p className="pr-note">Skor tidak dihitung: {trust.reasons.join(" ")}</p> : null}
    </section> : null}

    <section className="pr-section">
      <h2 className="pr-h2"><span className="pr-no">{num()}</span>Akun yang ditemukan <small>{stats.total} akun</small></h2>
      {stats.total ? <>
        <div className="pr-cols pr-keep">
          <div>
            <h3 className="pr-h3">Kekuatan bukti</h3>
            <div className="pr-stack" role="img" aria-label={strengths.map(s => `${STRENGTH_LABEL[s]} ${stats[s]}`).join(", ")}>{strengths.map(s => <i key={s} style={{ flex: `${stats[s]} 1 0`, background: STRENGTH_COLOR[s] }} />)}</div>
            <ul className="pr-legend">{strengths.map(s => <li key={s}><span className="pr-swatch" style={{ background: STRENGTH_COLOR[s] }} />{STRENGTH_LABEL[s]} <b className="pr-num">{stats[s]}</b></li>)}</ul>
          </div>
          <div>
            <h3 className="pr-h3">Kategori platform</h3>
            {profile.categories.length ? <Bars rows={profile.categories.map(c => ({ key: c.value, label: c.value, value: c.count, max: maxCategory, display: String(c.count) }))} /> : <p className="pr-note">Belum ada akun yang dapat diakses.</p>}
          </div>
        </div>
        <div className="pr-table-wrap" style={{ marginTop: 10 }}><table className="pr-table pr-account-table">
          <colgroup><col style={{ width: "17%" }}/><col style={{ width: "25%" }}/><col style={{ width: "28%" }}/><col style={{ width: "18%" }}/><col style={{ width: "12%" }}/></colgroup>
          <thead><tr><th>Platform</th><th>Akun</th><th>Bukti dan sumber</th><th>Nama pada profil</th><th className="pr-r">Skor bot</th></tr></thead>
          <tbody>{profile.accounts.map(a => <tr key={a.id}>
            <td><b>{a.site}</b><br /><span style={{ color: "var(--pr-ink-2)" }}>{a.category}</span></td>
            <td>{a.url ? <a href={a.url} target="_blank" rel="noopener noreferrer">{a.url.replace(/^https?:\/\/(www\.)?/i, "")}</a> : a.handle}</td>
            <td><span className="pr-tag"><span className="pr-swatch" style={{ background: STRENGTH_COLOR[a.strength] }} />{STRENGTH_LABEL[a.strength]}</span>
              <br /><span className="pr-note">{a.source}{a.confidence ? ` · user-scanner: ${a.confidence}` : ""}</span></td>
            <td>{a.name ?? "—"}</td>
            <td className="pr-r pr-num">{a.instagram?.botScore != null ? `IG ${a.instagram.botScore}/100` : a.automation !== null ? `${a.automation}/100` : "—"}</td>
          </tr>)}</tbody></table></div>
        <p className="pr-note">Akun yang hanya cocok pada username dapat dimiliki orang lain. Kesamaan username bukan bukti pemilik yang sama.</p>
      </> : <p className="pr-note">Tidak ada akun yang ditemukan. Ini tidak berarti identitas tersebut tidak ada.</p>}
    </section>

    {instagram.length || instagramSource || hasInstagram ? <section className="pr-section">
      <h2 className="pr-h2"><span className="pr-no">{num()}</span>Deteksi bot Instagram <small>Apify · automation-lab/instagram-bot-detector</small></h2>
      {instagramSource ? <p className="pr-note">{instagramSource.message}</p>
        : !instagram.length ? <p className="pr-note">Tidak ada hasil detektor pada pencarian ini. Status bot akun belum dapat dinilai oleh Apify.</p> : null}
      <div className="pr-ig">{instagram.map(({ account, detection }) =>
        <InstagramReportCard key={account.id} handle={account.handle} detection={detection} />)}</div>
      <p className="pr-note">Model berbasis aturan dari metadata publik dan beberapa posting terbaru. Indikasi, bukan bukti.</p>
    </section> : null}

    {activityNodes.length ? <section className="pr-section">
      <h2 className="pr-h2"><span className="pr-no">{num()}</span>Metrik aktivitas akun</h2>
      <div className="pr-table-wrap"><table className="pr-table"><thead><tr><th>Akun</th><th>Sumber dan waktu</th><th>Sampel dan frekuensi</th><th>Indikasi otomatisasi</th></tr></thead>
        <tbody>{activityNodes.map(node => {
          const { activity, activityStatus, botAssessment } = node;
          const sourceUrl = httpUrl(activity?.sourceUrl);
          return <tr key={node.id}>
            <td><b>{node.label}</b>{httpUrl(node.url) ? <><br /><a href={node.url}>Profil</a></> : null}</td>
            <td>{sourceUrl ? <a href={sourceUrl}>{activity!.source}</a> : activity?.source ?? activityStatus?.provider}
              {activity ? <><br />{dateTime(activity.checkedAt)}</> : null}
              {activityStatus ? <p className="pr-note">{activityStatus.message}</p> : null}</td>
            <td>{activity ? <>{activity.sampleSize} {activity.sampleKind === "posts" ? "posting" : "peristiwa"} · {activity.windowHours.toLocaleString("id-ID")} jam
              <br />Total posting: {activity.totalPosts ?? "—"} · usia: {activity.accountAgeDays ?? "—"} hari
              <br />Frekuensi per hari: {activity.postsPerDay ?? "—"} · variasi interval: {activity.intervalVariation ?? "—"}
              {activity.duplicatePercent != null ? <><br />Konten berulang: {activity.duplicatePercent}%</> : null}</> : "Belum tersedia"}</td>
            <td>{botAssessment?.score != null ? <><b>{botAssessment.score}/100</b> · {botAssessment.coverage}% cakupan<br /></> : null}
              {botAssessment?.label ?? "Belum dapat dinilai"}
              {[...new Set(activity?.limitations ?? [])].map(limit => <p key={limit} className="pr-note">{limit}</p>)}</td>
          </tr>;
        })}</tbody></table></div>
    </section> : null}

    <section className="pr-section">
      <h2 className="pr-h2"><span className="pr-no">{num()}</span>Kontak dan jejak registrasi</h2>
      {profile.emails.length || profile.phones.length ? <div className="pr-table-wrap"><table className="pr-table"><thead><tr><th>Kontak</th><th>Asal</th><th>Sumber</th><th>Catatan</th></tr></thead>
        <tbody>
          {profile.emails.map(e => <tr key={`e-${e.value}`}><td><b>{e.value}</b></td><td>{e.origin}</td><td>{e.source}</td><td>{e.flags.length ? e.flags.map(flag => <span key={flag} className="pr-flag"><Dot tone={flag.startsWith("Dilaporkan") ? "critical" : "warning"} />{flag}</span>) : "—"}</td></tr>)}
          {profile.phones.map(p => <tr key={`p-${p.value}`}><td><b>{p.value}</b></td><td>{p.origin}</td><td>{p.source}</td><td>{p.info ?? "—"}</td></tr>)}
        </tbody></table></div> : <p className="pr-note">Tidak ada email atau nomor telepon pada graph.</p>}
      {profile.registeredPlatforms.length ? <><h3 className="pr-h3" style={{ marginTop: 10 }}>Platform yang melaporkan email/nomor terdaftar ({profile.registeredPlatforms.length})</h3>
        <ul className="pr-chips">{profile.registeredPlatforms.map(p => <li key={p}>{p}</li>)}</ul></> : null}
      {technicalNodes.length ? <>
        <h3 className="pr-h3" style={{ marginTop: 10 }}>Pemeriksaan domain dan metadata nomor</h3>
        <div className="pr-table-wrap"><table className="pr-table"><thead><tr><th>Temuan</th><th>Sumber</th><th>Keterangan</th></tr></thead>
          <tbody>{technicalNodes.map(node => <tr key={node.id}><td><b>{node.label}</b></td><td>{node.source}</td><td>{node.detail}</td></tr>)}</tbody>
        </table></div>
        <p className="pr-note">Metadata nomor menjelaskan penomoran atau registrasi, bukan lokasi seseorang.</p>
      </> : null}
    </section>

    {regions.length ? <section className="pr-section">
      <h2 className="pr-h2"><span className="pr-no">{num()}</span>Lokasi umum yang dipublikasikan</h2>
      <div className="pr-table-wrap"><table className="pr-table"><thead><tr><th>Kota, wilayah, atau negara</th><th>Sumber profil</th></tr></thead>
        <tbody>{regions.map(region => <tr key={region.value}><td><b>{region.value}</b></td><td>{region.sources.join(" · ")}</td></tr>)}</tbody>
      </table></div>
      <p className="pr-note">Dicantumkan oleh profil; bukan lokasi terkini atau konfirmasi bahwa profil itu milik target.</p>
    </section> : null}

    {profile.places.length ? <section className="pr-section">
      <h2 className="pr-h2"><span className="pr-no">{num()}</span>Lokasi bisnis · Google Maps <small>{profile.places.length} listing</small></h2>
      <div className="pr-table-wrap"><table className="pr-table"><thead><tr><th>Bisnis</th><th>Alamat</th><th>Cocok pada</th><th>Status listing</th></tr></thead>
        <tbody>{profile.places.map(p => <tr key={p.mapsUrl}>
          <td><b>{p.name}</b><br /><span style={{ color: "var(--pr-ink-2)" }}>{p.category ?? "Tempat"}{p.rating !== null ? ` · ★ ${p.rating} (${p.reviewsCount ?? 0})` : ""}</span></td>
          <td>{p.address ?? "Alamat jalan tidak tersedia"}
            {p.city || p.region || p.postalCode || p.countryCode ? <><br />{[p.city, p.region, p.postalCode, p.countryCode].filter(Boolean).join(" · ")}</> : null}
            <br /><span className="pr-num" style={{ color: "var(--pr-ink-2)" }}>{p.lat.toFixed(5)}, {p.lng.toFixed(5)}</span></td>
          <td>{p.matchedBy === "phone" ? "Nomor" : "Domain"} {p.matchedValue}</td>
          <td>{p.closed ? <span className="pr-flag"><Dot tone="critical" />{p.closed === "permanent" ? "Tutup permanen" : "Tutup sementara"}</span> : p.unclaimed ? <span className="pr-flag"><Dot tone="warning" />Belum diklaim</span> : <span className="pr-flag"><Dot tone="good" />Diklaim pemilik</span>}
            {httpUrl(p.mapsUrl) ? <><br /><a href={p.mapsUrl} target="_blank" rel="noopener noreferrer">Buka di Google Maps</a></> : null}
            {httpUrl(p.website) ? <><br /><a href={p.website!}>Situs bisnis</a></> : null}</td>
        </tr>)}</tbody></table></div>
      <p className="pr-note">Alamat yang diiklankan bisnis pada listing publik, bukan posisi seseorang.</p>
    </section> : null}

    {profile.reports.length ? <section className="pr-section">
      <h2 className="pr-h2"><span className="pr-no">{num()}</span>Laporan penyalahgunaan <small>{profile.reports.length} kecocokan</small></h2>
      <div className="pr-table-wrap"><table className="pr-table"><thead><tr><th>Sumber</th><th>Kekuatan</th><th>Rincian</th><th>Terakhir terlihat</th></tr></thead>
        <tbody>{profile.reports.map((h, i) => <tr key={i}><td><b>{h.source}</b></td><td><span className="pr-flag"><Dot tone={h.strength === "strong" ? "critical" : "warning"} />{h.strength === "strong" ? "Kuat" : "Lemah"}</span></td><td>{h.detail}</td><td>{h.lastSeen ? new Date(h.lastSeen).toLocaleDateString("id-ID") : "—"}</td></tr>)}</tbody></table></div>
    </section> : null}

    <section className="pr-section">
      <h2 className="pr-h2"><span className="pr-no">{num()}</span>Peta hubungan</h2>
      <RelationMap report={report} />
    </section>

    <section className="pr-section">
      <h2 className="pr-h2"><span className="pr-no">{num()}</span>Sumber data <small>{profile.sources.ok} dari {profile.sources.total} berhasil</small></h2>
      <div className="pr-table-wrap"><table className="pr-table"><thead><tr><th>Sumber</th><th>Status</th><th>Keterangan</th></tr></thead>
        <tbody>{report.sources.map(s => <tr key={s.name}><td><b>{s.name}</b></td><td><span className="pr-flag"><Dot tone={SOURCE_STATUS[s.status]?.tone ?? "neutral"} />{SOURCE_STATUS[s.status]?.text ?? s.status}</span></td><td>{s.message}</td></tr>)}</tbody></table></div>
      {report.tools ? <p className="pr-note">{toolSelectionText(report.tools)}</p> : null}
      {report.notices.length ? <ul className="pr-steps">{report.notices.map(notice => <li key={notice}>{notice}</li>)}</ul> : null}
    </section>

    <footer className="pr-foot">
      <p><b>Metode dan batasan.</b> Laporan ini disusun otomatis dari sumber publik (OSINT) dan heuristik transparan {trust?.version ?? ""}; bukan probabilitas terkalibrasi, verifikasi identitas, atau pemeriksaan catatan kriminal. &quot;Tidak ada laporan&quot; berarti tidak ditemukan pada basis data yang diperiksa.</p>
      <p>Setiap nilai berasal dari akun atau sumber yang disebutkan dan tidak ditebak. Keputusan akhir tetap pada analis. Dokumen memuat data pribadi: simpan dan bagikan sesuai kebijakan instansi.</p>
      <p>GUARDIAN Lab · dibuat {dateTime(new Date().toISOString())}</p>
    </footer>
  </article>;
}

function isReport(value: unknown): value is IdentityReport {
  if (!value || typeof value !== "object") return false;
  const r = value as Partial<IdentityReport>;
  return typeof r.target === "string" && ["username", "email", "phone"].includes(r.kind as string) && Array.isArray(r.nodes) && Array.isArray(r.edges) && Array.isArray(r.sources);
}

// jsPDF is large; it loads only when someone asks for the report.
async function buildIdentityPdf(report: IdentityReport, trust: TrustAssessment | null, analyst: string) {
  const { buildIdentityOfficialPdf } = await import("@/lib/reports/identity-pdf");
  return buildIdentityOfficialPdf({ report, trust, analyst });
}

/** Reads the report handed over by the OSINT workspace (sessionStorage, same tab group) and renders the printable profile. */
export function IdentityReportClient({ analyst }: { analyst: string }) {
  const [state, setState] = useState<{ status: "loading" } | { status: "missing" } | { status: "ready"; report: IdentityReport }>({ status: "loading" });
  useEffect(() => {
    try {
      let raw = window.sessionStorage.getItem(PROFILE_REPORT_STORAGE_KEY);
      // Fallback when the browser did not copy sessionStorage to this tab: read it from the tab that opened us (same origin only).
      if (!raw) { try { raw = (window.opener as Window | null)?.sessionStorage.getItem(PROFILE_REPORT_STORAGE_KEY) ?? null; if (raw) window.sessionStorage.setItem(PROFILE_REPORT_STORAGE_KEY, raw); } catch { raw = null; } }
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      if (!isReport(parsed)) { setState({ status: "missing" }); return; }
      setState({ status: "ready", report: parsed });
      // The browser proposes the page title as the PDF file name.
      document.title = `Profil OSINT ${parsed.target.replace(/[^\p{L}\p{N}@._+-]+/gu, "_").slice(0, 60)} ${parsed.checkedAt.slice(0, 10)}`;
    } catch { setState({ status: "missing" }); }
  }, []);

  if (state.status === "loading") return <div className="pr-screen"><div className="pr-empty" role="status"><p>Menyiapkan laporan…</p></div></div>;
  if (state.status === "missing") return <div className="pr-screen"><div className="pr-empty">
    <h1>Laporan belum tersedia</h1>
    <p>Jalankan pencarian di modul OSINT, lalu pilih &quot;Buat laporan PDF&quot; pada panel profil. Data laporan hanya disimpan sementara di tab browser ini.</p>
    <p style={{ marginTop: 14 }}><Link href="/dashboard/modules/osint?mode=identity">Buka modul OSINT</Link></p>
  </div></div>;

  const { report } = state;
  // Reports assessed under older rules are scored again, so removed factors never reappear in print.
  const trust = trustForPrint(report);
  return <div className="pr-screen">
    <div className="pr-toolbar no-print">
      <p>Pratinjau laporan. <b>Unduh PDF</b> menyimpan laporan resmi GUARDIANS, file yang sama dengan lampiran email.</p>
      <PdfDownloadButton variant="paper" className="pr-btn pr-btn-primary" build={() => buildIdentityPdf(report, trust, analyst)} />
      <EmailReportButton kind="identity" variant="paper" className="pr-btn" label="Kirim PDF ke Email Saya" source={pdfSource(() => buildIdentityPdf(report, trust, analyst))} />
      <button type="button" className="pr-btn" onClick={() => window.close()}>Tutup</button>
    </div>
    <IdentityReportDocument report={report} trust={trust} analyst={analyst} />
  </div>;
}
