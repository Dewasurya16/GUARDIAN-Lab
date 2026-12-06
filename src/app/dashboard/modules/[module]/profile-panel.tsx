"use client";

import React, { useMemo, useState } from "react";
import { KIND_LABEL, PROFILE_REPORT_STORAGE_KEY, buildIdentityProfile, type ProfileTally } from "@/features/identity-osint/profile";
import { hasBotRiskEvidence } from "@/features/identity-osint/trust-score";
import type { IdentityReport } from "@/features/identity-osint/types";

const TONE: Record<"good" | "warning" | "critical" | "neutral", { glyph: string; className: string }> = {
  good: { glyph: "✓", className: "text-teal-300" }, warning: { glyph: "!", className: "text-amber-300" },
  critical: { glyph: "✕", className: "text-red-300" }, neutral: { glyph: "•", className: "text-slate-400" },
};

const CONFIDENCE_CLASS: Record<"tinggi" | "sedang" | "rendah", string> = {
  tinggi: "bg-emerald-400/20 text-emerald-200", sedang: "bg-amber-400/20 text-amber-200", rendah: "bg-slate-500/30 text-slate-300",
};
const SIGNAL_ROLE: Record<"city" | "country" | "timezone" | "gps", string> = { city: "Kota", country: "Negara", timezone: "Zona waktu", gps: "Koordinat bisnis" };
const SIGNAL_STRENGTH: Record<"strong" | "medium" | "weak", { label: string; className: string }> = {
  strong: { label: "kuat", className: "text-emerald-200" }, medium: { label: "sedang", className: "text-amber-200" }, weak: { label: "lemah", className: "text-slate-400" },
};

function Tally({ label, items, empty }: { label: string; items: ProfileTally[]; empty: string }) {
  return <div className="rounded-lg border border-slate-800 bg-[#060b16] p-3"><dt className="text-xs text-slate-400">{label}</dt>
    <dd className="mt-1 break-words text-sm text-white">{items.length ? <>{items.slice(0, 3).map(i => `${i.value}${i.count > 1 ? ` (${i.count}×)` : ""}`).join(", ")}{items.length > 3 ? <span className="text-slate-400"> +{items.length - 3} lainnya</span> : null}</> : <span className="text-slate-500">{empty}</span>}</dd></div>;
}

