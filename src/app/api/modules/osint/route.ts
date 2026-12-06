import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { recordCompletedScanJob } from "@/features/soc-workspace/scan-history";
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
import {
  analyzeOsintPhishing,
  applyExternalThreatIntelToAnalysis,
} from "@/lib/tools/osint-phishing";
import { enrichOsintWithThreatApis } from "@/lib/tools/threat-intel-enrichment";
import { isReservedHost, normalizeIndicator, refang } from "@/lib/tools/apt-indicator";
import { createLocalHunt } from "@/lib/tools/apt-matcher";
import { huntSourceConfigs, legacyIntel, queryHuntSources } from "@/lib/tools/hunt-sources";
import { finishHuntReport } from "@/lib/tools/apt-hunt-report";
import { runStagedHunt } from "@/lib/tools/apt-hunt-pipeline";
import { createChildLogger } from "@/lib/logger";

export const runtime = "nodejs";

const OsintRouteRequestSchema = z
  .object({
    target: z.string().trim().max(2048).optional().default(""),
    rawEmail: z.string().max(100_000).optional(),
    subject: z.string().trim().max(500).optional(),
    bodyText: z.string().max(50_000).optional(),
    declaredClassification: DataClassificationSchema.default("public_ioc"),
    protectedBrands: z.array(z.string().trim().min(1)).max(50).default([]),
    includeRdap: z.boolean().default(true),
    includeInfrastructure: z.boolean().default(true),
    includeAi: z.boolean().default(false),
    includeDeepHunt: z.boolean().default(true),
    sources: z
      .array(z.enum(["threatfox", "urlhaus", "urlscan", "virustotal", "abuseipdb"]))
      .max(5)
      .default(["threatfox", "urlhaus", "urlscan", "virustotal", "abuseipdb"]),
    emailHeaders: EmailHeaderAuthSchema.optional(),
  })
  .superRefine((data, ctx) => {
    const hasAnyInput = Boolean(
      data.target.trim() ||
        data.rawEmail?.trim() ||
        data.emailHeaders?.fromAddress ||
        data.subject?.trim() ||
        data.bodyText?.trim(),
    );
    if (!hasAnyInput) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["target"],
        message:
          "Masukkan URL, domain, alamat email, atau isi email mentah (.eml) terlebih dahulu.",
      });
    }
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

