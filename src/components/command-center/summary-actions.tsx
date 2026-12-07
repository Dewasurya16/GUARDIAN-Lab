"use client";

import Link from "next/link";
import { useState } from "react";
import { askNaraToSay } from "@/components/assistant/nara/events";
import { rememberedBriefing } from "@/components/command-center/ai-briefing-card";
import type { PlainSummary } from "@/components/command-center/plain-language";
import { pdfSource } from "@/components/reports/email-report-button";
import type { CommandStats } from "@/features/command-center/stats";

type Feedback = { tone: "ok" | "error"; text: string; linkTelegram?: boolean } | null;

const BUTTON =
  "inline-flex min-h-11 flex-1 items-center justify-center rounded-md border border-hairline bg-surface px-2 text-xs font-semibold text-ink transition hover:border-[var(--accent-primary)] disabled:cursor-wait disabled:opacity-60";

/** What Dian reads: the code-computed status first, then the AI analysis clearly introduced as AI. */
export function spokenSummary(summary: PlainSummary, days: number): string {
  const parts = [`Ringkasan keamanan ${days} hari terakhir.`, summary.headline, summary.detail];
  if (summary.comparison) parts.push(summary.comparison);
  const ai = rememberedBriefing(days);
  if (ai) {
    parts.push(`Menurut analisis AI: ${ai.briefing.ringkasan}`);
    if (ai.briefing.saran[0]) parts.push(`Saran pertama: ${ai.briefing.saran[0]}`);
  }
  parts.push("Ada yang ingin ditanyakan?");
  return parts.join(" ");
}

export function SummaryActions({ stats, summary }: { stats: CommandStats; summary: PlainSummary }) {
  const [busy, setBusy] = useState<"pdf" | "telegram" | "email" | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const days = stats.range.days;

  async function downloadPdf() {
    setBusy("pdf");
    setFeedback(null);
    try {
      // jsPDF is large; it loads only when someone actually asks for the report.
      const { downloadSummaryOfficialPdf } = await import("@/lib/reports/official-pdf");
      await downloadSummaryOfficialPdf({ stats, summary, briefing: rememberedBriefing(days) });
      setFeedback({ tone: "ok", text: "Laporan PDF sudah diunduh." });
    } catch {
      setFeedback({ tone: "error", text: "Laporan PDF gagal dibuat. Coba lagi." });
    } finally {
      setBusy(null);
    }
  }

  async function sendTelegram() {
    setBusy("telegram");
    setFeedback(null);
    try {
      const response = await fetch("/api/dashboard/command/briefing/telegram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ days }),
      });
      const body = (await response.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
      if (!response.ok) {
        setFeedback({ tone: "error", text: body.error?.message ?? "Ringkasan gagal dikirim ke Telegram.", linkTelegram: body.error?.code === "TELEGRAM_NOT_LINKED" });
        return;
      }
      setFeedback({ tone: "ok", text: "Ringkasan terkirim ke chat Telegram Anda." });
    } catch {
      setFeedback({ tone: "error", text: "Ringkasan gagal dikirim ke Telegram. Periksa koneksi lalu coba lagi." });
    } finally {
      setBusy(null);
    }
  }

  async function sendEmail() {
    setBusy("email");
    setFeedback(null);
    try {
      // The attachment is the exact file "Unduh PDF" saves, so both routes give the same report.
      const { fileName, contentBase64 } = await pdfSource(async () => {
        const { buildSummaryOfficialPdf } = await import("@/lib/reports/official-pdf");
        return buildSummaryOfficialPdf({ stats, summary, briefing: rememberedBriefing(days) });
      })();
      const response = await fetch("/api/dashboard/command/briefing/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ days, pdf: { fileName, contentBase64 } }),
      });
      const body = (await response.json().catch(() => ({}))) as { data?: { to?: string }; error?: { message?: string } };
      if (!response.ok) {
        setFeedback({ tone: "error", text: body.error?.message ?? "Ringkasan gagal dikirim ke email." });
        return;
      }
      setFeedback({ tone: "ok", text: `Ringkasan dan PDF-nya terkirim ke ${body.data?.to ?? "email Anda"}.` });
    } catch {
      setFeedback({ tone: "error", text: "Ringkasan gagal disiapkan atau dikirim ke email. Periksa koneksi lalu coba lagi." });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Bagikan ringkasan">
        <button type="button" onClick={() => void downloadPdf()} disabled={busy !== null} className={BUTTON}>
          {busy === "pdf" ? "Menyiapkan..." : "Unduh PDF"}
        </button>
        <button type="button" onClick={() => void sendTelegram()} disabled={busy !== null} className={BUTTON}>
          {busy === "telegram" ? "Mengirim..." : "Ke Telegram"}
        </button>
        <button type="button" onClick={() => void sendEmail()} disabled={busy !== null} className={BUTTON}>
          {busy === "email" ? "Mengirim..." : "Ke Email"}
        </button>
        <button type="button" onClick={() => askNaraToSay(spokenSummary(summary, days))} className={BUTTON}>
          Dengarkan
        </button>
      </div>
      {feedback ? (
        <p role={feedback.tone === "error" ? "alert" : "status"} className={`text-xs ${feedback.tone === "error" ? "text-[var(--status-danger-text)]" : "text-[var(--status-safe-text)]"}`}>
          {feedback.text}
          {feedback.linkTelegram ? (
            <Link href="/dashboard/telegram" className="flex min-h-11 items-center font-semibold underline underline-offset-2">
              Buka halaman Telegram Bot
            </Link>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
