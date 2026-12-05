"use client";

import { useMemo, useState, type FormEvent } from "react";
import { PrefillNotice, useAssistantPrefill } from "@/features/assistant/use-prefill";
import { ButtonSpinner, ErrorStatePanel, LoadingSkeletonRows } from "@/components/ui/state-views";
import { reportForPrint } from "@/features/data-breach/report-view";
import {
  BREACH_REPORT_STORAGE_KEY, DATA_TYPE_LABEL, SEVERITIES, SEVERITY_LABEL, SOURCE_LABEL, STATUS_LABEL,
  type BreachFinding, type BreachReport, type BreachSearchMode, type Severity,
} from "@/features/data-breach/types";

const PAGE_SIZE = 50;
/** Severity never relies on colour alone: each level has a glyph and a word. */
const SEVERITY_STYLE: Record<Severity, { glyph: string; badge: string; card: string }> = {
  kritis: { glyph: "✕", badge: "border-red-400/60 bg-red-950/70 text-red-200", card: "border-red-500/40" },
  tinggi: { glyph: "◆", badge: "border-orange-400/60 bg-orange-950/60 text-orange-200", card: "border-orange-500/40" },
  sedang: { glyph: "!", badge: "border-amber-400/60 bg-amber-950/60 text-amber-200", card: "border-amber-500/40" },
  rendah: { glyph: "i", badge: "border-slate-500/60 bg-slate-900 text-slate-200", card: "border-slate-600/60" },
};

