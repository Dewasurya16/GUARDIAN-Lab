import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import {
  classifyAndResolveRoute,
  detectSensitiveIndicators,
  type HybridRouterConfig,
} from "@/lib/ai/hybrid-router";
import { summarizeScanReportWithAi } from "@/lib/ai/scan-summarizer";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import {
  DataClassificationSchema,
  EmailHeaderAuthSchema,
} from "@/lib/schemas/security";
import { analyzeOsintPhishing } from "@/lib/tools/osint-phishing";
import { isReservedHost, normalizeIndicator, refang } from "@/lib/tools/apt-indicator";
import { createLocalHunt } from "@/lib/tools/apt-matcher";
import { huntSourceConfigs, legacyIntel, queryHuntSources } from "@/lib/tools/hunt-sources";
import { finishHuntReport } from "@/lib/tools/apt-hunt-report";
import { runStagedHunt } from "@/lib/tools/apt-hunt-pipeline";
import { createChildLogger } from "@/lib/logger";

export const runtime = "nodejs";

const OsintRouteRequestSchema = z.object({
  target: z.string().trim().min(1, "Target domain atau URL wajib diisi.").max(2048),
  declaredClassification: DataClassificationSchema.default("public_ioc"),
  protectedBrands: z.array(z.string().trim().min(1)).max(50).default([]),
  includeRdap: z.boolean().default(true),
  includeInfrastructure: z.boolean().default(true),
  includeAi: z.boolean().default(false),
  includeDeepHunt: z.boolean().default(true),
  sources: z.array(z.enum(["threatfox", "urlhaus", "urlscan", "virustotal", "abuseipdb"])).max(5).default(["threatfox", "urlhaus", "urlscan", "virustotal", "abuseipdb"]),
  emailHeaders: EmailHeaderAuthSchema.optional(),
});

const huntLimits = new Map<string, { count: number; resetAt: number }>();
export async function GET() {
  const session = await getCurrentAnalystSession();
  if (session.status !== "authenticated") return NextResponse.json({ error: { message: "Sesi analis aktif diperlukan." } }, { status: session.status === "inactive" ? 403 : 401 });
  return NextResponse.json({ sources: huntSourceConfigs() }, { headers: { "Cache-Control": "no-store" } });
}

function buildSafeRouterConfig(): HybridRouterConfig {
  const internalDomains = (process.env.INTERNAL_DOMAINS ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);

  return {
    routingMode:
      process.env.AI_ROUTING_MODE === "cloud_only" ? "cloud_only" : "hybrid",
    ollamaBaseUrl: process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434/v1",
    ollamaModel: process.env.OLLAMA_MODEL || "qwen2.5:14b",
    cloudProvider:
      process.env.CLOUD_LLM_PROVIDER === "groq"
        ? "groq"
        : process.env.CLOUD_LLM_PROVIDER === "openrouter"
          ? "openrouter"
          : "gemini",
    geminiApiKey: process.env.GEMINI_API_KEY || undefined,
    geminiModel: process.env.GEMINI_MODEL || "gemini-2.0-flash",
    groqApiKey: process.env.GROQ_API_KEY || undefined,
    groqModel: process.env.GROQ_MODEL || "openai/gpt-oss-120b",
    openrouterApiKey: process.env.OPENROUTER_API_KEY || undefined,
    openrouterModel:
      process.env.OPENROUTER_MODEL || "google/gemini-2.0-flash-001",
    openrouterBaseUrl:
      process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1",
    internalDomains,
  };
}

function redactPrivateIps(text: string, privateIps: string[]): string {
  let sanitized = text;
  for (const ip of privateIps) {
    sanitized = sanitized.split(ip).join("[REDACTED_PRIVATE_IP]");
  }
  return sanitized;
}

