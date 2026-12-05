import { formatDayLabel } from "@/components/command-center/chart-math";
import type { CommandStats } from "@/features/command-center/stats";
import { SCAN_MODULE_LABEL } from "@/features/scan-history/labels";

export type SecurityLevel = "aman" | "waspada" | "bahaya";

export interface PlainSummary {
  level: SecurityLevel;
  headline: string;
  detail: string;
  busiestDay: string | null;
  topModule: string | null;
  verdictMix: string | null;
  comparison: string | null;
}

export const LEVEL_LABEL: Record<SecurityLevel, string> = {
  aman: "Aman",
  waspada: "Perlu Perhatian",
  bahaya: "Bahaya",
};

const NUMBER = new Intl.NumberFormat("id-ID");
const n = (value: number) => NUMBER.format(value);

export type ChangeTone = "good" | "bad" | "neutral";

/** Short "naik 5" / "turun 3" / "sama" for a KPI chip. With "more-is-bad", a rise is marked bad and a fall good. */
export function changeFrom(current: number, previous: number, reading: "more-is-bad" | "neutral"): { text: string; tone: ChangeTone } {
  const delta = current - previous;
  if (delta === 0) return { text: "sama", tone: "neutral" };
  const text = `${delta > 0 ? "naik" : "turun"} ${n(Math.abs(delta))}`;
  if (reading === "neutral") return { text, tone: "neutral" };
  return { text, tone: delta > 0 ? "bad" : "good" };
}

function comparisonSentence(stats: CommandStats): string | null {
  const { previous, totals, range } = stats;
  if (!previous) return null;
  const part = (label: string, now: number, before: number) =>
    now === before ? null : `${label} ${now > before ? "naik" : "turun"} ${n(Math.abs(now - before))} (dari ${n(before)})`;
  const parts = [part("pemeriksaan", totals.scans, previous.scans), part("yang berbahaya", totals.dangerous, previous.dangerous)].filter(Boolean);
  const lead = `Dibanding ${range.days} hari sebelumnya:`;
  return parts.length === 0 ? `${lead} jumlah pemeriksaan dan yang berbahaya sama.` : `${lead} ${parts.join(", ")}.`;
}

/** Everyday-language reading of the command stats, for people who do not know what a "scan" or "severity" is. */
export function plainSummary(stats: CommandStats): PlainSummary {
  const { totals, range } = stats;

  const level: SecurityLevel = totals.criticalCases > 0 ? "bahaya" : totals.activeCases > 0 ? "waspada" : "aman";
  const headline =
    level === "bahaya"
      ? `Ada ${n(totals.criticalCases)} kasus kritis yang perlu segera ditangani.`
      : level === "waspada"
        ? `Ada ${n(totals.activeCases)} kasus terbuka, belum ada yang kritis.`
        : "Tidak ada ancaman yang perlu ditangani saat ini.";

  let detail = `Belum ada pemeriksaan dalam ${range.days} hari terakhir.`;
  if (totals.scans > 0) {
    detail = `Dalam ${range.days} hari terakhir sistem memeriksa ${n(totals.scans)} tautan, berkas, dan perangkat.`;
    detail +=
      totals.dangerous > 0
        ? ` ${n(totals.dangerous)} di antaranya berbahaya, kira-kira 1 dari setiap ${n(Math.max(1, Math.round(totals.scans / totals.dangerous)))} pemeriksaan.`
        : " Tidak ada yang berbahaya.";
  }

  const busiest = stats.daily.reduce<CommandStats["daily"][number] | null>((best, entry) => (entry.total > (best?.total ?? 0) ? entry : best), null);
  const busiestDanger = busiest ? busiest.high + busiest.critical : 0;
  const busiestDay = busiest
    ? `Hari tersibuk ${formatDayLabel(busiest.date)} dengan ${n(busiest.total)} pemeriksaan${busiestDanger > 0 ? `, ${n(busiestDanger)} di antaranya berbahaya` : ""}.`
    : null;

  const top = stats.modules.reduce<CommandStats["modules"][number] | null>((best, entry) => (entry.count > (best?.count ?? 0) ? entry : best), null);
  const topModule = top
    ? `Paling sering dipakai: ${SCAN_MODULE_LABEL[top.module]} (${n(top.count)} pemeriksaan${top.dangerous > 0 ? `, ${n(top.dangerous)} berbahaya` : ""}).`
    : null;

  const { benign, suspicious, malicious, unknown } = stats.verdicts;
  const verdictMix =
    totals.scans > 0
      ? `${n(benign)} aman, ${n(suspicious)} mencurigakan, ${n(malicious)} terbukti berbahaya, ${n(unknown)} belum bisa dipastikan.`
      : null;

  return { level, headline, detail, busiestDay, topModule, verdictMix, comparison: comparisonSentence(stats) };
}
