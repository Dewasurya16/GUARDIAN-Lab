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

function buildDeterministicFallbackSummary(
  module: SecurityModule,
  evidence: Record<string, unknown>,
): { summary: string; recommendedActions: string[] } {
  if (module === "osint_phishing") {
    const analysis = evidence.analysis as
      | {
          target?: string;
          verdict?: string;
          riskScore?: number;
          warnings?: string[];
        }
      | undefined;
    if (analysis && typeof analysis.riskScore === "number") {
      const verdict = (analysis.verdict ?? "unknown").toUpperCase();
      const target = analysis.target ?? "target";
      const warnings = Array.isArray(analysis.warnings) ? analysis.warnings : [];
      const topReason = warnings[0]
        ? ` Indikator utama: ${warnings[0]}`
        : " Belum ditemukan indikator phising deterministik pada input yang diberikan.";

      if (analysis.verdict === "malicious") {
        return {
          summary: `Target "${target}" terdeteksi BERBAHAYA (${verdict}, skor ${analysis.riskScore}/100) dengan ${warnings.length} indikator phising.${topReason}`,
          recommendedActions: [
            "Blokir alamat pengirim, domain, dan tautan terkait di email gateway setelah persetujuan HITL.",
            "Jangan klik tautan, jangan mengunduh lampiran, dan jangan melakukan transfer atau memberikan kredensial.",
            "Beri tahu pengguna terdampak serta periksa log email untuk mencari penerima lain yang menerima pesan serupa.",
          ],
        };
      }

      if (analysis.verdict === "suspicious") {
        return {
          summary: `Target "${target}" terindikasi MENCURIGAKAN (${verdict}, skor ${analysis.riskScore}/100) dengan ${warnings.length} peringatan.${topReason}`,
          recommendedActions: [
            "Verifikasi keaslian pengirim melalui kanal resmi organisasi (bukan membalas email ini).",
            "Tempel header email mentah (.eml) atau isi pesan lengkap untuk pemeriksaan SPF/DKIM/DMARC dan tautan yang lebih menyeluruh.",
            "Karantina pesan sementara hingga analis SOC menyelesaikan konfirmasi.",
          ],
        };
      }

      return {
        summary: `Analisis deterministik untuk "${target}" menghasilkan status ${verdict} (skor ${analysis.riskScore}/100).${topReason}`,
        recommendedActions: [
          "Lengkapi input dengan header email mentah (.eml), subjek, atau isi email agar pola social engineering dan tautan tersembunyi ikut diperiksa.",
          "Pastikan reputasi VirusTotal dan URLhaus aktif di konfigurasi server untuk validasi silang eksternal.",
        ],
      };
    }
  }

  if (module === "malware_scan") {
    const report = evidence.report as
      | {
          fileName?: string;
          verdict?: string;
          riskScore?: number;
          staticSignals?: string[];
          virusTotal?: { found?: boolean; malicious?: number; suspicious?: number };
          malwareBazaar?: { found?: boolean; signature?: string | null };
          threatFox?: { found?: boolean; malware?: string | null };
        }
      | undefined;

    if (report && typeof report.riskScore === "number") {
      const name = report.fileName ?? "sampel";
      const verdict = (report.verdict ?? "unknown").toUpperCase();
      const signals = Array.isArray(report.staticSignals) ? report.staticSignals : [];
      const vtMal = report.virusTotal?.malicious ?? 0;
      const family = report.malwareBazaar?.signature ?? report.threatFox?.malware ?? null;

      if (report.verdict === "malicious") {
        return {
          summary: `Berkas "${name}" terdeteksi BERBAHAYA (${verdict}, skor ${report.riskScore}/100)${family ? ` dengan keluarga malware ${family}` : ""}${vtMal > 0 ? ` serta ${vtMal} deteksi AV VirusTotal` : ""}. Seluruh bukti biner, PE, YARA, dan query hunting tersedia pada Dossier Forensik di bawah.`,
          recommendedActions: [
            "Isolasi host sumber dan karantina berkas berdasarkan SHA-256 setelah persetujuan HITL.",
            "Pasang aturan YARA dan jalankan KQL Hunting Query pada EDR/SIEM untuk melacak penyebaran lintas endpoint.",
            "Periksa seluruh IOC (URL/IP) terekstrak pada modul Threat OSINT untuk pemblokiran perimeter.",
          ],
        };
      }

      if (report.verdict === "suspicious") {
        const topSignal = signals[0] ? ` Indikator utama: ${signals[0]}` : "";
        return {
          summary: `Berkas "${name}" berstatus MENCURIGAKAN (${verdict}, skor ${report.riskScore}/100) dengan ${signals.length} sinyal statis/biner.${topSignal} Tinjau Dossier Forensik PE dan reputasi global di bawah sebelum eksekusi.`,
          recommendedActions: [
            "Jangan jalankan berkas di workstation produksi sebelum memverifikasi tanda tangan digital (Authenticode) dan sumber unduhan.",
            "Tinjau tabel PE Section, entropi, dan matriks API pada Dossier Forensik di bawah.",
            "Jika perlu analisis dinamis, jalankan hanya di dalam sandbox/VM terisolasi tanpa akses jaringan internal.",
          ],
        };
      }

      return {
        summary: `Analisis statis dan reputasi hash untuk "${name}" menghasilkan status ${verdict} (skor ${report.riskScore}/100).`,
        recommendedActions: [
          "Simpan hash SHA-256 sebagai baseline pada riwayat insiden SOC bila berkas berasal dari sumber terverifikasi.",
          "Pastikan VirusTotal dan MalwareBazaar aktif di .env.local untuk verifikasi silang 70+ engine AV.",
        ],
      };
    }
  }

  return {
    summary: `Scan modul ${module} selesai dengan bukti deterministik. Ringkasan AI tidak tersedia sementara waktu, silakan tinjau panel bukti teknis di bawah.`,
    recommendedActions: [
      "Tinjau seluruh indikator berstatus FAIL / malicious pada bukti scan.",
      "Ajukan persetujuan HITL sebelum menerapkan perubahan konfigurasi atau isolasi.",
    ],
  };
}

