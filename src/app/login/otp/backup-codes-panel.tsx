"use client";

import React, { useId, useState } from "react";
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "../auth-ui";

interface BackupCodesPanelProps {
  codes: string[];
  /** Names where the button goes, e.g. "Lanjut ke Dashboard". */
  continueLabel: string;
  onDone: () => void;
}

const STAMP = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });

export function backupCodesText(codes: string[], createdAt: Date): string {
  return [
    "Kode cadangan GUARDIANS",
    `Dibuat: ${STAMP.format(createdAt)} WIB`,
    "Setiap kode hanya berlaku sekali. Membuat set baru membatalkan semua kode di bawah.",
    "",
    ...codes.map((code, index) => `${String(index + 1).padStart(2, " ")}. ${code}`),
    "",
  ].join("\n");
}

/** Shown once, right after the codes are made: the server keeps only their hashes. */
export function BackupCodesPanel({ codes, continueLabel, onDone }: BackupCodesPanelProps) {
  const [saved, setSaved] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const checkboxId = useId();
  const headingId = useId();

  async function copyAll() {
    try {
      await navigator.clipboard.writeText(backupCodesText(codes, new Date()));
      setNotice({ tone: "ok", text: "Semua kode tersalin. Tempel di pengelola sandi Anda." });
    } catch {
      setNotice({ tone: "error", text: "Browser menolak akses clipboard. Pakai tombol Unduh .txt." });
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([backupCodesText(codes, new Date())], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "guardians-kode-cadangan.txt";
    link.click();
    URL.revokeObjectURL(url);
    setNotice({ tone: "ok", text: "File guardians-kode-cadangan.txt diunduh. Simpan di tempat aman, bukan di HP authenticator." });
  }

  return (
    <section aria-labelledby={headingId} className="auth-field space-y-4">
      <div className="space-y-1.5">
        <h2 id={headingId} className="text-lg font-bold text-ink [text-wrap:balance]">
          Simpan {codes.length} kode cadangan ini
        </h2>
        <p className="text-sm text-stone [text-wrap:pretty]">
          Pakai satu kode untuk masuk saat HP authenticator hilang atau rusak. Setiap kode hanya berlaku sekali, dan daftar ini tidak
          akan ditampilkan lagi.
        </p>
      </div>

      <ol className="grid grid-cols-1 gap-2 rounded-lg border border-hairline bg-canvas p-3 min-[380px]:grid-cols-2">
        {codes.map((code, index) => (
          <li key={code} className="flex items-baseline gap-2 font-mono-data text-sm tracking-wider text-ink">
            <span aria-hidden="true" className="w-5 text-right text-xs text-stone">
              {index + 1}.
            </span>
            <span className="select-all">{code}</span>
          </li>
        ))}
      </ol>

      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="button" onClick={() => void copyAll()} className={SECONDARY_BUTTON}>
          Salin Semua Kode
        </button>
        <button type="button" onClick={download} className={SECONDARY_BUTTON}>
          Unduh .txt
        </button>
      </div>

      <p role="status" aria-live="polite" className="min-h-5 text-sm [text-wrap:pretty]">
        {notice ? (
          <span className={notice.tone === "ok" ? "text-[var(--status-safe-text)]" : "text-[var(--status-danger-text)]"}>{notice.text}</span>
        ) : null}
      </p>

      <label htmlFor={checkboxId} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-hairline px-3 py-2 text-sm text-ink">
        <input
          id={checkboxId}
          type="checkbox"
          checked={saved}
          onChange={(event) => setSaved(event.target.checked)}
          className="h-5 w-5 shrink-0 accent-terracotta"
        />
        Saya sudah menyimpan kode ini di tempat aman
      </label>

      <button type="button" onClick={onDone} disabled={!saved} className={PRIMARY_BUTTON}>
        {continueLabel}
      </button>
    </section>
  );
}