const DIRECT_EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const MAILBOX_EMAIL_REGEX = /<\s*[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\s*>/;

function isDirectEmailTarget(rawValue: string): boolean {
  const cleaned = refang(rawValue).trim();
  if (!cleaned || /^[a-z][a-z0-9+.-]*:\/\//i.test(cleaned)) {
    return false;
  }
  const withoutMailto = cleaned.replace(/^mailto:/i, "").trim();
  return DIRECT_EMAIL_REGEX.test(withoutMailto) || MAILBOX_EMAIL_REGEX.test(withoutMailto);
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

    const isDirectEmail = isDirectEmailTarget(parsed.data.target);
    const isPhishingEmailMode = Boolean(
      isDirectEmail ||
        parsed.data.rawEmail?.trim() ||
        parsed.data.subject?.trim() ||
        parsed.data.bodyText?.trim() ||
        parsed.data.emailHeaders?.fromAddress,
    );
    const indicator =
      !isDirectEmail && parsed.data.target.trim()
        ? normalizeIndicator(parsed.data.target)
        : null;
    if (!isPhishingEmailMode && (!indicator || indicator.kind === "hash")) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message:
              "Masukkan alamat email pengirim, domain, IP, atau URL HTTP/HTTPS yang valid tanpa kredensial.",
            requestId,
          },
        },
        { status: 422 },
      );
    }
    const now = Date.now();
    const userId = sessionCheck.session.userId;
    const previous = huntLimits.get(userId);
    const limit =
      previous && previous.resetAt > now
        ? previous
        : { count: 0, resetAt: now + 60_000 };
    if (limit.count >= 5) {
      return NextResponse.json(
        {
          error: {
            code: "RATE_LIMITED",
            message: "Maksimal lima pencarian per menit. Coba lagi setelah jeda.",
            requestId,
          },
        },
        {
          status: 429,
          headers: { "Retry-After": String(Math.ceil((limit.resetAt - now) / 1000)) },
        },
      );
    }
    if (huntLimits.size >= 1024) {
      for (const [id, entry] of huntLimits) {
        if (entry.resetAt <= now) huntLimits.delete(id);
      }
    }
    limit.count++;
    huntLimits.set(userId, limit);
    const localHunt = indicator ? createLocalHunt(indicator) : null;

    const routerConfig = buildSafeRouterConfig();
    const inspectionText = [
      refang(parsed.data.target),
      indicator?.host ?? "",
      parsed.data.subject ?? "",
      parsed.data.bodyText ?? "",
      parsed.data.rawEmail ? parsed.data.rawEmail.slice(0, 8_000) : "",
      parsed.data.emailHeaders?.fromAddress ?? "",
      parsed.data.emailHeaders?.replyToAddress ?? "",
      ...(parsed.data.emailHeaders?.extractedUrls ?? []),
    ].join("\n");

    const sensitiveReport = detectSensitiveIndicators(
      inspectionText,
      routerConfig.internalDomains,
    );

    const routeDecision = classifyAndResolveRoute(
      {
        declaredClassification: parsed.data.declaredClassification,
        contentToInspect: inspectionText,
      },
      routerConfig,
    );

    let isSensitiveLocked =
      routeDecision.effectiveClassification === "internal_sensitive" ||
      (indicator ? isReservedHost(indicator.host) || !!indicator.sensitiveUrl : false);
    const safeTarget = redactPrivateIps(
      indicator?.host ?? parsed.data.target ?? "email-analysis",
      sensitiveReport.privateIps,
    );

    const baseAnalysis = await analyzeOsintPhishing(
      {
        target: isPhishingEmailMode
          ? parsed.data.target
          : (indicator?.host ?? parsed.data.target),
        rawEmail: parsed.data.rawEmail,
        subject: parsed.data.subject,
        bodyText: parsed.data.bodyText,
        protectedBrands: parsed.data.protectedBrands,
        includeRdap: isSensitiveLocked ? false : parsed.data.includeRdap,
        emailHeaders: parsed.data.emailHeaders,
      },
      {
        internalDomains: routerConfig.internalDomains,
        skipNetwork: isSensitiveLocked || !parsed.data.includeInfrastructure,
      },
    );

    if ([...baseAnalysis.dns.a, ...baseAnalysis.dns.aaaa].some(isReservedHost)) {
      isSensitiveLocked = true;
    }
    const externalAllowed = !isSensitiveLocked && !baseAnalysis.blockedBySsrfGuard;

    let hunt = null as ReturnType<typeof finishHuntReport> | null;
    let externalIntel = null as ReturnType<typeof legacyIntel> | null;

    if (indicator && localHunt) {
      const sourceResults = await queryHuntSources(
        indicator,
        parsed.data.sources,
        externalAllowed,
        { resolvedIps: [...baseAnalysis.dns.a, ...baseAnalysis.dns.aaaa] },
      );
      hunt = finishHuntReport(localHunt, baseAnalysis, sourceResults);
      if (isSensitiveLocked) {
        hunt.limitations.push(
          "Data internal atau URL dengan query/fragmen: seluruh lookup keluar dan AI dilewati; pencocokan lokal tetap berjalan.",
        );
      }
      externalIntel = legacyIntel(sourceResults);
      if (parsed.data.includeDeepHunt) {
        try {
          hunt.analysis = await runStagedHunt(hunt, baseAnalysis, {
            externalAllowed,
            includeAi: parsed.data.includeAi,
            classification: routeDecision.effectiveClassification,
            routerConfig,
            signal: request.signal,
          });
        } catch {
          hunt.limitations.push(
            "Threat hunting bertahap gagal dijalankan; hasil sumber dan pencocokan lokal tetap ditampilkan.",
          );
        }
      }
    } else if (externalAllowed && baseAnalysis.normalizedDomain) {
      externalIntel = await enrichOsintWithThreatApis(
        baseAnalysis.normalizedDomain,
        /^\d{1,3}(\.\d{1,3}){3}$/.test(baseAnalysis.normalizedDomain),
      );
    }

    const analysis =
      isPhishingEmailMode && typeof applyExternalThreatIntelToAnalysis === "function"
        ? applyExternalThreatIntelToAnalysis(baseAnalysis, externalIntel)
        : baseAnalysis;

    const shouldRunAi = isPhishingEmailMode
      ? externalAllowed
      : parsed.data.includeAi && externalAllowed;
    const aiSummary = shouldRunAi
      ? await summarizeScanReportWithAi(
          {
            module: "osint_phishing",
            classification: routeDecision.effectiveClassification,
            evidence: { analysis, externalIntel },
          },
          routerConfig,
        )
      : null;

    // Store summary plus structured non-body analysis snapshot (never raw email text).
    const phishingMode = isPhishingEmailMode ? "email" : "domain";
    await recordCompletedScanJob({
      module: "osint_phishing",
      queueName: "guardians-osint",
      jobId: requestId,
      requestedBy: sessionCheck.session.userId,
      payload: { target: safeTarget, mode: phishingMode },
      result: {
        module: "osint_phishing",
        phishing: {
          target: safeTarget,
          domain: analysis.etldPlusOne ?? analysis.normalizedDomain ?? null,
          verdict: analysis.verdict,
          riskScore: analysis.riskScore,
          mode: phishingMode,
        },
        ...(!isSensitiveLocked
          ? {
              phishingSnapshot: {
                analysis,
                externalIntel,
                aiSummary,
              },
            }
          : {}),
      },
    });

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
        externalSourcesUsed: externalIntel?.sourcesUsed ?? [],
        aptMatchCount: hunt?.aptMatches.length ?? 0,
        aptDatasetVersion: hunt?.dataset.version ?? null,
        huntEstimate: hunt?.analysis
          ? {
              actorId: hunt.analysis.estimate.actorId,
              confidence: hunt.analysis.estimate.confidence,
              basis: hunt.analysis.estimate.basis,
              pivots: hunt.analysis.pivots.length,
              aiStatus: hunt.analysis.ai.status,
            }
          : null,
      },
    }); } catch {
      createChildLogger({ route: "/api/modules/osint", requestId }).warn("OSINT audit storage unavailable");
      hunt?.limitations.push("Pencarian selesai, tetapi audit belum tersimpan. Ekspor laporan dan hubungi Admin SOC.");
    }

    return NextResponse.json(
      {
        requestId,
        data: {
          analysis,
          externalIntel,
          aiSummary,
          hunt,
          aptMatches: hunt?.aptMatches ?? [],
          evidence: hunt?.evidence ?? [],
          sourceStatus: hunt?.sourceStatus ?? [],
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
