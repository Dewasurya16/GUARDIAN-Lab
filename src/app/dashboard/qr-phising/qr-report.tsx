"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import styles from "@/app/dashboard/qr-phising/qr.module.css";
import { CARD, PRIMARY_BUTTON, SECONDARY_BUTTON, VERDICT_STYLE } from "@/app/dashboard/qr-phising/ui";
import { ButtonSpinner } from "@/components/ui/state-views";
import { SOURCE_STATUS_TEXT, VERDICT_TEXT } from "@/features/qr-phishing/labels";
import type { QrLinkReport, QrSourceResult } from "@/features/qr-phishing/types";
import { EmailReportButton, pdfSource } from "@/components/reports/email-report-button";
import { buildQrOfficialPdf, downloadQrOfficialPdf } from "@/lib/reports/official-pdf";

const SOURCE_STYLE: Record<QrSourceResult["status"], string> = {
  flagged: "border-rose-500/50 text-rose-300",
  clean: "border-emerald-500/40 text-emerald-300",
  no_record: "border-slate-700 text-slate-300",
  error: "border-amber-500/50 text-amber-300",
  inactive: "border-slate-800 text-slate-400",
};

function summarize(report: QrLinkReport): string {
  const verdict = VERDICT_TEXT[report.verdict];
  return [
    `Hasil pemeriksaan QR GUARDIANS: ${verdict.label} (skor ${report.riskScore}/100)`,
    `Tautan di QR: ${report.inputUrl}`,
    `Tujuan akhir: ${report.finalUrl}`,
    ...report.findings.map((finding) => `- [${finding.severity}] ${finding.title}`),
    ...report.sources.map((source) => `${source.name}: ${SOURCE_STATUS_TEXT[source.status]}`),
    verdict.advice,
  ].join("\n");
}

/** Counts up alongside the ring; jumps straight to the value when motion is reduced. */
function useCountUp(target: number): number {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setValue(target);
      return;
    }
    let frame = 0;
    const started = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - started) / 900);
      setValue(Math.round(target * (1 - (1 - progress) ** 3)));
      if (progress < 1) frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [target]);
  return value;
}

function ScoreRing({ score, color }: { score: number; color: string }) {
  return (
    <div className="relative h-32 w-32 shrink-0">
      <svg viewBox="0 0 36 36" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="18" cy="18" r="15.9155" fill="none" stroke="#33415566" strokeWidth="3" />
        <circle
          cx="18"
          cy="18"
          r="15.9155"
          fill="none"
          stroke={color}
          strokeWidth="3"
          strokeLinecap="round"
          strokeDashoffset={100 - score}
          className={styles.ring}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-mono-data text-3xl font-bold text-white tabular-nums">{useCountUp(score)}</span>
        <span className="text-[11px] text-slate-400">risiko dari 100</span>
      </div>
    </div>
  );
}

