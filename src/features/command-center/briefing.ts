import { z } from "zod";
import type { CommandStats } from "@/features/command-center/stats";
import { SCAN_MODULE_LABEL } from "@/features/scan-history/labels";

export interface CommandBriefing {
  ringkasan: string;
  pola: string | null;
  saran: string[];
}

const DAY_LABEL = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });
const dayLabel = (isoDate: string) => DAY_LABEL.format(new Date(`${isoDate}T00:00:00Z`));

/**
 * The facts the model may use, as plain lines. Only aggregate counts leave the server:
 * case titles, codes and indicators can hold internal hostnames or victim details, so they are never included.
 */
export function briefingFacts(stats: CommandStats): string {
  const { totals, range, daily, modules, verdicts, orbit } = stats;
  const bySeverity = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const record of orbit) bySeverity[record.severity] += 1;
  // The orbit list is capped, so the critical count comes from the totals, which always cover every open case.
  bySeverity.critical = totals.criticalCases;

  const half = Math.floor(daily.length / 2);
  const sum = (entries: typeof daily) => entries.reduce((total, entry) => total + entry.total, 0);

  const lines = [
    `Rentang: ${range.days} hari terakhir`,
    `Total pemeriksaan: ${totals.scans}, bertingkat bahaya tinggi atau kritis: ${totals.dangerous}`,
    `Kasus terbuka: ${totals.activeCases} (kritis ${bySeverity.critical}, tinggi ${bySeverity.high}, sedang ${bySeverity.medium}, rendah ${bySeverity.low})`,
    `Kesimpulan pemeriksaan (hitungan terpisah dari tingkat bahaya): ${verdicts.benign} aman, ${verdicts.suspicious} mencurigakan, ${verdicts.malicious} dipastikan jahat, ${verdicts.unknown} belum pasti`,
    "Per alat pemeriksa:",
    ...modules.filter((entry) => entry.count > 0).map((entry) => `- ${SCAN_MODULE_LABEL[entry.module]}: ${entry.count} pemeriksaan, ${entry.dangerous} berbahaya`),
    "Per hari:",
    ...daily.map((entry) => `- ${dayLabel(entry.date)}: ${entry.total} pemeriksaan, ${entry.high + entry.critical} berbahaya`),
  ];
  if (stats.previous) lines.push(`Periode sebelumnya (${range.days} hari): ${stats.previous.scans} pemeriksaan, ${stats.previous.dangerous} berbahaya`);
  if (daily.length >= 2) lines.push(`Paruh kedua periode: ${sum(daily.slice(half))} pemeriksaan, paruh pertama: ${sum(daily.slice(0, half))}`);
  if (orbit.length < totals.activeCases) lines.push(`Rincian tinggi, sedang, rendah hanya mencakup ${orbit.length} kasus paling gawat.`);
  if (stats.truncated) lines.push("Catatan: data pemeriksaan dibatasi, angka sebenarnya bisa lebih besar.");
  return lines.join("\n");
}

const plainText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value.replace(/\s*[—–]\s*/g, ", "));

const BriefingSchema = z.object({
  ringkasan: plainText(700).pipe(z.string().min(20)),
  pola: plainText(400).nullish().transform((value) => (value ? value : null)),
  saran: z
    .array(plainText(240).pipe(z.string().min(3)))
    .min(1)
    .transform((items) => items.slice(0, 3)),
});

/** Pulls the first JSON object out of a model answer and validates it; anything malformed is rejected, never shown. */
export function parseBriefing(text: string): CommandBriefing | null {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(match[0]);
  } catch {
    return null;
  }
  const parsed = BriefingSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
