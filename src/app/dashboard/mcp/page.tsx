"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

interface TokenView { id: string; name: string; prefix: string; role: string; scopes: ("read" | "run" | "paid")[]; createdAt: string; expiresAt: string; lastUsedAt: string | null; revokedAt: string | null }
const SCOPES = [
  { id: "read", label: "Baca", hint: "insiden, persetujuan, status proses, katalog" },
  { id: "run", label: "Jalankan pasif", hint: "OSINT, phishing, hash malware, web security pasif, OS hardening" },
  { id: "paid", label: "Penyedia berbayar", hint: "metrik Instagram/X + Bot Detector Instagram (kredit Apify)" },
] as const;
const date = (v: string | null) => (v ? new Date(v).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }) : "—");

export default function McpAccessPage() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [tokens, setTokens] = useState<TokenView[]>([]);
  const [name, setName] = useState("Claude Code");
  const [scopes, setScopes] = useState<Set<string>>(new Set(["read", "run"]));
  const [days, setDays] = useState(30);
  const [created, setCreated] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [origin, setOrigin] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/mcp/tokens", { cache: "no-store" });
      const body = await r.json() as { enabled?: boolean; tokens?: TokenView[]; error?: string };
      if (!r.ok) throw new Error(body.error);
      setEnabled(!!body.enabled); setTokens(body.tokens ?? []);
    } catch (e) { setMessage(e instanceof Error && e.message ? e.message : "Daftar token tidak dapat dimuat."); }
  }, []);
  useEffect(() => { setOrigin(window.location.origin); void load(); }, [load]);

  async function create(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage(""); setCreated(null);
    try {
      const r = await fetch("/api/mcp/tokens", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, scopes: [...scopes], days }) });
      const body = await r.json() as { token?: string; error?: string };
      if (!r.ok || !body.token) throw new Error(body.error ?? "Token gagal dibuat.");
      setCreated(body.token); await load();
    } catch (e) { setMessage(e instanceof Error ? e.message : "Token gagal dibuat."); } finally { setBusy(false); }
  }
  async function revoke(id: string) {
    setBusy(true); setMessage("");
    try { await fetch(`/api/mcp/tokens?id=${encodeURIComponent(id)}`, { method: "DELETE" }); await load(); setMessage("Token dicabut."); }
    finally { setBusy(false); }
  }
  const command = created ? `claude mcp add --transport http guardian-lab ${origin}/api/mcp --header "Authorization: Bearer ${created}"` : "";

  return <section className="mx-auto max-w-3xl space-y-5 rounded-2xl border border-slate-700 bg-slate-950 p-6 text-slate-100">
    <header className="space-y-2">
      <p className="font-mono-data text-xs tracking-widest text-teal-300 uppercase">GUARDIAN MCP Server</p>
      <h1 className="text-2xl font-bold">Akses MCP</h1>
      <p className="text-sm text-slate-300">Seluruh modul GUARDIAN Lab tersedia sebagai tool Model Context Protocol. Asisten suara Nara memakainya langsung di aplikasi. Token di halaman ini untuk klien MCP lain (mis. Claude Code) melalui <code className="text-teal-200">/api/mcp</code>.</p>
      <p className="text-xs text-slate-400">Keputusan persetujuan HITL, penghapusan, logout, dan pemindaian aktif tidak pernah tersedia lewat MCP maupun suara. Setiap pemanggilan tool dicatat di Log Audit.</p>
    </header>

    {enabled === false ? <p className="rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-sm text-amber-100">Akses MCP eksternal nonaktif. Atur <code>ASSISTANT_MCP_ENABLED=true</code> di <code>.env.local</code> untuk mengaktifkan. Nara tetap memakai MCP server secara internal.</p> : null}

    <form onSubmit={create} className="space-y-4 rounded-xl border border-teal-700 p-4">
      <h2 className="text-lg font-semibold">Buat token</h2>
      <label className="block text-sm">Nama klien<input value={name} onChange={e => setName(e.target.value)} maxLength={60} required className="mt-1 min-h-11 w-full rounded-xl border border-slate-700 bg-[#0b1220] px-3 text-white" /></label>
      <fieldset className="space-y-2"><legend className="text-sm">Izin</legend>
        {SCOPES.map(s => <label key={s.id} className="flex min-h-10 items-start gap-3 text-sm">
          <input type="checkbox" checked={scopes.has(s.id)} onChange={e => setScopes(prev => { const next = new Set(prev); if (e.target.checked) next.add(s.id); else next.delete(s.id); return next; })} className="mt-1 accent-teal-400" />
          <span>{s.label}<span className="block text-xs text-slate-400">{s.hint}</span></span></label>)}
      </fieldset>
      <label className="block text-sm">Berlaku (hari, maks. 90)<input type="number" min={1} max={90} value={days} onChange={e => setDays(Number(e.target.value))} className="mt-1 min-h-11 w-32 rounded-xl border border-slate-700 bg-[#0b1220] px-3 text-white" /></label>
      <button type="submit" disabled={busy || !enabled || !scopes.size} className="inline-flex min-h-11 items-center rounded-xl bg-teal-400 px-5 text-sm font-bold text-slate-950 hover:bg-teal-300 disabled:opacity-50">Buat token</button>
    </form>

    {created ? <div className="space-y-2 rounded-xl border border-amber-400/50 bg-amber-400/5 p-4 text-sm">
      <p className="font-semibold text-amber-100">Salin token sekarang. Token tidak ditampilkan lagi.</p>
      <code className="block break-all rounded-lg bg-[#060b16] p-3 text-xs text-teal-100">{created}</code>
      <p className="text-xs text-slate-300">Tambahkan ke Claude Code:</p>
      <code className="block break-all rounded-lg bg-[#060b16] p-3 text-xs text-slate-200">{command}</code>
      <button type="button" onClick={() => void navigator.clipboard?.writeText(command)} className="min-h-10 rounded-xl border border-slate-600 px-3 text-xs hover:border-teal-400">Salin perintah</button>
    </div> : null}

    {message ? <p role="status" className="text-sm text-amber-200">{message}</p> : null}

    <div className="space-y-2">
      <h2 className="text-lg font-semibold">Token Anda</h2>
      {tokens.length ? <ul className="space-y-2">{tokens.map(t => {
        const expired = Date.parse(t.expiresAt) <= Date.now();
        return <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0b1220] p-3 text-sm">
          <div><p className="font-semibold">{t.name} <span className="font-mono-data text-xs text-slate-400">{t.prefix}…</span></p>
            <p className="text-xs text-slate-400">Izin: {t.scopes.join(", ")} · berlaku s.d. {date(t.expiresAt)} · terakhir dipakai {date(t.lastUsedAt)}</p></div>
          {t.revokedAt ? <span className="text-xs text-slate-500">dicabut {date(t.revokedAt)}</span> : expired ? <span className="text-xs text-slate-500">kedaluwarsa</span>
            : <button type="button" data-assistant="off" onClick={() => void revoke(t.id)} disabled={busy} className="min-h-10 rounded-xl border border-rose-400/50 px-3 text-xs text-rose-200 hover:bg-rose-400/10">Cabut</button>}
        </li>; })}</ul> : <p className="text-sm text-slate-400">Belum ada token.</p>}
    </div>
  </section>;
}