export function QrReport({ report, savedNotice }: { report: QrLinkReport; savedNotice: string | null }) {
  const [notice, setNotice] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const verdict = VERDICT_TEXT[report.verdict];
  const style = VERDICT_STYLE[report.verdict];

  async function copySummary() {
    try {
      await navigator.clipboard.writeText(summarize(report));
      setNotice("Ringkasan disalin.");
    } catch {
      setNotice("Browser menolak akses clipboard.");
    }
  }

  async function exportPdf() {
    setExporting(true);
    setNotice(null);
    try {
      await downloadQrOfficialPdf(report);
      setNotice("Laporan PDF diunduh.");
    } catch {
      setNotice("Laporan PDF gagal dibuat. Coba lagi.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div role="status" className={`space-y-4 ${styles.reveal}`}>
      <div className={`rounded-xl border-2 bg-[#0b1220]/90 p-5 ${style.panel}`}>
        <div className="flex flex-col items-center gap-5 text-center sm:flex-row sm:text-left">
          <ScoreRing score={report.riskScore} color={style.stroke} />
          <div className="min-w-0">
            <span className={`inline-block rounded-md border px-3 py-1 text-lg font-bold ${style.badge}`}>
              {verdict.label}
            </span>
            <p className="mt-2 text-sm text-slate-200">{verdict.advice}</p>
            <p className="mt-2 text-xs text-slate-400">
              Umur domain: {report.domainAgeDays === null ? "tidak diketahui" : `${report.domainAgeDays} hari`}
              {report.registrar ? `, registrar ${report.registrar}` : ""}
            </p>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap items-start gap-2">
          <button type="button" onClick={() => void exportPdf()} disabled={exporting} className={PRIMARY_BUTTON}>
            {exporting ? <ButtonSpinner /> : null}
            {exporting ? "Membuat PDF..." : "Unduh Laporan PDF"}
          </button>
          <button type="button" onClick={() => void copySummary()} className={SECONDARY_BUTTON}>
            Salin Ringkasan
          </button>
          <Link
            href={`/dashboard/modules/web-security?url=${encodeURIComponent(report.finalUrl)}`}
            className={SECONDARY_BUTTON}
          >
            Scan Keamanan Situs Tujuan
          </Link>
          <EmailReportButton kind="qr" label="Kirim PDF ke Email Saya" source={pdfSource(() => buildQrOfficialPdf(report))} className={SECONDARY_BUTTON} />
        </div>
        <p aria-live="polite" className="mt-2 text-xs text-slate-400">
          {notice ?? savedNotice}
        </p>
      </div>

      <ul className={`grid gap-3 sm:grid-cols-3 ${styles.stagger}`}>
        {report.sources.map((source) => (
          <li key={source.name} className={`rounded-xl border bg-[#0b1220]/90 p-4 ${SOURCE_STYLE[source.status]}`}>
            <p className="text-xs font-semibold text-slate-300">{source.name}</p>
            <p className="mt-1 text-base font-bold">{SOURCE_STATUS_TEXT[source.status]}</p>
            <p className="mt-1 text-xs break-words text-slate-400">{source.detail}</p>
          </li>
        ))}
      </ul>

      <div className="grid gap-4 empty:hidden lg:grid-cols-2">
      {report.redirects.length > 0 ? (
        <div className={`${CARD} min-w-0 ${report.findings.length === 0 ? "lg:col-span-2" : ""}`}>
          <h2 className="text-sm font-bold text-white">Perjalanan tautan</h2>
          <ol className="mt-3">
            {report.redirects.map((hop, index) => {
              const isLast = index === report.redirects.length - 1;
              return (
                <li key={`${index}-${hop.url}`} className="relative flex gap-3 pb-4 last:pb-0">
                  {isLast ? null : (
                    <span aria-hidden="true" className="absolute top-7 bottom-0 left-3.5 w-px bg-slate-700" />
                  )}
                  <span
                    className={`font-mono-data flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${
                      hop.blocked
                        ? "border-rose-500 text-rose-300"
                        : isLast
                          ? "border-teal-400 text-teal-300"
                          : "border-slate-600 text-slate-300"
                    }`}
                  >
                    {index + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="font-mono-data text-xs break-all text-slate-100">{hop.url}</p>
                    <p className="text-[11px] text-slate-400">
                      {hop.blocked ? "Diblokir" : hop.statusCode ? `HTTP ${hop.statusCode}` : "Tidak merespons"}
                      {isLast ? ", tujuan akhir" : ", dialihkan"}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      ) : null}

      {report.findings.length > 0 ? (
        <div className={`${CARD} min-w-0 ${report.redirects.length === 0 ? "lg:col-span-2" : ""}`}>
          <h2 className="text-sm font-bold text-white">Temuan</h2>
          <ul className="mt-3 space-y-3 text-sm">
            {report.findings.map((finding) => (
              <li key={finding.id} className="border-l-2 border-slate-700 pl-3">
                <p className="font-semibold text-slate-100">
                  [{finding.severity}] {finding.title}
                </p>
                <p className="text-xs break-words text-slate-400">{finding.detail}</p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      </div>
    </div>
  );
}
