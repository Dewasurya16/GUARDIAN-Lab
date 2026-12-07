import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModelV1 } from "ai";
import {
  getServerEnv,
  type AiRoutingMode,
  type CloudLlmProvider,
} from "@/lib/env";
import { createChildLogger } from "@/lib/logger";
import type { DataClassification } from "@/lib/schemas/security";

export type ModelProviderKind = "ollama" | "gemini" | "groq" | "openrouter";

export interface ModelTarget {
  provider: ModelProviderKind;
  modelName: string;
  isLocal: boolean;
}

export interface HybridRouterConfig {
  routingMode?: AiRoutingMode;
  ollamaBaseUrl: string;
  ollamaModel: string;
  cloudProvider: CloudLlmProvider;
  geminiApiKey?: string;
  geminiModel: string;
  groqApiKey?: string;
  groqModel: string;
  openrouterApiKey?: string;
  openrouterModel?: string;
  openrouterBaseUrl?: string;
  internalDomains: string[];
}

export interface SensitiveIndicatorReport {
  hasSensitiveData: boolean;
  privateIps: string[];
  internalDomains: string[];
  reasons: string[];
}

export interface HybridRouteInput {
  declaredClassification: DataClassification;
  contentToInspect: string;
}

export interface HybridRouteDecision {
  declaredClassification: DataClassification;
  effectiveClassification: DataClassification;
  escalatedFromPublic: boolean;
  primary: ModelTarget;
  fallback: ModelTarget | null;
  sensitiveReport: SensitiveIndicatorReport;
  routeReason: string;
}

export interface HybridExecutionInput<T> extends HybridRouteInput {
  runWithTarget: (target: ModelTarget) => Promise<T>;
}

export interface HybridExecutionResult<T> {
  value: T;
  decision: HybridRouteDecision;
  routedTarget: ModelTarget;
  fallbackUsed: boolean;
  fallbackReason?: string;
}

export type HybridRouterErrorCode =
  | "LOCAL_MODEL_UNAVAILABLE"
  | "ALL_PROVIDERS_UNAVAILABLE"
  | "CLOUD_BLOCKED_FOR_SENSITIVE"
  | "CLOUD_PROVIDER_UNCONFIGURED";

export class HybridRouterError extends Error {
  public readonly code: HybridRouterErrorCode;

  constructor(code: HybridRouterErrorCode, message: string, cause?: unknown) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = "HybridRouterError";
    this.code = code;
  }
}

const RESERVED_INTERNAL_SUFFIXES = [
  "internal",
  "local",
  "corp",
  "lan",
  "intranet",
  "home.arpa",
] as const;

const IPV4_CANDIDATE_REGEX = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
const IPV6_CANDIDATE_REGEX =
  /(?<![a-zA-Z0-9:])(?:(?:[0-9a-fA-F]{1,4}:){2,7}[0-9a-fA-F]{0,4}|::1|fe80:[0-9a-fA-F:]+|f[cd][0-9a-fA-F]{2}:[0-9a-fA-F:]+)(?![a-zA-Z0-9:])/gi;
const HOSTNAME_CANDIDATE_REGEX =
  /\b(?:localhost|(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,24})\b/g;

const routerLogger = createChildLogger({ component: "hybrid-router" });

export function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split(".");
  if (parts.length !== 4) {
    return false;
  }

  const octets = parts.map((segment) => Number(segment));
  if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }

  const a = octets[0] ?? -1;
  const b = octets[1] ?? -1;

  if (a === 10) return true; // RFC1918 10.0.0.0/8
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918 172.16.0.0/12
  if (a === 192 && b === 168) return true; // RFC1918 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // RFC6598 CGNAT 100.64.0.0/10
  if (a === 127) return true; // Loopback 127.0.0.0/8
  if (a === 169 && b === 254) return true; // Link-local / Cloud metadata 169.254.0.0/16
  if (a === 0) return true; // Unspecified 0.0.0.0/8

  return false;
}

export function isPrivateOrReservedIpv6(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  if (normalized === "::1" || normalized === "::") {
    return true;
  }
  if (/^f[cd][0-9a-f]{2}:/.test(normalized)) {
    return true; // IPv6 ULA fc00::/7
  }
  if (/^fe[89ab][0-9a-f]:/.test(normalized)) {
    return true; // IPv6 link-local fe80::/10
  }
  return false;
}

