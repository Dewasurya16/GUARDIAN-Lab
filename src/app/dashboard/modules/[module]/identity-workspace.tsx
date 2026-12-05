"use client";

import { PrefillNotice, useAssistantPrefill } from "@/features/assistant/use-prefill";
import React, { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { EvidenceLevel, IdentityNode, IdentityReport } from "@/features/identity-osint/types";
import { ButtonSpinner, ErrorStatePanel } from "@/components/ui/state-views";
import { IdentityAiPanel, reviewLabels } from "./identity-ai-panel";
import { assessAccountActivity } from "@/features/identity-osint/bot-score";
import { AccountActivityDetails, InstagramBotDetails } from "./account-analysis-panel";
import { TrustPanel } from "./trust-panel";
import { MapsPanel } from "./places-map";
import { ProfilePanel } from "./profile-panel";
import { identityEdgePath, layoutIdentityGraph } from "@/features/identity-osint/graph-layout";
import { expansionKind, isExpandable, mergeExpansion } from "@/features/identity-osint/graph-merge";

const evidenceLabels: Record<EvidenceLevel, string> = {
  input: "Input analis", candidate: "Petunjuk / kandidat", published: "Dipublikasikan sumber", metadata: "Metadata",
};
const colors: Record<EvidenceLevel, string> = { input: "#cbd5e1", candidate: "#38bdf8", published: "#34d399", metadata: "#a78bfa" };
const edgeDashes: Partial<Record<EvidenceLevel, string>> = { input: "2 6", candidate: "6 5" };
const nodeIcons: Record<IdentityNode["kind"], string> = { target: "◎", profile: "●", social: "↗", email: "@", domain: "◇", phone_info: "☎", report: "⚠", username: "#", platform: "▣", place: "⌖" };
const control ="min-h-11 rounded-lg border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white focus:outline-2 focus:outline-teal-400";

interface ExpandProps { onExpand?: (node: IdentityNode) => void; expandingId?: string | null; expandedIds?: Set<string> }

function NodeDetail({ node, onExpand, expandingId, expandedIds }: { node: IdentityNode } & ExpandProps) {
  return <div className="space-y-2 break-words text-sm">
    <p className="font-semibold text-white">{node.label}</p>
    <p style={{ color: colors[node.evidence] }}>{evidenceLabels[node.evidence]}</p>
    <p className="text-slate-300">{node.detail}</p>
    <p className="text-xs text-slate-400">Sumber: {node.source}</p>
    {node.kind === "profile" ? <><p className="text-xs text-teal-200">{(node.botAssessment ?? assessAccountActivity(node.activity)).label}{node.botAssessment?.score != null ? ` · ${node.botAssessment.score}/100` : ""}</p><InstagramBotDetails detection={node.instagramBot}/><AccountActivityDetails activity={node.activity}/></> : null}
    {node.availability ? <p className="text-xs text-slate-400">{node.availability.reason}</p> : null}
    {node.activityStatus ? <p className="text-xs text-amber-200">{node.activityStatus.provider}: {node.activityStatus.message}</p> : null}
    {node.publishedContacts?.length ? <div className="space-y-1 text-xs text-slate-300"><p className="font-semibold text-white">Kontak dipublikasikan di profil</p>{node.publishedContacts.map(c => <p key={`${c.kind}-${c.value}`}>{c.kind === "email" ? "@" : "☎"} {c.value} <span className="text-slate-400">· {c.field}</span></p>)}</div> : null}
    {node.contributors?.length ? <div className="space-y-1 text-xs text-slate-400">{node.contributors.map((c,i)=><p key={`${c.engine}-${i}`}><a href={c.url} target="_blank" rel="noopener noreferrer" className="text-sky-300 underline">{c.engine}: {c.site}</a></p>)}</div> : null}
    {node.url ? <a href={node.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-sky-300 underline">Buka sumber / profil ↗</a> : null}
    {onExpand && isExpandable(node) ? expandedIds?.has(node.id)
      ? <p className="text-xs text-teal-300">✓ Sudah diperluas; hasilnya tergabung di graph.</p>
      : <button type="button" onClick={() => onExpand(node)} disabled={!!expandingId} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-teal-400/50 px-3 text-sm font-semibold text-teal-200 hover:bg-teal-400/10 disabled:opacity-50">{expandingId === node.id ? <ButtonSpinner /> : null}{expandingId === node.id ? "Menelusuri…" : `Perluas dari ${{ username: "username", email: "email", phone: "nomor" }[expansionKind(node)]} ini`}</button> : null}
  </div>;
}

export function IdentityGraph({ report, onExpand, expandingId, expandedIds }: { report: IdentityReport } & ExpandProps) {
  const [selected, setSelected] = useState(() => report.nodes.find(node => node.kind === "target")?.id ?? report.nodes[0]?.id ?? "");
  const [zoom, setZoom] = useState(1);
  const { points, width, height, rootId } = layoutIdentityGraph(report.nodes, report.edges);
  const current = report.nodes.find((n) => n.id === selected) ?? report.nodes.find(n => n.id === rootId);
  const relationships = current ? report.edges.filter(edge => edge.from === current.id || edge.to === current.id) : [];
  return <section className="rounded-2xl border border-slate-800 bg-[#0b1220] p-4 sm:p-5" aria-label="Graph hubungan OSINT">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="text-lg font-bold text-white">Graf bukti</h2>
        <p className="text-xs text-slate-400">{report.nodes.length} node · {report.edges.length} hubungan. Pilih node untuk meninjau bukti atau memperluas pencarian.</p>
        <p className="text-xs text-slate-400">Garis putus-putus menandai input analis atau petunjuk, bukan bukti keterkaitan.</p>
      </div>
      <div className="flex gap-2">
        <button type="button" aria-label="Perkecil graph" onClick={() => setZoom((z) => Math.max(0.6, z - 0.2))} className={control}>−</button>
        <button type="button" onClick={() => setZoom(1)} className={control}>Reset</button>
        <button type="button" aria-label="Perbesar graph" onClick={() => setZoom((z) => Math.min(1.8, z + 0.2))} className={control}>+</button>
      </div>
    </div>
    <div className="mt-3 flex flex-wrap gap-4 text-xs">
      {Object.entries(evidenceLabels).filter(([level]) => report.nodes.some(node => node.evidence === level) || report.edges.some(edge => edge.evidence === level))
        .map(([level, label]) => <span key={level} style={{ color: colors[level as EvidenceLevel] }}>● {label}</span>)}
    </div>
    <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
      <div className="max-h-[560px] overflow-auto rounded-xl border border-slate-800 bg-[#060b16]" tabIndex={0} aria-label="Area graph, dapat digulir">
        <svg role="group" aria-label="Hubungan bertingkat target, akun, dan bukti publik" viewBox={`0 0 ${width} ${height}`} width={width * zoom} height={height * zoom}>
          {report.edges.map((edge, index) => {
            const start = points.get(edge.from), end = points.get(edge.to);
            if (!start || !end) return null;
            const related = current && (edge.from === current.id || edge.to === current.id);
            return <g key={`${edge.from}-${edge.to}-${index}`}><path d={identityEdgePath(start, end)} fill="none" stroke={colors[edge.evidence]} strokeOpacity={related ? 0.9 : 0.35} strokeWidth={related ? 2.5 : 1.5} strokeDasharray={edgeDashes[edge.evidence]}><title>{edge.label}</title></path></g>;
          })}
          {report.nodes.map((node) => {
            const point = points.get(node.id);
            if (!point) return null;
            return <g key={node.id} transform={`translate(${point.x},${point.y})`} role="button" tabIndex={0} aria-label={`${node.label}, ${evidenceLabels[node.evidence]}`} aria-pressed={selected === node.id}
              onClick={() => setSelected(node.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelected(node.id); } }} className="cursor-pointer focus:outline-2 focus:outline-teal-400">
              <title>{`${node.label} — ${node.detail}`}</title>
              <circle r={selected === node.id ? 26 : 21} fill="#0b1220" stroke={node.kind === "report" ? (node.evidence === "published" ? "#f87171" : "#fbbf24") : node.kind === "platform" ? "#fb923c" : node.kind === "place" ? "#4ade80" : colors[node.evidence]} strokeWidth={selected === node.id ? 3 : 1.5} />
              <text textAnchor="middle" dominantBaseline="central" fill={node.kind === "report" ? (node.evidence === "published" ? "#f87171" : "#fbbf24") : node.kind === "platform" ? "#fb923c" : node.kind === "place" ? "#4ade80" : colors[node.evidence]} fontSize={13}>{nodeIcons[node.kind]}</text>
              <text y={40} textAnchor="middle" fill="#e2e8f0" fontSize={12}>{node.label.length > 30 ? `${node.label.slice(0, 27)}…` : node.label}</text>
              <text y={56} textAnchor="middle" fill={colors[node.evidence]} fontSize={10}>{node.source}</text>
              {node.kind === "target" && report.trust ? <text y={70} textAnchor="middle" fill="#5eead4" fontSize={10}>{report.trust.score !== null ? `Skor kepercayaan ${report.trust.score}/100` : report.trust.label}</text> : null}
              {node.kind === "profile" ? <text y={70} textAnchor="middle" fill="#c4b5fd" fontSize={10}>{node.botAssessment?.score != null ? `Skor otomatisasi ${node.botAssessment.score}/100` : "Data skor belum cukup"}</text> : null}
            </g>;
          })}
        </svg>
      </div>
      <aside className="max-h-[560px] overflow-auto rounded-xl border border-slate-700 p-4" aria-live="polite">{current ? <>
        <NodeDetail node={current} onExpand={onExpand} expandingId={expandingId} expandedIds={expandedIds} />
        <div className="mt-4 space-y-3 border-t border-slate-700 pt-3"><h3 className="text-sm font-semibold text-white">Hubungan & bukti</h3>
          {relationships.length ? relationships.map((edge,index) => {
            const other = report.nodes.find(node => node.id === (edge.from === current.id ? edge.to : edge.from));
            return <div key={index} className="space-y-1 break-words text-xs text-slate-400">
              {other ? <button type="button" className="min-h-9 text-left text-sky-300 underline" onClick={() => setSelected(other.id)}>{other.label}</button> : null}
              <p>{edge.label}</p><p style={{color: colors[edge.evidence]}}>{evidenceLabels[edge.evidence]}</p>
              {edge.sourceUrl && /^https?:\/\//i.test(edge.sourceUrl) ? <a href={edge.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center text-sky-300 underline">Lihat bukti sumber ↗</a> : null}
              {edge.checkedAt ? <p>Diperiksa {new Date(edge.checkedAt).toLocaleString("id-ID")}</p> : null}
            </div>;
          }) : <p className="text-xs text-slate-400">Belum ada hubungan yang dicatat.</p>}
        </div>
        {report.ai?.profile?.reviews.filter(r=>r.nodeId===current.id).map(r=><div key={r.nodeId} className="mt-4 border-t border-slate-700 pt-3 text-xs text-amber-200"><p>AI: {reviewLabels[r.verdict]}</p><p className="mt-1">{r.reason}</p></div>)}
      </> : <p className="text-sm text-slate-400">Belum ada node untuk ditampilkan.</p>}</aside>
    </div>
  </section>;
}

function ResultDetails({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <details onToggle={event => setOpen(event.currentTarget.open)} className="rounded-xl border border-slate-800 bg-[#0b1220] p-4">
    <summary className="cursor-pointer text-sm font-semibold text-white">{title}</summary>
    {open ? <div className="mt-4 space-y-3">{children}</div> : null}
  </details>;
}

export function IdentityWorkspace() {
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [prefilled, setPrefilled] = useState(false);
  useAssistantPrefill(params => {
    if (params.get("mode") !== "identity") return;
    setUsername(params.get("username") ?? ""); setEmail(params.get("email") ?? ""); setPhone(params.get("phone") ?? "");
    setPrefilled(true);
  });
  const [includeAi, setIncludeAi] = useState(true);
  const [includeSocialProviders, setIncludeSocialProviders] = useState(true);
  const [includeRegistrations, setIncludeRegistrations] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<IdentityReport | null>(null);
  const [expandingId, setExpandingId] = useState<string | null>(null);
  const [expandError, setExpandError] = useState<string | null>(null);
  // A lookup run by the voice assistant (MCP job): show its stored report instead of searching again.
  useEffect(() => {
    const jobId = new URLSearchParams(window.location.search).get("assistantJob");
    if (!jobId || !/^job_[A-Za-z0-9_-]{6,40}$/.test(jobId)) return;
    let cancelled = false;
    void fetch(`/api/assistant/jobs/${encodeURIComponent(jobId)}?full=1`, { cache: "no-store" })
      .then(r => r.json() as Promise<{ status?: string; data?: { report?: IdentityReport }; error?: string }>)
      .then(body => { if (cancelled) return; if (body.status === "done" && body.data?.report) { setResult(body.data.report); setUsername(body.data.report.kind === "username" ? body.data.report.target : ""); } else setError(body.error ?? "Hasil dari asisten suara belum tersedia."); })
      .catch(() => { if (!cancelled) setError("Hasil dari asisten suara tidak dapat dimuat."); });
    return () => { cancelled = true; };
  }, []);
  const failure = (err: unknown) => err instanceof Error && err.name !== "TimeoutError" ? err.message : "Waktu pencarian habis. Periksa koneksi server lalu coba kembali.";
  const hasInput = !!(username.trim() || email.trim() || phone.trim());
  async function lookup(payload: { target: string; kind: string; includeAi: boolean; email?: string; phone?: string }): Promise<IdentityReport> {
    const response = await fetch("/api/modules/osint/identity", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, includeSocialProviders, includeRegistrations }), signal: AbortSignal.timeout(300000),
    });
    const body = await response.json() as { data?: IdentityReport; error?: { message?: string } };
    if (!response.ok || !body.data) throw new Error(body.error?.message ?? "Pencarian tidak berhasil.");
    return body.data;
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true); setError(null); setExpandError(null); setResult(null);
    // Primary target: username, else email, else phone. The other filled fields are searched into the same graph.
    const u = username.trim().replace(/^@/, ""), e = email.trim(), p = phone.trim();
    const payload = u ? { target: u, kind: "username", email: e || undefined, phone: p || undefined }
      : e ? { target: e, kind: "email", phone: p || undefined } : { target: p, kind: "phone" };
    try { setResult(await lookup({ ...payload, includeAi })); }
    catch (err) { setError(failure(err)); }
    finally { setLoading(false); }
  }
  /** Search from a username/email/phone node and merge the result into the same graph. */
  async function expand(node: IdentityNode) {
    setExpandingId(node.id); setExpandError(null);
    try {
      // AI is skipped for follow-ups: it would only describe the follow-up, not the merged graph.
      const addition = await lookup({ target: node.label, kind: expansionKind(node), includeAi: false });
      setResult(current => current ? mergeExpansion(current, addition, node.id) : current);
    } catch (err) { setExpandError(`Perluasan dari ${node.label} gagal: ${failure(err)}`); }
    finally { setExpandingId(null); }
  }
  return <div className="space-y-5">
    <PrefillNotice show={prefilled} />
    <form onSubmit={submit} className="space-y-4 rounded-2xl border border-slate-800 bg-[#0b1220] p-5 sm:p-6">
      <div>
        <h1 className="text-2xl font-bold text-white">OSINT akun, email, dan nomor telepon</h1>
        <p className="mt-2 text-sm text-slate-400">Isi minimal satu kolom. Nomor tanpa kode negara dianggap nomor Indonesia.</p>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <label className="space-y-2 text-sm text-slate-200"><span>Username</span><input value={username} onChange={e => setUsername(e.target.value)} maxLength={100} disabled={loading} autoComplete="off" className={`${control} block w-full`} placeholder="contoh: johndoe" /></label>
        <label className="space-y-2 text-sm text-slate-200"><span>Email</span><input type="email" value={email} onChange={e => setEmail(e.target.value)} maxLength={254} disabled={loading} autoComplete="off" inputMode="email" className={`${control} block w-full`} placeholder="nama@domain.com" /></label>
        <label className="space-y-2 text-sm text-slate-200"><span>Nomor telepon</span><input value={phone} onChange={e => setPhone(e.target.value)} maxLength={32} disabled={loading} autoComplete="off" inputMode="tel" className={`${control} block w-full`} placeholder="+6281234567890" /></label>
      </div>
      <label className="flex min-h-11 items-start gap-3 text-sm text-slate-200">
        <input type="checkbox" checked={includeSocialProviders} onChange={e => setIncludeSocialProviders(e.target.checked)} disabled={loading} className="mt-1 accent-teal-400" />
        <span>Google Maps (Apify) dan pemeriksaan Instagram &amp; X
          <span className="mt-1 block text-xs text-amber-200">Nomor atau domain terkait yang memenuhi syarat dapat dikirim ke Apify untuk mencari listing bisnis. Penyedia ini dapat memakai kredit.</span>
        </span>
      </label>
      <label className="flex min-h-11 items-start gap-3 text-sm text-slate-200">
        <input type="checkbox" checked={includeRegistrations} onChange={e => setIncludeRegistrations(e.target.checked)} disabled={loading} className="mt-1 accent-orange-400" />
        <span>Cek registrasi dan jejak akun
          <span className="mt-1 block text-xs text-slate-400">Email/nomor dikirim ke platform yang diperiksa. Cek registrasi tidak menunjukkan siapa pemilik akun.</span>
        </span>
      </label>
      <label className="flex min-h-11 items-start gap-3 text-sm text-slate-200">
        <input type="checkbox" checked={includeAi} onChange={e => setIncludeAi(e.target.checked)} disabled={loading} className="mt-1 accent-violet-400" />
        <span>Tambahkan penjelasan AI
          <span className="mt-1 block text-xs text-slate-400">Bukti publik dikirim ke layanan AI yang dikonfigurasi.</span>
        </span>
      </label>
      <button type="submit" data-assistant-action="run" data-assistant-label="Jalankan OSINT akun media sosial, email, nomor telepon" disabled={loading || !hasInput} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-400 px-5 py-2 text-sm font-bold text-slate-950 hover:bg-teal-300 disabled:opacity-50">{loading ? <ButtonSpinner /> : null}{loading ? "Menganalisis sumber publik…" : "Cari bukti"}</button>
    </form>
    {loading ? <div role="status" className="rounded-xl border border-teal-400/20 bg-teal-400/5 p-4 text-sm text-teal-200"><p className="animate-pulse">Menelusuri akun, memeriksa profil, dan menghitung skor dari metrik yang tersedia{includeAi ? ", disertai penjelasan AI" : ""}.</p><p className="mt-2 text-xs text-slate-400">Proses dapat berlangsung hingga 5 menit. Hasil parsial dan keterbatasan sumber akan ditampilkan setelah selesai.</p></div> : null}
    {error ? <ErrorStatePanel title="Pencarian identitas gagal" message={error} /> : null}
    {result ? <>
      <ProfilePanel report={result} />
      {expandError ? <ErrorStatePanel title="Perluasan gagal" message={expandError} /> : null}
      <IdentityGraph key={result.checkedAt} report={result} onExpand={expand} expandingId={expandingId} expandedIds={new Set(result.expansions?.map(x => x.nodeId))} />

      {result.combined?.inputs.length ? <ResultDetails title={`Input gabungan · ${result.combined.corroborated.length}/${result.combined.inputs.length} didukung sumber`}>
        <p className="text-xs text-slate-400">Username, domain, atau platform yang sama tidak membuktikan pemilik yang sama.</p>
        <ul className="space-y-2 text-sm text-slate-200">{result.combined.inputs.map(input => <li key={input.nodeId} className="break-words">
          {input.value} · {result.combined?.corroborated.includes(input.nodeId)
            ? <span className="text-teal-300">terhubung melalui bukti publik</span>
            : <span className="text-amber-200">belum terhubung melalui bukti publik</span>}
        </li>)}</ul>
      </ResultDetails> : null}

      {result.maps || result.nodes.some(node => node.kind === "place") ? <ResultDetails title={`Lokasi bisnis · Google Maps (${result.nodes.filter(node => node.kind === "place").length})`}>
        <MapsPanel report={result} />
      </ResultDetails> : null}

      {result.trust || result.ai ? <ResultDetails title="Rincian penilaian">
        {result.trust ? <TrustPanel trust={result.trust} report={result} /> : null}
        {result.ai ? <IdentityAiPanel ai={result.ai} nodes={result.nodes} /> : null}
      </ResultDetails> : null}

      {result.userScanner?.runs.length || result.nodes.some(node => node.kind === "platform") ? <ResultDetails title="Jejak akun dan registrasi">
        <RegistrationMatrix report={result} />
        <UserScannerPanel report={result} />
      </ResultDetails> : null}

      <ResultDetails title={`Sumber dan cakupan (${result.sources.length} sumber)`}>
        <time dateTime={result.checkedAt} className="text-xs text-slate-400">Diperiksa {new Date(result.checkedAt).toLocaleString("id-ID")}</time>
        <ul className="grid gap-2 sm:grid-cols-2">{result.sources.map(source => <li key={source.name} className="rounded-lg border border-slate-800 p-3">
          <p className="text-sm font-semibold text-white">{source.name} <span className={source.status === "ok" ? "text-teal-300" : "text-amber-300"}>· {{ ok: "Berhasil", empty: "Tidak ada hasil", limited: "Terbatas", unavailable: "Tidak tersedia", blocked: "Diblokir" }[source.status]}</span></p>
          <p className="mt-1 text-xs text-slate-400">{source.message}</p>
        </li>)}</ul>
        {result.notices.length ? <ul className="space-y-1 text-xs text-amber-200">{result.notices.map(notice => <li key={notice}>{notice}</li>)}</ul> : null}
        {result.pivot && (result.pivot.emails || result.pivot.phones || result.pivot.usernames) ? <p className="text-xs text-slate-300">Perluasan otomatis: {result.pivot.emails} email, {result.pivot.phones} nomor, {result.pivot.usernames ?? 0} username tambahan; hingga {result.pivot.depth ?? 1} tingkat{result.pivot.skipped ? ` · ${result.pivot.skipped} kontak belum ditelusuri` : ""}.</p> : null}
        {result.expansions?.length ? <div className="text-xs text-slate-300">
          <p className="font-semibold">Perluasan manual</p>
          <ul className="mt-1 space-y-1">{result.expansions.map(item => <li key={`${item.nodeId}-${item.checkedAt}`}>{item.target} · +{item.addedNodes} node</li>)}</ul>
          {result.ai ? <p className="mt-1 text-slate-400">Penjelasan AI hanya mencakup pencarian awal.</p> : null}
        </div> : null}
        {result.aggregation ? <p className="text-xs text-slate-300">Maigret + Sherlock: {result.aggregation.inputProfiles} temuan awal → {result.aggregation.uniqueProfiles} akun unik (sebelum penyaringan).</p> : null}
        {result.filtering ? <p className="text-xs text-slate-300">{result.filtering.removedProfiles} halaman kosong/tidak ditemukan dihapus; {result.filtering.unverifiedProfiles} profil belum terverifikasi.</p> : null}
        {!result.nodes.some(node => node.kind === "profile") ? <p className="text-xs text-slate-400">Tidak ada profil publik yang ditemukan. Ini tidak membuktikan akun tersebut tidak ada.</p> : null}
        {result.searches.length ? <div>
          <h3 className="text-sm font-semibold text-white">Penelusuran manual</h3>
          <p className="mt-1 text-xs text-slate-400">Tautan ini belum diperiksa dan bukan bukti.</p>
          <div className="mt-3 flex flex-wrap gap-2">{result.searches.map(search => <a key={search.url} href={search.url} target="_blank" rel="noopener noreferrer" className={`${control} inline-flex items-center hover:border-sky-400`}>{search.label} ↗</a>)}</div>
        </div> : null}
      </ResultDetails>
    </> : null}
  </div>;
}

/** Platform × (email, nomor, akun ditemukan): shows which contact is registered where and which found account sits on the same platform. */
export function RegistrationMatrix({ report }: { report: IdentityReport }) {
  const platforms = report.nodes.filter(n => n.kind === "platform");
  if (!platforms.length) return null;
  const label = (id: string) => report.nodes.find(n => n.id === id);
  return <section className="rounded-xl border border-orange-400/20 bg-orange-400/5 p-4" aria-label="Platform tempat email dan nomor terdaftar">
    <h3 className="font-semibold text-orange-200">Platform terdaftar ({platforms.length})</h3>
    <p className="mt-1 text-xs text-slate-400">Sumber hanya menyatakan email/nomor sudah terdaftar, tanpa URL akun. Akun hasil pencarian pada platform yang sama adalah petunjuk, bukan bukti akun yang sama.</p>
    <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[520px] text-left text-xs">
      <thead className="text-slate-400"><tr><th className="py-2 pr-3 font-medium">Platform</th><th className="py-2 pr-3 font-medium">Email terdaftar</th><th className="py-2 pr-3 font-medium">Nomor terdaftar</th><th className="py-2 font-medium">Akun ditemukan di platform ini</th></tr></thead>
      <tbody>{platforms.map(p => {
        const into = report.edges.filter(e => e.to === p.id).map(e => label(e.from)).filter((n): n is IdentityNode => !!n);
        const contact = (kind: "email" | "phone") => into.filter(n => kind === "email" ? n.kind === "email" || (n.kind === "target" && report.kind === "email") : (n.kind === "phone_info" || (n.kind === "target" && report.kind === "phone"))).map(n => n.label).join(", ") || "—";
        const accounts = into.filter(n => n.kind === "profile");
        return <tr key={p.id} className="border-t border-slate-800 text-slate-200"><td className="py-2 pr-3 font-semibold text-orange-200">{p.label}</td><td className="py-2 pr-3 break-all">{contact("email")}</td><td className="py-2 pr-3">{contact("phone")}</td>
          <td className="py-2">{accounts.length ? accounts.map(a => <a key={a.id} href={a.url} target="_blank" rel="noopener noreferrer" className="mr-2 text-sky-300 underline">{a.url ? new URL(a.url).pathname.replace(/^\/|\/$/g, "") || a.label : a.label}</a>) : "—"}</td></tr>;
      })}</tbody></table></div>
  </section>;
}

const CONFIDENCE_BADGE: Record<string, { text: string; className: string }> = {
  confirmed: { text: "Terkonfirmasi", className: "border-teal-400/50 text-teal-200" },
  likely: { text: "Kemungkinan", className: "border-sky-400/50 text-sky-200" },
  candidate: { text: "Kandidat", className: "border-slate-500 text-slate-300" },
  conflicting: { text: "Bertentangan", className: "border-rose-400/50 text-rose-200" },
};

/** user-scanner footprint: runs, accounts with cross-platform rating and the emails/phones taken from their metadata. */
export function UserScannerPanel({ report }: { report: IdentityReport }) {
  const runs = report.userScanner?.runs ?? [];
  if (!runs.length) return null;
  const accounts = report.nodes.filter(n => n.kind === "profile" && n.userScanner);
  const order = ["confirmed", "likely", "candidate", "conflicting"];
  accounts.sort((a, b) => order.indexOf(a.userScanner!.confidence ?? "candidate") - order.indexOf(b.userScanner!.confidence ?? "candidate"));
  const contacts = accounts.flatMap(a => (a.publishedContacts ?? []).filter(c => c.field.includes("user-scanner")).map(c => ({ ...c, account: a.label })));
  return <section className="rounded-xl border border-fuchsia-400/20 bg-fuchsia-400/5 p-4" aria-label="Jejak akun user-scanner">
    <h3 className="font-semibold text-fuchsia-200">Jejak akun · user-scanner</h3>
    <ul className="mt-2 space-y-1 text-xs text-slate-300">{runs.map(r => <li key={`${r.kind}-${r.target}`}>{r.kind === "email" ? "@" : "👤"} {r.target}: {r.status === "ok"
      ? `${r.found} akun · ${r.kind === "email" ? `terdaftar di ${r.registered} platform · ` : ""}${r.emails} email & ${r.phones} nomor dari metadata · ${r.checked} modul (${r.errors} gagal/diblokir)`
      : r.status === "missing" ? "belum terpasang" : "gagal / batas waktu"}</li>)}</ul>
    {report.userScanner!.skipped ? <p className="mt-1 text-xs text-slate-500">{report.userScanner!.skipped} email/username lain tidak dipindai karena batas per pencarian.</p> : null}
    {contacts.length ? <div className="mt-3"><p className="text-xs font-semibold text-fuchsia-100">Email & nomor yang dipublikasikan profil</p>
      <ul className="mt-1 space-y-1 text-xs text-slate-200">{contacts.map(c => <li key={`${c.kind}-${c.value}-${c.account}`}>{c.kind === "email" ? "@" : "☎"} <span className="break-all">{c.value}</span> <span className="text-slate-400">— {c.account}</span></li>)}</ul></div> : null}
    {accounts.length ? <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[520px] text-left text-xs">
      <thead className="text-slate-400"><tr><th className="py-2 pr-3 font-medium">Akun</th><th className="py-2 pr-3 font-medium">Keterkaitan</th><th className="py-2 font-medium">Metadata</th></tr></thead>
      <tbody>{accounts.slice(0, 40).map(a => { const info = a.userScanner!; const badge = CONFIDENCE_BADGE[info.confidence ?? "candidate"]!;
        return <tr key={a.id} className="border-t border-slate-800 align-top text-slate-200">
          <td className="py-2 pr-3"><a href={a.url} target="_blank" rel="noopener noreferrer" className="text-sky-300 underline">{info.site}</a> <span className="text-slate-400">{info.username}</span></td>
          <td className="py-2 pr-3"><span className={`rounded-full border px-2 py-0.5 ${badge.className}`}>{info.confidence ? badge.text : "Handle sama"}</span>{info.pivotSource ? <span className="mt-1 block text-slate-500">{info.pivotSource}</span> : null}</td>
          <td className="py-2 text-slate-400">{Object.entries(info.metadata).filter(([k]) => !["bio", "links", "verified_accounts"].includes(k)).slice(0, 5).map(([k, v]) => `${k}: ${v}`).join(" · ") || "—"}</td></tr>; })}</tbody></table></div> : null}
    <p className="mt-3 text-xs text-slate-500">Terkonfirmasi = profil target sendiri menautkan akun (tautan terverifikasi platform/handle). Bertentangan = metadata berbeda dari akun terkonfirmasi. Dipakai pada skor indikasi akun valid (faktor lintas platform & jejak registrasi).</p>
  </section>;
}
