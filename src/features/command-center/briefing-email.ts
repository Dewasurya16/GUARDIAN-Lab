import { LEVEL_LABEL, plainSummary, type PlainSummary } from "@/components/command-center/plain-language";
import { loadCommandStats, type StatsReader } from "@/features/command-center/load-stats";
import { briefingChatText, cachedBriefing, freshBriefing } from "@/lib/ai/command-briefing";
import { renderEmail, type EmailTone } from "@/lib/email/layout";

export interface ComposedBriefingEmail {
  subject: string;
  html: string;
  text: string;
  level: string;
  withAi: boolean;
  provider: string | null;
  modelName: string | null;
}

const LEVEL_TONE: Record<PlainSummary["level"], EmailTone> = { aman: "safe", waspada: "warn", bahaya: "danger" };

const DATE_LABEL = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" });

/**
 * The same summary the Telegram button sends, as an email. The AI part only ever sees aggregate counts
 * (see briefingFacts), so nothing case-specific passes through the mail service either.
 */
export async function composeBriefingEmail(days: number, reader: StatsReader, appUrl: string, now = new Date()): Promise<ComposedBriefingEmail> {
  const stats = await loadCommandStats(days, reader);
  const summary = plainSummary(stats);
  const hasData = stats.totals.scans > 0 || stats.totals.activeCases > 0;
  const briefing = hasData ? await (cachedBriefing(stats) ?? freshBriefing(stats)).catch(() => null) : null;

  // briefingChatText's first line is the title and the second the status (the badge shows it);
  // the rest are paragraphs separated by blank lines.
  const [, , ...body] = briefingChatText(summary, days, briefing).split("\n");
  const paragraphs = body.join("\n").split(/\n{2,}/).map((part) => part.trim()).filter(Boolean);

  const content = renderEmail({
    eyebrow: "Ringkasan Keamanan",
    heading: `Kondisi ${days} hari terakhir`,
    badge: { text: `Status: ${LEVEL_LABEL[summary.level]}`, tone: LEVEL_TONE[summary.level] },
    blocks: paragraphs.map((text, index) => ({ text, tone: index === 0 ? ("strong" as const) : ("normal" as const) })),
    facts: [
      { label: "Total pemeriksaan", value: String(stats.totals.scans) },
      { label: "Bahaya tinggi atau kritis", value: String(stats.totals.dangerous) },
      { label: "Kasus terbuka", value: String(stats.totals.activeCases) },
      { label: "Kasus kritis", value: String(stats.totals.criticalCases) },
    ],
    action: { label: "Buka Command Center", url: `${appUrl}/dashboard/command` },
    appUrl,
  });

  return {
    subject: `[GUARDIANS] Ringkasan keamanan ${days} hari, ${DATE_LABEL.format(now)}: ${LEVEL_LABEL[summary.level]}`,
    ...content,
    level: summary.level,
    withAi: Boolean(briefing),
    provider: briefing?.provider ?? null,
    modelName: briefing?.modelName ?? null,
  };
}