function SeverityBadge({ severity }: { severity: Severity }) {
  const style = SEVERITY_STYLE[severity];
  return <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold ${style.badge}`}>
    <span aria-hidden="true">{style.glyph}</span>{SEVERITY_LABEL[severity]}
  </span>;
}

function PasswordCell({ finding }: { finding: BreachFinding }) {
  if (finding.password) return <div>
    <span className="font-mono-data text-slate-100">{finding.password.masked}</span>
    <span className="block text-xs text-slate-400">{finding.password.length} karakter
      {finding.password.sharedWith ? ` · sama dengan ${finding.password.sharedWith} akun lain` : ""}</span>
  </div>;
  if (finding.hashTypes.length) return <span className="text-xs text-slate-300">Hash {finding.hashTypes.join(", ").toUpperCase()}</span>;
  return <span className="text-xs text-slate-500">—</span>;
}

export function DataBreachWorkspace({ domains, keySet, isAdmin }: { domains: string[]; keySet: boolean; isAdmin: boolean }) {
  const [domain, setDomain] = useState(domains[0] ?? "");
  const [mode, setMode] = useState<BreachSearchMode>(keySet && (isAdmin || domains.length) ? "osintcat" : "lunar");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<BreachReport | null>(null);
  const [severity, setSeverity] = useState<Severity | "semua">("semua");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [reportError, setReportError] = useState<string | null>(null);
  const prefilled = useAssistantPrefill(params => { if (params.get("domain")) setDomain(params.get("domain")!); });
  const requiresListedDomain = mode === "osintcat" && !isAdmin;
  const configured = (!requiresListedDomain || domains.length > 0) && (mode === "lunar" || keySet);
  const aggregateOnly = report?.sources.some(source => source.id === "lunar_infostealer");

  async function search(body: { domain: string; demo?: boolean; mode?: BreachSearchMode }) {
    setError(null); setReportError(null); setLoading(true); setReport(null);
    try {
      const response = await fetch("/api/modules/data-breach", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const json = (await response.json()) as { data?: BreachReport; error?: { message?: string } };
      if (!response.ok || !json.data) throw new Error(json.error?.message ?? "Pencarian kebocoran data gagal.");
      setReport(json.data); setSeverity("semua"); setQuery(""); setPage(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi gangguan jaringan.");
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!configured || loading) return;
    if (!domain.trim()) { setError("Masukkan domain instansi, misalnya instansi.go.id."); return; }
    void search({ domain: domain.trim(), mode });
  }

  function openReport() {
    if (!report) return;
    setReportError(null);
    // The report stays in this browser: sessionStorage is copied to the tab opened from here. Only the printed
    // findings are handed over, so a large (capped) search still fits.
    try { window.sessionStorage.setItem(BREACH_REPORT_STORAGE_KEY, JSON.stringify(reportForPrint(report))); }
    catch { setReportError("Laporan terlalu besar untuk disiapkan di browser ini."); return; }
    void fetch("/api/modules/data-breach/export", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ reportId: report.id, domain: report.domain, demo: report.demo, counts: report.counts }) }).catch(() => undefined);
    if (!window.open("/report/data-breach", "_blank")) setReportError("Tab laporan diblokir browser. Izinkan pop-up untuk situs ini lalu coba lagi.");
  }

  const filtered = useMemo(() => {
    if (!report) return [];
    const q = query.trim().toLowerCase();
    return report.findings.filter(f => (severity === "semua" || f.severity === severity)
      && (!q || f.account.toLowerCase().includes(q) || (f.name ?? "").toLowerCase().includes(q)));
  }, [report, severity, query]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const shown = filtered.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);

  return (
    <div className="space-y-6">
      <PrefillNotice show={prefilled} />
      <div>
        <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-fuchsia-300 uppercase">
          Modul // Data Breach &amp; Kebocoran Kredensial
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">Data Breach</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-400">
          Cari indikasi kebocoran untuk domain instansi. Gunakan Lunar untuk ringkasan paparan infostealer gratis,
          atau OsintCat untuk temuan per akun dengan kata sandi tersamarkan.
        </p>
      </div>

      {!configured ? (
        <p role="status" className="rounded-xl border border-amber-500/40 bg-amber-950/50 px-4 py-3 text-sm text-amber-100">
          {requiresListedDomain && !domains.length
            ? <>Belum ada domain instansi yang diizinkan. Minta Admin SOC mengisi <code className="font-mono-data">BREACH_DOMAINS</code> di <code className="font-mono-data">.env.local</code>.</>
            : <>Kunci <code className="font-mono-data">OSINTCAT_API_KEY</code> belum diisi, jadi pencarian sungguhan belum bisa berjalan.</>}
          {" "}Data contoh tetap bisa dicoba.
        </p>
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-slate-800 bg-[#0b1220]/95 p-5 shadow-xl backdrop-blur-md sm:p-6">
        <div>
          <label htmlFor="breach-mode" className="block text-sm font-semibold text-slate-200">Sumber pencarian</label>
          <select id="breach-mode" value={mode} disabled={loading} onChange={e => setMode(e.target.value === "lunar" ? "lunar" : "osintcat")}
            className="mt-1.5 block min-h-11 w-full rounded-lg border border-slate-700 bg-[#060b16] px-3.5 py-2 text-sm text-white">
            <option value="lunar">Lunar — log infostealer (gratis)</option>
            <option value="osintcat" disabled={!keySet}>OsintCat — detail per akun{keySet ? "" : " (perlu kunci API)"}</option>
          </select>
          <p className="mt-1.5 text-xs text-slate-400">
            {mode === "lunar" ? "Lunar menerima nama domain dan mengembalikan jumlah kejadian 12 bulan terakhir, tanpa detail akun."
              : "Setiap pencarian memakai 2 lookup OsintCat."}
          </p>
        </div>
        <div>
          <label htmlFor="breach-domain" className="block text-sm font-semibold text-slate-200">Domain instansi</label>
          <input id="breach-domain" type="text" list="breach-domains" value={domain} onChange={e => setDomain(e.target.value)}
            placeholder="mis. instansi.go.id" autoComplete="off" spellCheck={false}
            className="font-mono-data mt-1.5 block min-h-11 w-full rounded-lg border border-slate-700 bg-[#060b16] px-3.5 py-2 text-sm text-white placeholder:text-slate-500" />
          <datalist id="breach-domains">{domains.map(d => <option key={d} value={d} />)}</datalist>
          <p className="mt-1.5 text-xs text-slate-400">
            {mode === "lunar"
              ? "Masukkan domain organisasi atau subdomainnya. Domain tidak harus terdaftar."
              : isAdmin
                ? "Sebagai Admin SOC, ketik domain instansi mana pun (bukan akhiran umum seperti go.id); pencarian di luar daftar dicatat di log audit."
                : `Hanya domain milik instansi${domains.length ? ` (${domains.join(", ")})` : ""} dan subdomainnya.`}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={loading || !configured} data-assistant-action="run" data-assistant-label="Cari kebocoran data domain"
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-fuchsia-500 px-5 py-2 text-sm font-bold text-white transition hover:bg-fuchsia-400 disabled:opacity-50">
            {loading ? <ButtonSpinner /> : null}Cari kebocoran
          </button>
          <button type="button" disabled={loading} onClick={() => void search({ domain: "", demo: true })}
            className="inline-flex min-h-11 items-center rounded-lg border border-slate-600 bg-slate-900 px-4 py-2 text-sm font-semibold text-slate-200 transition hover:border-fuchsia-400 disabled:opacity-50">
            Coba data contoh
          </button>
        </div>
      </form>

      {loading ? <LoadingSkeletonRows /> : null}
      {error ? <ErrorStatePanel title="Pencarian kebocoran gagal" message={error} /> : null}

      {report ? (
        <section data-assistant-private aria-label="Hasil Data Breach" className="space-y-5">
          {report.demo ? (
            <p className="rounded-xl border border-fuchsia-400/50 bg-fuchsia-950/40 px-4 py-2 text-sm font-semibold text-fuchsia-100">
              DATA CONTOH — semua akun dan angka di bawah ini fiktif ({report.domain}).
            </p>
          ) : null}

          <div className={`rounded-2xl border px-5 py-4 ${report.complete ? "border-teal-500/40 bg-teal-950/30" : "border-amber-500/50 bg-amber-950/40"}`}>
            <p className="text-xs font-semibold tracking-wider text-slate-400 uppercase">Kesimpulan · {report.domain} · {report.id}</p>
            <p className={`mt-1 text-base font-semibold ${report.complete ? "text-teal-100" : "text-amber-100"}`}>
              <span aria-hidden="true">{report.complete ? "✓ " : "! "}</span>{report.conclusion}
            </p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {report.sources.map(s => (
                <li key={s.id} title={s.message} className="rounded-full border border-slate-700 bg-[#060b16] px-3 py-1 text-xs text-slate-200">
                  {SOURCE_LABEL[s.id]}: <strong>{STATUS_LABEL[s.status]}</strong>
                  {s.id === "lunar_infostealer"
                    ? (s.status === "berhasil" || s.status === "tidak_ada_hasil") && ` · ${s.records} kejadian`
                    : s.records > 0 && ` · ${s.records} catatan`}
                  <span className="block text-[11px] text-slate-400">{s.message}</span>
                </li>
              ))}
            </ul>
            {report.capped ? <p className="mt-2 text-xs text-amber-200">Hasil dibatasi 5.000 catatan per sumber.</p> : null}
          </div>

          {!aggregateOnly && <div className="grid gap-3 sm:grid-cols-4">
            {SEVERITIES.map(s => (
              <div key={s} className={`rounded-xl border bg-[#0b1220]/95 px-4 py-3 ${SEVERITY_STYLE[s].card}`}>
                <SeverityBadge severity={s} />
                <p className="mt-2 text-2xl font-bold text-white tabular-nums">{report.counts[s]}</p>
                <p className="text-xs text-slate-400">akun</p>
              </div>
            ))}
          </div>}

          {report.generalActions.length ? (
            <div className="rounded-2xl border border-slate-800 bg-[#0b1220]/95 px-5 py-4">
              <h2 className="text-sm font-bold text-white">Tindakan umum</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-300">{report.generalActions.map(a => <li key={a}>{a}</li>)}</ul>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={openReport}
              className="inline-flex min-h-11 items-center rounded-lg bg-teal-400 px-5 py-2 text-sm font-bold text-slate-950 transition hover:bg-teal-300">
              Buat laporan PDF
            </button>
            {reportError ? <p role="alert" className="text-sm text-red-300">{reportError}</p> : null}
          </div>

          {report.findings.length ? (
            <div className="rounded-2xl border border-slate-800 bg-[#0b1220]/95 p-4 sm:p-5">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label htmlFor="breach-filter" className="block text-xs font-semibold text-slate-300">Tingkat bahaya</label>
                  <select id="breach-filter" value={severity} onChange={e => { setSeverity(e.target.value as Severity | "semua"); setPage(0); }}
                    className="mt-1 min-h-10 rounded-lg border border-slate-700 bg-[#060b16] px-3 text-sm text-white">
                    <option value="semua">Semua</option>
                    {SEVERITIES.map(s => <option key={s} value={s}>{SEVERITY_LABEL[s]}</option>)}
                  </select>
                </div>
                <div className="min-w-56 flex-1">
                  <label htmlFor="breach-search" className="block text-xs font-semibold text-slate-300">Cari akun</label>
                  <input id="breach-search" type="search" value={query} onChange={e => { setQuery(e.target.value); setPage(0); }}
                    className="mt-1 block min-h-10 w-full rounded-lg border border-slate-700 bg-[#060b16] px-3 text-sm text-white" />
                </div>
                <p className="text-xs text-slate-400">{filtered.length} dari {report.findings.length} akun</p>
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[960px] text-left text-sm">
                  <thead className="text-xs tracking-wider text-slate-400 uppercase">
                    <tr className="border-b border-slate-800">
                      <th className="py-2 pr-3">Akun</th><th className="py-2 pr-3">Bahaya</th><th className="py-2 pr-3">Data bocor</th>
                      <th className="py-2 pr-3">Kata sandi</th><th className="py-2 pr-3">Sistem / sumber</th><th className="py-2 pr-3">Terakhir</th>
                      <th className="py-2">Tindakan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map(f => (
                      <tr key={f.account} className="border-b border-slate-800/70 align-top">
                        <td className="py-2.5 pr-3">
                          <span className="font-mono-data break-all text-slate-100">{f.account}</span>
                          {f.name ? <span className="block text-xs text-slate-400">{f.name}</span> : null}
                          {f.phoneMasked ? <span className="font-mono-data block text-xs text-slate-500">{f.phoneMasked}</span> : null}
                        </td>
                        <td className="py-2.5 pr-3"><SeverityBadge severity={f.severity} /></td>
                        <td className="py-2.5 pr-3 text-xs text-slate-300">{f.dataTypes.map(t => DATA_TYPE_LABEL[t]).join(", ")}</td>
                        <td className="py-2.5 pr-3"><PasswordCell finding={f} /></td>
                        <td className="py-2.5 pr-3 text-xs text-slate-300">
                          {f.systems.map(s => <span key={s} className="font-mono-data block break-all text-slate-200">{s}</span>)}
                          {f.sources.join(", ")}
                        </td>
                        <td className="py-2.5 pr-3 text-xs whitespace-nowrap text-slate-300">{f.lastSeen ?? "—"}</td>
                        <td className="py-2.5 text-xs text-slate-300"><ul className="list-disc space-y-0.5 pl-4">{f.actions.map(a => <li key={a}>{a}</li>)}</ul></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {pages > 1 ? (
                <div className="mt-3 flex items-center gap-3 text-sm text-slate-300">
                  <button type="button" disabled={page === 0} onClick={() => setPage(p => p - 1)}
                    className="min-h-10 rounded-lg border border-slate-700 px-3 disabled:opacity-40">Sebelumnya</button>
                  <span>Halaman {page + 1} dari {pages}</span>
                  <button type="button" disabled={page >= pages - 1} onClick={() => setPage(p => p + 1)}
                    className="min-h-10 rounded-lg border border-slate-700 px-3 disabled:opacity-40">Berikutnya</button>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