const FILE_NAME_PLACEHOLDER = "[nama berkas]";

function fileExtension(fileName: string): string | null {
  const match = /\.([a-z0-9]{1,10})$/i.exec(fileName.trim());
  return match ? `.${match[1]!.toLowerCase()}` : null;
}

/**
 * What the model may see. For malware scans only verdict-level facts are sent: the file name, extracted strings,
 * URLs/IPs, document metadata (author, company), hex and YARA stay out. They may be personal data (review
 * finding T3) and they are attacker-controlled text that could steer the summary (T9). The deterministic
 * fallback still reads the full evidence.
 */
export function aiEvidenceFor(module: SecurityModule, evidence: Record<string, unknown>): Record<string, unknown> {
  if (module !== "malware_scan") return evidence;
  const report = evidence.report as
    | {
        fileName?: string;
        verdict?: string;
        riskScore?: number;
        staticSignals?: string[];
        binaryInspection?: { detectedMagicType?: string } | null;
        virusTotal?: { found?: boolean; malicious?: number; suspicious?: number; harmless?: number; undetected?: number };
        malwareBazaar?: { found?: boolean; signature?: string | null };
        threatFox?: { found?: boolean; malware?: string | null };
        mitreTechniques?: { techniqueId?: string; name?: string; tactic?: string }[];
      }
    | undefined;
  if (!report) return { scanMode: evidence.scanMode };
  const name = typeof report.fileName === "string" ? report.fileName : "";
  const redact = (text: string) => (name ? text.split(name).join(FILE_NAME_PLACEHOLDER) : text);
  return {
    scanMode: evidence.scanMode,
    fileType: { extension: fileExtension(name), detected: report.binaryInspection?.detectedMagicType ?? null },
    verdict: report.verdict,
    riskScore: report.riskScore,
    staticSignals: (report.staticSignals ?? []).slice(0, 12).map(redact),
    reputation: {
      virusTotal: report.virusTotal
        ? { found: report.virusTotal.found, malicious: report.virusTotal.malicious, suspicious: report.virusTotal.suspicious, harmless: report.virusTotal.harmless, undetected: report.virusTotal.undetected }
        : null,
      malwareBazaar: report.malwareBazaar ? { found: report.malwareBazaar.found, signature: report.malwareBazaar.signature ?? null } : null,
      threatFox: report.threatFox ? { found: report.threatFox.found, malware: report.threatFox.malware ?? null } : null,
    },
    mitre: (report.mitreTechniques ?? []).map(({ techniqueId, name: technique, tactic }) => ({ techniqueId, name: technique, tactic })),
  };
}

export async function summarizeScanReportWithAi(
  params: {
    module: SecurityModule;
    classification: DataClassification;
    evidence: Record<string, unknown>;
  },
  config?: HybridRouterConfig,
): Promise<AiScanSummary> {
  const evidenceJson = JSON.stringify(aiEvidenceFor(params.module, params.evidence)).slice(0, 5000);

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
              "Anda adalah Analis SOC Senior GUARDIANS. Ringkas bukti hasil scan keamanan dalam Bahasa Indonesia yang padat, faktual, dan profesional. Gunakan ejaan 'phising' (bukan 'phishing'). Jangan pernah mengarang temuan yang tidak ada di JSON bukti. Jawab ketat dalam format JSON: {\"summary\": \"2-3 kalimat ringkasan temuan utama\", \"recommendedActions\": [\"aksi 1\", \"aksi 2\", \"aksi 3\"]}.",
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
    const fallback = buildDeterministicFallbackSummary(params.module, params.evidence);
    return {
      summary: fallback.summary,
      recommendedActions: fallback.recommendedActions,
      provider: "deterministic_fallback",
      modelName: "rule-engine",
      fallbackUsed: true,
    };
  }
}
