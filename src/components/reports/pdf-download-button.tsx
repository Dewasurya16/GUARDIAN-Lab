"use client";

import { useState } from "react";
import { ButtonSpinner } from "@/components/ui/state-views";
import type { BuiltPdf } from "./email-report-button";

type Status = { tone: "ok" | "error"; text: string } | null;

const TONE = {
  // Same classes as EmailReportButton, so both hints read alike in the app and on the paper pages.
  app: { ok: "text-emerald-300", error: "text-rose-300" },
  paper: { ok: "pr-email-hint pr-email-ok", error: "pr-email-hint pr-email-error" },
} as const;

interface PdfDownloadButtonProps {
  /** Should import the builder lazily, so jsPDF only loads when someone asks for the file. */
  build: () => Promise<BuiltPdf & { doc: { save(fileName: string): unknown } }>;
  className: string;
  label?: string;
  variant?: keyof typeof TONE;
}

/** Saves the module's official GUARDIANS PDF, the same file the email button attaches. */
export function PdfDownloadButton({ build, className, label = "Unduh PDF", variant = "app" }: PdfDownloadButtonProps) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  async function download() {
    setBusy(true);
    setStatus(null);
    try {
      const { doc, fileName } = await build();
      doc.save(fileName);
      setStatus({ tone: "ok", text: "Laporan PDF diunduh." });
    } catch {
      setStatus({ tone: "error", text: "Laporan PDF gagal dibuat. Coba lagi." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <button type="button" onClick={() => void download()} disabled={busy} aria-busy={busy} className={className}>
        {busy ? (
          <>
            <ButtonSpinner />
            Menyiapkan PDF...
          </>
        ) : (
          label
        )}
      </button>
      {status ? (
        <p role={status.tone === "error" ? "alert" : "status"} className={`text-xs ${TONE[variant][status.tone]}`}>
          {status.text}
        </p>
      ) : null}
    </div>
  );
}
