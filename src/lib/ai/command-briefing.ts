import { generateText } from "ai";
import { LEVEL_LABEL, type PlainSummary } from "@/components/command-center/plain-language";
import { briefingFacts, parseBriefing, type CommandBriefing } from "@/features/command-center/briefing";
import type { CommandStats } from "@/features/command-center/stats";
import {
  createLanguageModelForTarget,
  executeWithHybridRouter,
  loadHybridRouterConfigFromEnv,
  type HybridRouterConfig,
} from "@/lib/ai/hybrid-router";

export interface GeneratedBriefing {
  briefing: CommandBriefing;
  provider: string;
  modelName: string;
}

export class BriefingUnusableError extends Error {
  constructor() {
    super("Jawaban AI tidak sesuai format ringkasan.");
    this.name = "BriefingUnusableError";
  }
}

const SYSTEM_PROMPT = [
  "Anda menulis ringkasan keamanan siber untuk pimpinan dan staf kantor yang BUKAN orang teknis.",
  "Pakai Bahasa Indonesia sehari-hari yang hangat dan jelas. Hindari istilah teknis seperti scan, severity, verdict, IOC, malware, payload; kalau terpaksa, jelaskan dengan kata biasa.",
  "Gunakan HANYA angka dan fakta yang diberikan, salin angkanya persis. Jangan mengarang kejadian, nama, persentase, atau penyebab yang tidak ada di fakta.",
  "Tingkat bahaya dan kesimpulan pemeriksaan adalah dua hitungan berbeda; jangan menggabungkan atau menukar angkanya. Kalau ada kasus kritis terbuka, sebutkan di kalimat pertama.",
  "Jangan memakai tanda pisah panjang. Jangan memakai markdown.",
  'Jawab ketat dalam JSON: {"ringkasan": "2 sampai 3 kalimat: keadaan keamanan saat ini dan apa artinya bagi kantor", "pola": "1 kalimat tentang pola atau perubahan yang paling penting, atau string kosong bila tidak ada", "saran": ["1 sampai 3 langkah nyata yang bisa dilakukan minggu ini, masing-masing satu kalimat pendek"]}.',
].join(" ");

/** Asks the hybrid-routed model for a plain-language reading of the dashboard numbers. Throws when no usable answer comes back. */
export async function generateCommandBriefing(stats: CommandStats, config?: HybridRouterConfig): Promise<GeneratedBriefing> {
  const facts = briefingFacts(stats);
  const resolvedConfig = config ?? loadHybridRouterConfigFromEnv();
  const outcome = await executeWithHybridRouter(
    {
      // Only aggregate counts are sent; the router still escalates to the local model if it spots internal hosts.
      declaredClassification: "public_ioc",
      contentToInspect: facts,
      runWithTarget: async (target) => {
        const { text } = await generateText({
          model: createLanguageModelForTarget(target, resolvedConfig),
          maxTokens: 450,
          temperature: 0.3,
          system: SYSTEM_PROMPT,
          prompt: `Fakta keamanan:\n${facts}`,
        });
        const briefing = parseBriefing(text);
        // Throwing here lets the router try its fallback model before giving up.
        if (!briefing) throw new BriefingUnusableError();
        return briefing;
      },
    },
    resolvedConfig,
  );
  return { briefing: outcome.value, provider: outcome.routedTarget.provider, modelName: outcome.routedTarget.modelName };
}

export type TimedBriefing = GeneratedBriefing & { generatedAt: string };

const CACHE_TTL_MS = 10 * 60 * 1000;
interface CacheEntry {
  facts: string;
  expiresAt: number;
  result: Promise<TimedBriefing>;
}
// Keyed by range. The facts are aggregate counts, so one entry serves every caller (web page, Telegram, Dian)
// until the numbers change or it expires. Holding the promise merges concurrent requests into one model call.
const cache = new Map<number, CacheEntry>();

/** The cached briefing for exactly these numbers, or null when a model call is needed. */
export function cachedBriefing(stats: CommandStats, now = Date.now()): Promise<TimedBriefing> | null {
  const entry = cache.get(stats.range.days);
  return entry && entry.facts === briefingFacts(stats) && entry.expiresAt > now ? entry.result : null;
}

/** Calls the model and caches the answer; a failure is evicted so the next caller tries again. */
export function freshBriefing(stats: CommandStats, now = Date.now()): Promise<TimedBriefing> {
  const days = stats.range.days;
  const result = generateCommandBriefing(stats).then((value) => ({ ...value, generatedAt: new Date().toISOString() }));
  const entry: CacheEntry = { facts: briefingFacts(stats), expiresAt: now + CACHE_TTL_MS, result };
  cache.set(days, entry);
  result.catch(() => {
    if (cache.get(days) === entry) cache.delete(days);
  });
  return result;
}

/** Chat message (Telegram) with the deterministic status first and the AI part clearly marked as AI. */
export function briefingChatText(summary: PlainSummary, days: number, briefing: TimedBriefing | null): string {
  const lines = [`Ringkasan Keamanan ${days} hari terakhir`, `Status: ${LEVEL_LABEL[summary.level]}`, summary.headline, summary.detail];
  if (summary.comparison) lines.push(summary.comparison);
  if (briefing) {
    lines.push("", "Analisis AI:", briefing.briefing.ringkasan);
    if (briefing.briefing.pola) lines.push(`Yang perlu diperhatikan: ${briefing.briefing.pola}`);
    lines.push("", "Saran langkah:", ...briefing.briefing.saran.map((item, index) => `${index + 1}. ${item}`));
    lines.push("", `Ditulis AI (${briefing.modelName}). AI bisa keliru, angka pastinya ada di dashboard.`);
  } else {
    lines.push("", "Analisis AI sedang tidak tersedia; angka di atas dihitung langsung dari data.");
  }
  return lines.join("\n");
}
