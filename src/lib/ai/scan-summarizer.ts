import { generateText } from "ai";
import {
  createLanguageModelForTarget,
  executeWithHybridRouter,
  loadHybridRouterConfigFromEnv,
  type HybridRouterConfig,
} from "@/lib/ai/hybrid-router";
import type { DataClassification, SecurityModule } from "@/lib/schemas/security";

export interface AiScanSummary {
  summary: string;
  recommendedActions: string[];
  provider: string;
  modelName: string;
  fallbackUsed: boolean;
}

export async function summarizeScanReportWithAi(
  params: {
    module: SecurityModule;
    classification: DataClassification;
    evidence: Record<string, unknown>;
  },
  config?: HybridRouterConfig,
): Promise<AiScanSummary> {
  const evidenceJson = JSON.stringify(params.evidence).slice(0, 5000);

  try {
    const resolvedConfig = config ?? loadHybridRouterConfigFromEnv();
    const outcome = await executeWithHybridRouter(
      {
        declaredClassification: params.classification,
        contentToInspect: evidenceJson,
        runWithTarget: async (target) => {
          const model = createLanguageModelForTarget(target, resolvedConfig);
          const { text } = await generateText({
            model,
            maxTokens: 350,
            temperature: 0.2,
            system:
              "Anda adalah Analis SOC Senior GUARDIANS. Ringkas bukti hasil scan keamanan dalam Bahasa Indonesia yang padat, faktual, dan profesional. Jangan pernah mengarang temuan yang tidak ada di JSON bukti. Jawab ketat dalam format JSON: {\"summary\": \"2-3 kalimat ringkasan temuan utama\", \"recommendedActions\": [\"aksi 1\", \"aksi 2\", \"aksi 3\"]}.",
            prompt: `Modul: ${params.module}\nBukti JSON:\n${evidenceJson}`,
          });
          return text;
        },
      },
      resolvedConfig,
    );

    const rawText = outcome.value.trim();
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]) as {
        summary?: string;
        recommendedActions?: string[];
      };
      if (parsed.summary) {
        return {
          summary: parsed.summary,
          recommendedActions: Array.isArray(parsed.recommendedActions)
            ? parsed.recommendedActions.slice(0, 4)
            : [],
          provider: outcome.routedTarget.provider,
          modelName: outcome.routedTarget.modelName,
          fallbackUsed: outcome.fallbackUsed,
        };
      }
    }

    return {
      summary: rawText.slice(0, 600),
      recommendedActions: [
        "Verifikasi seluruh temuan bukti teknis sebelum eskalasi.",
        "Catat hasil scan ke insiden terkait dan ajukan HITL jika perlu aksi remediasi.",
      ],
      provider: outcome.routedTarget.provider,
      modelName: outcome.routedTarget.modelName,
      fallbackUsed: outcome.fallbackUsed,
    };
  } catch {
    return {
      summary: `Scan modul ${params.module} selesai dengan bukti deterministik. Ringkasan AI tidak tersedia sementara waktu, silakan tinjau panel bukti teknis di bawah.`,
      recommendedActions: [
        "Tinjau seluruh indikator berstatus FAIL / malicious pada bukti scan.",
        "Ajukan persetujuan HITL sebelum menerapkan perubahan konfigurasi atau isolasi.",
      ],
      provider: "deterministic_fallback",
      modelName: "rule-engine",
      fallbackUsed: true,
    };
  }
}