/** Profile of the target built from the graph, with the hand-over to the printable PDF report. */
export function ProfilePanel({ report }: { report: IdentityReport }) {
  const profile = useMemo(() => buildIdentityProfile(report, { includeRiskIndices: report.kind !== "username" }), [report]);
  const [error, setError] = useState<string | null>(null);
  const botRiskKnown = hasBotRiskEvidence(profile.trust);
  function openReport() {
    setError(null);
    // The report stays in this browser: sessionStorage is copied to the tab opened from here.
    try { window.sessionStorage.setItem(PROFILE_REPORT_STORAGE_KEY, JSON.stringify(report)); }
    catch { setError("Laporan terlalu besar untuk disiapkan di browser ini. Kurangi perluasan graph lalu coba lagi."); return; }
    if (!window.open("/report/identity", "_blank")) setError("Tab laporan diblokir browser. Izinkan pop-up untuk situs ini lalu coba lagi.");
  }
  return <section className="rounded-2xl border border-sky-400/30 bg-sky-400/5 p-4 sm:p-5" aria-label="Ringkasan hasil">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <h2 className="break-words text-lg font-bold text-white">{KIND_LABEL[profile.kind]}: {profile.target}</h2>
        <p className="mt-2 text-sm text-slate-300">
          {profile.accountStats.total} akun ditemukan ({profile.accountStats.corroborated} dikuatkan sumber) · {profile.emails.length} email · {profile.phones.length} nomor
          {profile.places.length ? ` · ${profile.places.length} listing bisnis Google Maps` : null}
        </p>
        {profile.location?.candidate ? <p className="mt-1 text-sm text-slate-300">
          <span aria-hidden="true">📍</span>{" "}<span className="font-semibold text-white">{profile.location.candidate}</span>{" "}
          <span className="text-xs text-slate-400">(lokasi estimasi · kepercayaan {profile.location.confidence})</span>
        </p> : null}
        {profile.trust ? <p className="mt-1 text-xs text-slate-300">
          {profile.trust.verdict === "valid" ? "Indikasi akun valid" : profile.trust.label}
          {profile.trust.score != null ? ` · Skor verifikasi ${profile.trust.score}/100` : null}
          {profile.risks ? ` · Risiko scam ${profile.risks.scam.level} · Risiko bot ${botRiskKnown ? profile.risks.bot.level : "belum dapat dinilai"}` : null}
        </p> : null}
      </div>
      <button type="button" onClick={openReport} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-sky-400 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-sky-300 focus:outline-2 focus:outline-offset-2 focus:outline-sky-300">Buat laporan PDF ↗</button>
    </div>
    {error ? <p role="alert" className="mt-3 text-sm text-red-300">{error}</p> : null}
    <details className="mt-4 border-t border-sky-400/20 pt-3">
      <summary className="cursor-pointer text-sm font-semibold text-sky-200">Rincian profil dan rekomendasi</summary>
      {profile.location ? (
        <div className="mt-4 rounded-lg border border-emerald-400/30 bg-emerald-400/5 p-3">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-xs font-semibold text-emerald-200">Lokasi estimasi (inferensi dari sinyal, bukan fakta)</dt>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${CONFIDENCE_CLASS[profile.location.confidence]}`}>{profile.location.confidence}</span>
          </div>
          <dd className="mt-1 text-sm font-semibold text-white">{profile.location.candidate ?? "Belum dapat disimpulkan"}</dd>
          {profile.location.evidence.length ? <ul className="mt-2 space-y-0.5 text-[11px] leading-relaxed text-slate-300">{profile.location.evidence.map((e, i) => <li key={i}>• {e}</li>)}</ul> : null}
          {profile.location.signals.length ? <details className="mt-2">
            <summary className="cursor-pointer text-[11px] font-semibold text-emerald-200">Sinyal lokasi per sumber ({profile.location.signals.length})</summary>
            <ul className="mt-1 space-y-0.5 text-[11px] leading-relaxed text-slate-300">{profile.location.signals.slice(0, 20).map((s, i) =>
              <li key={i}><span className="text-slate-400">{SIGNAL_ROLE[s.role]}</span> {s.value}{s.count ? ` (${s.count} ${/video/i.test(s.source) ? "video" : "posting"})` : ""} · {s.source} · <span className={SIGNAL_STRENGTH[s.strength].className}>{SIGNAL_STRENGTH[s.strength].label}</span></li>)}</ul>
          </details> : null}
        </div>
      ) : null}
      <dl className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <Tally label="Nama pada profil" items={profile.names} empty="Tidak ada nama yang dipublikasikan" />
        <Tally label="Username" items={profile.usernames} empty="Tidak ada" />
        <Tally label="Lokasi yang dicantumkan" items={profile.locations} empty="Tidak ada" />
        <Tally label="Organisasi / bisnis" items={profile.organizations} empty="Tidak ada" />
        <Tally label="Email" items={profile.emails.map(e => ({ value: e.value, count: 1, sources: [e.source] }))} empty="Tidak ada" />
        <Tally label="Nomor telepon" items={profile.phones.map(p => ({ value: p.value, count: 1, sources: [p.source] }))} empty="Tidak ada" />
      </dl>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div><h3 className="text-sm font-semibold text-white">Temuan utama</h3>
          {profile.findings.length ? <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-slate-300">{profile.findings.slice(0, 7).map((f, i) => <li key={i} className="flex gap-2"><span aria-hidden="true" className={`font-bold ${TONE[f.tone].className}`}>{TONE[f.tone].glyph}</span><span>{f.text}</span></li>)}</ul> : <p className="mt-2 text-xs text-slate-400">Belum ada temuan.</p>}</div>
        <div><h3 className="text-sm font-semibold text-white">Rekomendasi</h3>
          {profile.recommendations.length ? <ol className="mt-2 list-inside list-decimal space-y-1.5 text-xs leading-relaxed text-slate-300">{profile.recommendations.map(r => <li key={r}>{r}</li>)}</ol> : <p className="mt-2 text-xs text-slate-400">Tidak ada rekomendasi khusus.</p>}</div>
      </div>
      <p className="mt-4 text-xs text-slate-400">Data dari akun yang hanya cocok pada username bisa milik orang lain. Laporan PDF dibuat di browser ini dan tidak dikirim ke server lain.</p>
    </details>
  </section>;
}