function isInternalDomain(hostname: string, configuredDomains: string[]): boolean {
  const normalized = hostname.toLowerCase().replace(/\.+$/, "");
  if (normalized === "localhost") {
    return true;
  }

  for (const suffix of RESERVED_INTERNAL_SUFFIXES) {
    if (normalized === suffix || normalized.endsWith(`.${suffix}`)) {
      return true;
    }
  }

  for (const internalDomain of configuredDomains) {
    const clean = internalDomain.toLowerCase().replace(/^\.+|\.+$/g, "");
    if (!clean) continue;
    if (normalized === clean || normalized.endsWith(`.${clean}`)) {
      return true;
    }
  }

  return false;
}

export function detectSensitiveIndicators(
  text: string,
  internalDomains: string[] = [],
): SensitiveIndicatorReport {
  const privateIpSet = new Set<string>();
  const internalDomainSet = new Set<string>();
  const reasons: string[] = [];

  for (const match of text.matchAll(IPV4_CANDIDATE_REGEX)) {
    const candidate = match[0];
    if (isPrivateOrReservedIpv4(candidate)) {
      privateIpSet.add(candidate);
    }
  }

  for (const match of text.matchAll(IPV6_CANDIDATE_REGEX)) {
    const candidate = match[0].toLowerCase();
    if (isPrivateOrReservedIpv6(candidate)) {
      privateIpSet.add(candidate);
    }
  }

  for (const match of text.matchAll(HOSTNAME_CANDIDATE_REGEX)) {
    const candidate = match[0].toLowerCase();
    if (isInternalDomain(candidate, internalDomains)) {
      internalDomainSet.add(candidate);
    }
  }

  const privateIps = Array.from(privateIpSet);
  const detectedInternalDomains = Array.from(internalDomainSet);

  if (privateIps.length > 0) {
    reasons.push(`Detected private/reserved IP indicators (${privateIps.length})`);
  }
  if (detectedInternalDomains.length > 0) {
    reasons.push(
      `Detected internal institutional domains (${detectedInternalDomains.length})`,
    );
  }

  return {
    hasSensitiveData: privateIps.length > 0 || detectedInternalDomains.length > 0,
    privateIps,
    internalDomains: detectedInternalDomains,
    reasons,
  };
}

export function loadHybridRouterConfigFromEnv(): HybridRouterConfig {
  const env = getServerEnv();
  return {
    routingMode: env.AI_ROUTING_MODE,
    ollamaBaseUrl: env.OLLAMA_BASE_URL,
    ollamaModel: env.OLLAMA_MODEL,
    cloudProvider: env.CLOUD_LLM_PROVIDER,
    geminiApiKey: env.GEMINI_API_KEY,
    geminiModel: env.GEMINI_MODEL,
    groqApiKey: env.GROQ_API_KEY,
    groqModel: env.GROQ_MODEL,
    openrouterApiKey: env.OPENROUTER_API_KEY,
    openrouterModel: env.OPENROUTER_MODEL,
    openrouterBaseUrl: env.OPENROUTER_BASE_URL,
    internalDomains: env.INTERNAL_DOMAINS,
  };
}

function buildOllamaTarget(config: HybridRouterConfig): ModelTarget {
  return {
    provider: "ollama",
    modelName: config.ollamaModel,
    isLocal: true,
  };
}

function buildCloudTargetForProvider(
  provider: CloudLlmProvider,
  config: HybridRouterConfig,
): ModelTarget | null {
  if (provider === "gemini" && config.geminiApiKey) {
    return {
      provider: "gemini",
      modelName: config.geminiModel,
      isLocal: false,
    };
  }
  if (provider === "groq" && config.groqApiKey) {
    return {
      provider: "groq",
      modelName: config.groqModel,
      isLocal: false,
    };
  }
  if (provider === "openrouter" && config.openrouterApiKey) {
    return {
      provider: "openrouter",
      modelName: config.openrouterModel ?? "google/gemini-2.0-flash-001",
      isLocal: false,
    };
  }
  return null;
}

function resolveConfiguredCloudTarget(config: HybridRouterConfig): ModelTarget | null {
  return buildCloudTargetForProvider(config.cloudProvider, config);
}

