"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ButtonSpinner } from "@/components/ui/state-views";
import { REPORT_KIND_POLICY, type EmailableReportKind, type ReportFormat } from "@/lib/email/report-request";
import { buildHtmlSnapshot, bytesToBase64, safeReportFileName } from "./html-snapshot";

export interface ReportAttachment {
  format: ReportFormat;
  fileName: string;
  contentBase64: string;
}

export type ReportSource = () => Promise<ReportAttachment>;

export interface BuiltPdf {
  doc: { output(type: "arraybuffer"): ArrayBuffer };
  fileName: string;
}

/** For jsPDF reports: `build` should import the builder lazily so jsPDF only loads when needed. */
export function pdfSource(build: () => Promise<BuiltPdf>): ReportSource {
  return async () => {
    const { doc, fileName } = await build();
    return {
      format: "pdf",
      fileName: safeReportFileName(fileName.replace(/\.pdf$/i, ""), "pdf"),
      contentBase64: bytesToBase64(new Uint8Array(doc.output("arraybuffer"))),
    };
  };
}

/** For reports printed by the browser: snapshots the rendered element as a static HTML file. */
export function htmlSource(getElement: () => HTMLElement | null, title: string | (() => string)): ReportSource {
  return async () => {
    const element = getElement();
    if (!element) throw new Error("Report element is not on the page");
    const resolvedTitle = typeof title === "function" ? title() : title;
    const html = await buildHtmlSnapshot(element, resolvedTitle);
    return {
      format: "html",
      fileName: safeReportFileName(resolvedTitle, "html"),
      contentBase64: bytesToBase64(new TextEncoder().encode(html)),
    };
  };
}

type Status = { tone: "ok" | "error"; text: string } | null;

const HINT_TONE = {
  // globals.css remaps these utilities per theme, so they keep AA contrast in light mode too.
  app: { idle: "text-stone", ok: "text-emerald-300", error: "text-rose-300" },
  paper: { idle: "pr-email-hint", ok: "pr-email-hint pr-email-ok", error: "pr-email-hint pr-email-error" },
} as const;

interface EmailReportButtonProps {
  kind: EmailableReportKind;
  source: ReportSource;
  className: string;
  /** Classes for the confirm step's secondary button. Defaults to `className`. */
  secondaryClassName?: string;
  label?: string;
  variant?: keyof typeof HINT_TONE;
  /** `"stacked"` places the disclosure hint below the button; `"inline"` aligns it beside the button on wide toolbars. */
  layout?: "stacked" | "inline";
}

/** Sends a report the analyst is looking at to their own account address, never to a typed address. */
export function EmailReportButton({
  kind,
  source,
  className,
  secondaryClassName,
  label,
  variant = "app",
  layout = "stacked",
}: EmailReportButtonProps) {
  const policy = REPORT_KIND_POLICY[kind];
  const [sending, setSending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const hintId = useId();
  const confirmRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (confirming) confirmRef.current?.focus();
  }, [confirming]);

  function cancel() {
    setConfirming(false);
    triggerRef.current?.focus();
  }

  async function send() {
    setConfirming(false);
    setSending(true);
    setStatus(null);
    try {
      const attachment = await source();
      const response = await fetch("/api/email/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, ...attachment, confirmedSensitive: policy.sensitive }),
      });
      const body = (await response.json().catch(() => ({}))) as { data?: { to?: string }; error?: { message?: string } };
      if (!response.ok) {
        setStatus({ tone: "error", text: body.error?.message ?? "Laporan gagal dikirim ke email. Coba lagi." });
        return;
      }
      setStatus({ tone: "ok", text: `Laporan terkirim ke ${body.data?.to ?? "email Anda"}.` });
    } catch {
      setStatus({ tone: "error", text: "Laporan gagal disiapkan atau dikirim. Periksa koneksi lalu coba lagi." });
    } finally {
      setSending(false);
    }
  }

  const tones = HINT_TONE[variant];
  const idleHint = policy.sensitive
    ? "Memuat data internal. Dikirim lewat layanan email eksternal (Resend) ke alamat akun Anda setelah Anda konfirmasi."
    : "Dikirim lewat layanan email eksternal (Resend) ke alamat akun Anda.";

  if (confirming) {
    return (
      <div
        role="group"
        aria-labelledby={`${hintId}-confirm`}
        className="flex max-w-xs flex-col items-start gap-2"
        onKeyDown={(event) => {
          if (event.key === "Escape") cancel();
        }}
      >
        <p id={`${hintId}-confirm`} className={`text-xs ${tones.idle}`}>
          Laporan {policy.label} memuat data internal dan akan melewati layanan email eksternal. Kirim ke alamat akun Anda?
        </p>
        <div className="flex flex-wrap gap-2">
          <button ref={confirmRef} type="button" onClick={() => void send()} className={className}>
            Ya, kirim
          </button>
          <button type="button" onClick={cancel} className={secondaryClassName ?? className}>
            Batal
          </button>
        </div>
      </div>
    );
  }

  if (layout === "inline") {
    return (
      <div className="flex flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:gap-3 xl:flex-row-reverse">
        <button
          ref={triggerRef}
          type="button"
          onClick={() => (policy.sensitive ? setConfirming(true) : void send())}
          disabled={sending}
          aria-describedby={hintId}
          className={`shrink-0 ${className}`}
        >
          {sending ? <ButtonSpinner /> : null}
          <span>{sending ? "Mengirim..." : label ?? "Kirim ke Email Saya"}</span>
        </button>
        <p
          id={hintId}
          aria-live="polite"
          className={`max-w-[15.5rem] text-[11px] leading-snug xl:text-right ${status ? tones[status.tone] : tones.idle}`}
        >
          {status?.text ?? idleHint}
        </p>
      </div>
    );
  }

  return (
    <div className="flex max-w-xs flex-col items-start gap-1">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => (policy.sensitive ? setConfirming(true) : void send())}
        disabled={sending}
        aria-describedby={hintId}
        className={className}
      >
        {sending ? <ButtonSpinner /> : null}
        <span>{sending ? "Mengirim..." : label ?? "Kirim ke Email Saya"}</span>
      </button>
      <p id={hintId} aria-live="polite" className={`text-xs ${status ? tones[status.tone] : tones.idle}`}>
        {status?.text ?? idleHint}
      </p>
    </div>
  );
}
