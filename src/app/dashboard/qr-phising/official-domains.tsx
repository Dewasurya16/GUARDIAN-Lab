"use client";

import { useState, type FormEvent } from "react";
import { INPUT, SECONDARY_BUTTON } from "@/app/dashboard/qr-phising/ui";
import { ButtonSpinner } from "@/components/ui/state-views";
import { checkDomain } from "@/features/qr-phishing/lookalike";
import type { OfficialDomainList } from "@/features/qr-phishing/use-official-domains";

export function OfficialDomains({ official, urls }: { official: OfficialDomainList; urls: string[] }) {
  const { mode, domains, unshared, problem, loadFailed, busy, add, remove, shareLocal, reload } = official;
  const [draft, setDraft] = useState("");
  const names = domains.map((entry) => entry.domain);
  const checks = urls.map((url) => checkDomain(url, names));
  // An imitation anywhere along the way outranks a genuine starting address.
  const result = checks.find((check) => check?.status === "imitation") ?? checks[checks.length - 1] ?? null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await add(draft)) setDraft("");
  }

  return (
    <div className="space-y-3">
      <h3 className="text-sm font-bold text-white">Deteksi domain tiruan</h3>
      {mode === "loading" ? (
        <p role="status" className="flex items-center gap-2 text-xs text-slate-400">
          <ButtonSpinner /> Memuat daftar domain resmi...
        </p>
      ) : domains.length === 0 ? (
        <p className="text-xs text-slate-400">
          Belum ada domain resmi. Tambahkan domain instansi, bank, atau layanan yang sering ditiru.
        </p>
      ) : null}
      {result?.status === "imitation" ? (
        <p role="alert" className="rounded-lg border border-rose-500/50 bg-rose-950/60 p-3 text-sm text-rose-100">
          <strong>Diduga meniru {result.official}.</strong> {result.reason}
        </p>
      ) : null}
      {result?.status === "official" ? (
        <p role="status" className="rounded-lg border border-emerald-500/50 bg-emerald-950/60 p-3 text-sm text-emerald-100">
          Domain ada di daftar resmi ({result.official}).
        </p>
      ) : null}
      {result?.status === "unlisted" ? (
        <p role="status" className="rounded-lg border border-slate-700 bg-slate-900 p-3 text-xs text-slate-200">
          Tidak ada di daftar resmi dan tidak terlihat mirip. Ini bukan jaminan aman.
        </p>
      ) : null}

      <details>
        <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 text-sm font-semibold text-slate-100 hover:border-sky-400/60 focus-visible:outline-2 focus-visible:outline-sky-300">
          Kelola daftar domain resmi ({domains.length})
          <span aria-hidden="true">▾</span>
        </summary>
        <form onSubmit={(event) => void submit(event)} className="mt-2 flex flex-wrap gap-2">
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            aria-label="Domain resmi baru"
            placeholder="instansi.go.id"
            className={`${INPUT} min-w-0 flex-1 basis-48`}
          />
          <button type="submit" disabled={!draft.trim() || busy || mode === "loading"} className={SECONDARY_BUTTON}>
            {busy ? <ButtonSpinner /> : null}
            Tambah Domain
          </button>
        </form>
        {problem ? (
          <p role="alert" className="mt-2 text-xs text-amber-200">
            {problem}
          </p>
        ) : null}
        <ul className="mt-2 flex flex-wrap gap-2">
          {domains.map((entry) => (
            <li key={entry.domain}>
              {entry.canRemove ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void remove(entry.domain)}
                  aria-label={`Hapus ${entry.domain}`}
                  className={SECONDARY_BUTTON}
                >
                  <span className="font-mono-data break-all">{entry.domain}</span>
                  <span aria-hidden="true" className="ml-2 text-rose-300">
                    ×
                  </span>
                </button>
              ) : (
                <span className="font-mono-data flex min-h-11 items-center rounded-lg border border-slate-800 px-4 text-sm break-all text-slate-300">
                  {entry.domain}
                </span>
              )}
            </li>
          ))}
        </ul>
        {unshared.length > 0 ? (
          <button type="button" disabled={busy} onClick={() => void shareLocal()} className={`${SECONDARY_BUTTON} mt-2`}>
            Bagikan {unshared.length} domain dari browser ini ke tim
          </button>
        ) : null}
        {loadFailed ? (
          <button type="button" onClick={() => void reload()} className={`${SECONDARY_BUTTON} mt-2`}>
            Muat Ulang Daftar Tim
          </button>
        ) : null}
        {mode !== "loading" ? (
          <p className="mt-2 text-xs text-slate-400">
            {mode === "team"
              ? "Daftar dipakai bersama seluruh tim."
              : "Daftar tim belum tersedia, jadi disimpan di browser ini saja."}
          </p>
        ) : null}
      </details>
    </div>
  );
}