function resolveFallbackCloudTarget(
  config: HybridRouterConfig,
  excludeProvider: CloudLlmProvider,
): ModelTarget | null {
  const candidates: CloudLlmProvider[] = ["groq", "openrouter", "gemini"];
  for (const candidate of candidates) {
    if (candidate === excludeProvider) continue;
    const target = buildCloudTargetForProvider(candidate, config);
    if (target) {
      return target;
    }
  }
  return null;
}

export function classifyAndResolveRoute(
  input: HybridRouteInput,
  config: HybridRouterConfig = loadHybridRouterConfigFromEnv(),
): HybridRouteDecision {
  const routingMode: AiRoutingMode = config.routingMode ?? "hybrid";
  const sensitiveReport = detectSensitiveIndicators(
    input.contentToInspect,
    config.internalDomains,
  );
  const escalatedFromPublic =
    input.declaredClassification === "public_ioc" && sensitiveReport.hasSensitiveData;
  const effectiveClassification: DataClassification =
    input.declaredClassification === "internal_sensitive" ||
    sensitiveReport.hasSensitiveData
      ? "internal_sensitive"
      : "public_ioc";

  const ollamaTarget = buildOllamaTarget(config);
  // Checked before the routing mode: cloud_only chooses the provider for public data only. Sensitive or
  // private-network payloads never leave the host, whatever the mode (UU PDP Pasal 56; review finding T3).
  const mustForceLocal = effectiveClassification === "internal_sensitive";

  if (mustForceLocal) {
    return {
      declaredClassification: input.declaredClassification,
      effectiveClassification: "internal_sensitive",
      escalatedFromPublic,
      primary: ollamaTarget,
      // Never allow cloud fallback for sensitive or private-network payloads.
      fallback: null,
      sensitiveReport,
      routeReason: escalatedFromPublic
        ? `Auto-escalated from public_ioc to local Ollama: ${sensitiveReport.reasons.join("; ")}`
        : `Declared internal_sensitive; locked strictly to local Ollama${routingMode === "cloud_only" ? " (cloud_only mode never applies to sensitive data)" : ""}.`,
    };
  }

  if (routingMode === "cloud_only") {
    const primaryCloud =
      resolveConfiguredCloudTarget(config) ??
      resolveFallbackCloudTarget(config, config.cloudProvider);

    if (!primaryCloud) {
      throw new HybridRouterError(
        "CLOUD_PROVIDER_UNCONFIGURED",
        "AI_ROUTING_MODE=cloud_only requires at least one configured cloud API key (GROQ_API_KEY, OPENROUTER_API_KEY, or GEMINI_API_KEY).",
      );
    }

    const fallbackCloud = resolveFallbackCloudTarget(
      config,
      primaryCloud.provider as CloudLlmProvider,
    );

    return {
      declaredClassification: input.declaredClassification,
      effectiveClassification,
      escalatedFromPublic,
      primary: primaryCloud,
      fallback: fallbackCloud,
      sensitiveReport,
      routeReason: fallbackCloud
        ? `Cloud-only mode active: routed to ${primaryCloud.provider} with ${fallbackCloud.provider} fallback.`
        : `Cloud-only mode active: routed directly to ${primaryCloud.provider}.`,
    };
  }

  const cloudTarget = resolveConfiguredCloudTarget(config);
  if (!cloudTarget) {
    return {
      declaredClassification: input.declaredClassification,
      effectiveClassification: "public_ioc",
      escalatedFromPublic: false,
      primary: ollamaTarget,
      fallback: null,
      sensitiveReport,
      routeReason: `Cloud provider (${config.cloudProvider}) API key is not configured; using local Ollama.`,
    };
  }

  return {
    declaredClassification: input.declaredClassification,
    effectiveClassification: "public_ioc",
    escalatedFromPublic: false,
    primary: cloudTarget,
    fallback: ollamaTarget,
    sensitiveReport,
    routeReason: `Verified public_ioc routed to ${cloudTarget.provider} with local Ollama fallback.`,
  };
}