export async function POST(request: Request) {
  const requestId = `req_${crypto.randomUUID()}`;
  const sessionCheck = await getCurrentAnalystSession();

  if (sessionCheck.status === "unauthenticated") {
    return NextResponse.json(
      { error: { code: "UNAUTHENTICATED", message: "Sesi tidak ditemukan.", requestId } },
      { status: 401 },
    );
  }
  if (sessionCheck.status === "inactive") {
    return NextResponse.json(
      { error: { code: "ACCOUNT_INACTIVE", message: sessionCheck.message, requestId } },
      { status: 403 },
    );
  }

  try {
    let rawBody: unknown;
    try { rawBody = await request.json(); }
    catch { return NextResponse.json({ error: { code: "VALIDATION_ERROR", message: "Data harus berupa JSON yang valid.", requestId } }, { status: 422 }); }
    const parsed = OsintRouteRequestSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: parsed.error.issues[0]?.message ?? "Input OSINT tidak valid.",
            details: parsed.error.issues.map((issue) => ({
              field: issue.path.join("."),
              issue: issue.message,
            })),
            requestId,
          },
        },
        { status: 422 },
      );
    }

    const indicator = normalizeIndicator(parsed.data.target);
    if (!indicator || indicator.kind === "hash") return NextResponse.json({ error: { code: "VALIDATION_ERROR", message: "Masukkan domain, IP, atau URL HTTP/HTTPS yang valid tanpa kredensial.", requestId } }, { status: 422 });
    const now = Date.now();
    const userId = sessionCheck.session.userId;
    const previous = huntLimits.get(userId);
    const limit = previous && previous.resetAt > now ? previous : { count: 0, resetAt: now + 60_000 };
    if (limit.count >= 5) return NextResponse.json({ error: { code: "RATE_LIMITED", message: "Maksimal lima pencarian per menit. Coba lagi setelah jeda.", requestId } }, { status: 429, headers: { "Retry-After": String(Math.ceil((limit.resetAt - now) / 1000)) } });
    if (huntLimits.size >= 1024) for (const [id, entry] of huntLimits) if (entry.resetAt <= now) huntLimits.delete(id);
    limit.count++; huntLimits.set(userId, limit);
    const localHunt = createLocalHunt(indicator);

    const routerConfig = buildSafeRouterConfig();
    const inspectionText = [
      refang(parsed.data.target),
      indicator.host,
      parsed.data.emailHeaders?.fromAddress ?? "",
      parsed.data.emailHeaders?.replyToAddress ?? "",
      ...(parsed.data.emailHeaders?.extractedUrls ?? []),
    ].join("\n");

    const sensitiveReport = detectSensitiveIndicators(
      inspectionText,
      routerConfig.internalDomains,
    );

    // Server-side classification guard: lock internal_sensitive or RFC1918 payloads to local Ollama policy.
    const routeDecision = classifyAndResolveRoute(
      {
        declaredClassification: parsed.data.declaredClassification,
        contentToInspect: inspectionText,
      },
      routerConfig,
    );

    let isSensitiveLocked = routeDecision.effectiveClassification === "internal_sensitive"
      || isReservedHost(indicator.host) || !!indicator.sensitiveUrl;
    // Full URL is only used by the deterministic matcher and public, passive API lookups.
    // DNS/RDAP and audit use the hostname, never a query string or fragment.
    const safeTarget = redactPrivateIps(indicator.host, sensitiveReport.privateIps);

    const analysis = await analyzeOsintPhishing(
      {
        target: indicator.host,
        protectedBrands: parsed.data.protectedBrands,
        // Never trigger external RDAP lookup if payload is classified internal_sensitive.
        includeRdap: isSensitiveLocked ? false : parsed.data.includeRdap,
        emailHeaders: parsed.data.emailHeaders,
      },
      {
        internalDomains: routerConfig.internalDomains,
        skipNetwork: isSensitiveLocked || !parsed.data.includeInfrastructure,
      },
    );

    if ([...analysis.dns.a, ...analysis.dns.aaaa].some(isReservedHost)) isSensitiveLocked = true;
    const externalAllowed = !isSensitiveLocked;
    const sourceResults = await queryHuntSources(indicator, parsed.data.sources, externalAllowed, { resolvedIps: [...analysis.dns.a, ...analysis.dns.aaaa] });
    const hunt = finishHuntReport(localHunt, analysis, sourceResults);
    if (isSensitiveLocked) hunt.limitations.push("Data internal atau URL dengan query/fragmen: seluruh lookup keluar dan AI dilewati; pencocokan lokal tetap berjalan.");
    const externalIntel = legacyIntel(sourceResults);
    // Staged hunt (pivot → correlate → AI → actor estimate). Deterministic stages also run when
    // external lookups are blocked; they then only use local matches.
    if (parsed.data.includeDeepHunt) {
      try {
        hunt.analysis = await runStagedHunt(hunt, analysis, { externalAllowed, includeAi: parsed.data.includeAi,
          classification: routeDecision.effectiveClassification, routerConfig, signal: request.signal });
      } catch {
        hunt.limitations.push("Threat hunting bertahap gagal dijalankan; hasil sumber dan pencocokan lokal tetap ditampilkan.");
      }
    }

    const aiSummary = parsed.data.includeAi && externalAllowed ? await summarizeScanReportWithAi(
      {
        module: "osint_phishing",
        classification: routeDecision.effectiveClassification,
        evidence: { analysis, externalIntel },
      },
      routerConfig,
    ) : null;

    const repo = getSocWorkspaceRepository();
    try { await repo.appendAuditLog({
      actorId: sessionCheck.session.userId,
      actorType: "user",
      action: "osint_phishing_scan_executed",
      resourceType: "osint_target",
      resourceId: analysis.etldPlusOne ?? safeTarget,
      dataClassification: isSensitiveLocked ? "internal_sensitive" : routeDecision.effectiveClassification,
      modelProvider: aiSummary?.provider ?? "deterministic",
      modelName: aiSummary?.modelName ?? "apt-matcher-v1",
      metadata: {
        actorRole: sessionCheck.session.role,
        escalatedFromPublic: routeDecision.escalatedFromPublic,
        blockedBySsrfGuard: analysis.blockedBySsrfGuard,
        riskScore: analysis.riskScore,
        verdict: analysis.verdict,
        privateIpRedactedCount: sensitiveReport.privateIps.length,
        externalSourcesUsed: externalIntel.sourcesUsed,
        aptMatchCount: hunt.aptMatches.length,
        aptDatasetVersion: hunt.dataset.version,
        huntEstimate: hunt.analysis ? { actorId: hunt.analysis.estimate.actorId, confidence: hunt.analysis.estimate.confidence,
          basis: hunt.analysis.estimate.basis, pivots: hunt.analysis.pivots.length, aiStatus: hunt.analysis.ai.status } : null,
      },
    }); } catch {
      createChildLogger({ route: "/api/modules/osint", requestId }).warn("OSINT audit storage unavailable");
      hunt.limitations.push("Pencarian selesai, tetapi audit belum tersimpan. Ekspor laporan dan hubungi Admin SOC.");
    }

    return NextResponse.json(
      {
        requestId,
        data: {
          analysis,
          externalIntel,
          aiSummary,
          hunt,
          aptMatches: hunt.aptMatches,
          evidence: hunt.evidence,
          sourceStatus: hunt.sourceStatus,
          guard: {
            declaredClassification: routeDecision.declaredClassification,
            effectiveClassification: isSensitiveLocked ? "internal_sensitive" : routeDecision.effectiveClassification,
            escalatedFromPublic: routeDecision.escalatedFromPublic,
            routedProvider: routeDecision.primary.provider,
            routedModel: routeDecision.primary.modelName,
            routeReason: routeDecision.routeReason,
            redactedPrivateIpCount: sensitiveReport.privateIps.length,
          },
        },
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    const message = "Gagal menjalankan analisis OSINT. Coba kembali atau hubungi Admin SOC dengan ID permintaan.";
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message, requestId } },
      { status: 500 },
    );
  }
}
