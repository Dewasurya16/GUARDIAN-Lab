import type { AccountActivity, IdentityReport } from "./types";

export interface BotScoreInput {
  ageDays: number | null;
  postsPerDay: number | null;
  intervalCv: number | null;
  duplicatePercent: number | null;
  sampleSize: number;
  windowHours: number;
}

const valid = (n: number | null): n is number => n !== null && Number.isFinite(n) && n >= 0;
const clamp = (n: number) => Math.max(0, Math.min(100, n));

/** Transparent product heuristics v1; weights are not empirically calibrated. */
export function calculateBotScore(input: BotScoreInput) {
  const factors = [
    { label: "Usia akun", weight: 10, rule: "100 × maks(0, 1 − usia / 365 hari)", score: valid(input.ageDays) ? clamp(100 * (1 - input.ageDays / 365)) : null },
    { label: "Frekuensi posting", weight: 30, rule: "100 × min(1, posting per hari / 100)", score: valid(input.postsPerDay) ? clamp(input.postsPerDay) : null },
    { label: "Keteraturan waktu", weight: 40, rule: "100 × maks(0, 1 − CV interval)", score: valid(input.intervalCv) ? clamp(100 * (1 - input.intervalCv)) : null },
    { label: "Konten berulang", weight: 20, rule: "Persentase posting duplikat dalam sampel", score: valid(input.duplicatePercent) && input.duplicatePercent <= 100 ? input.duplicatePercent : null },
  ] as const;
  const coverage = factors.reduce((sum, f) => sum + (f.score === null ? 0 : f.weight), 0);
  const reasons: string[] = [];
  if (!Number.isInteger(input.sampleSize) || input.sampleSize < 20) reasons.push("Diperlukan minimal 20 posting dalam sampel.");
  if (!Number.isFinite(input.windowHours) || input.windowHours < 24) reasons.push("Rentang pengamatan minimal 24 jam.");
  if (coverage < 80) reasons.push("Bobot parameter tersedia harus mencapai minimal 80%.");
  if (factors[1].score === null || factors[2].score === null) reasons.push("Frekuensi dan keteraturan waktu wajib tersedia.");
  const score = reasons.length ? null : Math.round(factors.reduce((sum, f) => sum + (f.score ?? 0) * f.weight, 0) / coverage);
  return { factors, coverage, reasons, score, version: "heuristic-v1" as const,
    label: score === null ? "Data belum cukup" : score >= 70 ? "Indikasi otomatisasi tinggi" : score >= 31 ? "Perlu pemeriksaan lanjutan" : "Indikasi otomatisasi rendah" };
}

export type BotAssessment = ReturnType<typeof calculateBotScore>;

export function assessAccountActivity(activity?: AccountActivity): BotAssessment {
  const result = calculateBotScore({
    ageDays: activity?.accountAgeDays ?? null,
    postsPerDay: activity?.postsPerDay ?? null,
    intervalCv: activity?.intervalVariation ?? null,
    duplicatePercent: activity?.duplicateSampleSize === activity?.sampleSize ? activity?.duplicatePercent ?? null : null,
    sampleSize: activity?.sampleSize ?? 0,
    windowHours: activity?.windowHours ?? 0,
  });
  if (!activity || activity.sampleKind !== "posts") {
    result.score = null;
    result.label = "Data belum cukup";
    result.reasons.unshift(activity ? "Event aktivitas bukan posting sosial; tidak digunakan untuk skor bot." : "Metrik posting publik belum tersedia untuk akun ini.");
  }
  return result;
}

export function attachBotAssessments(report: IdentityReport) {
  for (const node of report.nodes) if (node.kind === "profile") node.botAssessment = assessAccountActivity(node.activity);
  return report;
}