export async function executeWithHybridRouter<T>(
  input: HybridExecutionInput<T>,
  config: HybridRouterConfig = loadHybridRouterConfigFromEnv(),
): Promise<HybridExecutionResult<T>> {
  const decision = classifyAndResolveRoute(input, config);

  if (decision.escalatedFromPublic) {
    routerLogger.warn(
      {
        declaredClassification: decision.declaredClassification,
        effectiveClassification: decision.effectiveClassification,
        reasons: decision.sensitiveReport.reasons,
      },
      "Payload auto-escalated to internal_sensitive and locked to local Ollama",
    );
  }

  try {
    const value = await input.runWithTarget(decision.primary);
    return {
      value,
      decision,
      routedTarget: decision.primary,
      fallbackUsed: false,
    };
  } catch (primaryError) {
    const errorMessage =
      primaryError instanceof Error ? primaryError.message : String(primaryError);
    const routingMode: AiRoutingMode = config.routingMode ?? "hybrid";
    const mustFailClosedLocal = decision.effectiveClassification === "internal_sensitive";

    if (mustFailClosedLocal || !decision.fallback) {
      routerLogger.error(
        {
          provider: decision.primary.provider,
          modelName: decision.primary.modelName,
          classification: decision.effectiveClassification,
          routingMode,
          errorMessage,
        },
        decision.primary.isLocal
          ? "Local model execution failed under fail-closed policy"
          : "Cloud model execution failed with no fallback provider configured",
      );

      throw new HybridRouterError(
        decision.primary.isLocal
          ? "LOCAL_MODEL_UNAVAILABLE"
          : "ALL_PROVIDERS_UNAVAILABLE",
        decision.primary.isLocal
          ? `Local Ollama model (${decision.primary.modelName}) failed for ${decision.effectiveClassification} payload: ${errorMessage}`
          : `Cloud provider (${decision.primary.provider}) failed (${errorMessage}) with no fallback available.`,
        primaryError,
      );
    }

    routerLogger.warn(
      {
        failedProvider: decision.primary.provider,
        fallbackProvider: decision.fallback.provider,
        routingMode,
        errorMessage,
      },
      "Primary model provider failed; switching to configured fallback provider",
    );

    try {
      const value = await input.runWithTarget(decision.fallback);
      return {
        value,
        decision,
        routedTarget: decision.fallback,
        fallbackUsed: true,
        fallbackReason: errorMessage,
      };
    } catch (fallbackError) {
      const fallbackMessage =
        fallbackError instanceof Error ? fallbackError.message : String(fallbackError);

      throw new HybridRouterError(
        "ALL_PROVIDERS_UNAVAILABLE",
        `Primary (${decision.primary.provider}) failed (${errorMessage}) and fallback (${decision.fallback.provider}) failed (${fallbackMessage}).`,
        fallbackError,
      );
    }
  }
}

export function createLanguageModelForTarget(
  target: ModelTarget,
  config: HybridRouterConfig = loadHybridRouterConfigFromEnv(),
): LanguageModelV1 {
  if (target.provider === "ollama") {
    const ollama = createOpenAICompatible({
      name: "ollama",
      baseURL: config.ollamaBaseUrl,
      apiKey: "ollama-local",
    });
    return ollama(target.modelName);
  }

  if (target.provider === "gemini") {
    if (!config.geminiApiKey) {
      throw new HybridRouterError(
        "CLOUD_PROVIDER_UNCONFIGURED",
        "GEMINI_API_KEY is missing.",
      );
    }
    const google = createGoogleGenerativeAI({ apiKey: config.geminiApiKey });
    return google(target.modelName);
  }

  if (target.provider === "openrouter") {
    if (!config.openrouterApiKey) {
      throw new HybridRouterError(
        "CLOUD_PROVIDER_UNCONFIGURED",
        "OPENROUTER_API_KEY is missing.",
      );
    }
    const openrouter = createOpenAICompatible({
      name: "openrouter",
      baseURL: config.openrouterBaseUrl ?? "https://openrouter.ai/api/v1",
      apiKey: config.openrouterApiKey,
      headers: {
        "HTTP-Referer": "http://localhost:3000",
        "X-Title": "GUARDIANS Super App",
      },
    });
    return openrouter(target.modelName);
  }

  if (!config.groqApiKey) {
    throw new HybridRouterError(
      "CLOUD_PROVIDER_UNCONFIGURED",
      "GROQ_API_KEY is missing.",
    );
  }
  const groq = createGroq({ apiKey: config.groqApiKey });
  return groq(target.modelName);
}
