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
import {
  analyzeOsintPhishing,
  applyExternalThreatIntelToAnalysis,
} from "@/lib/tools/osint-phishing";
import { enrichOsintWithThreatApis } from "@/lib/tools/threat-intel-enrichment";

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
        message: "Masukkan URL, domain, alamat email, atau isi email mentah (.eml) terlebih dahulu.",
      });
    }
  });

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
    const rawBody: unknown = await request.json();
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

    const routerConfig = buildSafeRouterConfig();
    const inspectionText = [
      parsed.data.target,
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

    // Server-side classification guard: lock internal_sensitive or RFC1918 payloads to local Ollama policy.
    const routeDecision = classifyAndResolveRoute(
      {
        declaredClassification: parsed.data.declaredClassification,
        contentToInspect: inspectionText,
      },
      routerConfig,
    );

    const isSensitiveLocked =
      routeDecision.effectiveClassification === "internal_sensitive";

    const safeTarget = sensitiveReport.privateIps.length > 0
      ? redactPrivateIps(parsed.data.target, sensitiveReport.privateIps)
      : parsed.data.target;

    const baseAnalysis = await analyzeOsintPhishing(
      {
        target: parsed.data.target,
        rawEmail: parsed.data.rawEmail,
        subject: parsed.data.subject,
        bodyText: parsed.data.bodyText,
        protectedBrands: parsed.data.protectedBrands,
        // Never trigger external RDAP lookup if payload is classified internal_sensitive.
        includeRdap: isSensitiveLocked ? false : parsed.data.includeRdap,
        emailHeaders: parsed.data.emailHeaders,
      },
      {
        internalDomains: routerConfig.internalDomains,
      },
    );

    const externalIntel =
      !baseAnalysis.blockedBySsrfGuard &&
      !isSensitiveLocked &&
      baseAnalysis.normalizedDomain
        ? await enrichOsintWithThreatApis(
            baseAnalysis.normalizedDomain,
            /^\d{1,3}(\.\d{1,3}){3}$/.test(baseAnalysis.normalizedDomain),
          )
        : null;

    const analysis = applyExternalThreatIntelToAnalysis(baseAnalysis, externalIntel);

    const aiSummary = await summarizeScanReportWithAi(
      {
        module: "osint_phishing",
        classification: routeDecision.effectiveClassification,
        evidence: { analysis, externalIntel },
      },
      routerConfig,
    );

    const repo = getSocWorkspaceRepository();
    await repo.appendAuditLog({
      actorId: sessionCheck.session.userId,
      actorType: "user",
      action: "osint_phishing_scan_executed",
      resourceType: "osint_target",
      resourceId: analysis.etldPlusOne ?? safeTarget,
      dataClassification: routeDecision.effectiveClassification,
      modelProvider: aiSummary.provider,
      modelName: aiSummary.modelName,
      metadata: {
        actorRole: sessionCheck.session.role,
        escalatedFromPublic: routeDecision.escalatedFromPublic,
        blockedBySsrfGuard: analysis.blockedBySsrfGuard,
        riskScore: analysis.riskScore,
        verdict: analysis.verdict,
        privateIpRedactedCount: sensitiveReport.privateIps.length,
        externalSourcesUsed: externalIntel?.sourcesUsed ?? [],
      },
    });

    return NextResponse.json(
      {
        requestId,
        data: {
          analysis,
          externalIntel,
          aiSummary,
          guard: {
            declaredClassification: routeDecision.declaredClassification,
            effectiveClassification: routeDecision.effectiveClassification,
            escalatedFromPublic: routeDecision.escalatedFromPublic,
            routedProvider: routeDecision.primary.provider,
            routedModel: routeDecision.primary.modelName,
            routeReason: routeDecision.routeReason,
            redactedPrivateIpCount: sensitiveReport.privateIps.length,
          },
        },
      },
      { status: 200 },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal menjalankan analisis OSINT.";
    return NextResponse.json(
      { error: { code: "INTERNAL_ERROR", message, requestId } },
      { status: 500 },
    );
  }
}
