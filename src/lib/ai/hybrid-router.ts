import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModelV1 } from "ai";
import { getServerEnv, type CloudLlmProvider } from "@/lib/env";
import { createChildLogger } from "@/lib/logger";
import type { DataClassification } from "@/lib/schemas/security";

export type ModelProviderKind = "ollama" | "gemini" | "groq";

export interface ModelTarget {
  provider: ModelProviderKind;
  modelName: string;
  isLocal: boolean;
}

export interface HybridRouterConfig {
  ollamaBaseUrl: string;
  ollamaModel: string;
  cloudProvider: CloudLlmProvider;
  geminiApiKey?: string;
  geminiModel: string;
  groqApiKey?: string;
  groqModel: string;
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
  | "CLOUD_BLOCKED_FOR_SENSITIVE";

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
    ollamaBaseUrl: env.OLLAMA_BASE_URL,
    ollamaModel: env.OLLAMA_MODEL,
    cloudProvider: env.CLOUD_LLM_PROVIDER,
    geminiApiKey: env.GEMINI_API_KEY,
    geminiModel: env.GEMINI_MODEL,
    groqApiKey: env.GROQ_API_KEY,
    groqModel: env.GROQ_MODEL,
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

function resolveConfiguredCloudTarget(config: HybridRouterConfig): ModelTarget | null {
  if (config.cloudProvider === "gemini" && config.geminiApiKey) {
    return {
      provider: "gemini",
      modelName: config.geminiModel,
      isLocal: false,
    };
  }
  if (config.cloudProvider === "groq" && config.groqApiKey) {
    return {
      provider: "groq",
      modelName: config.groqModel,
      isLocal: false,
    };
  }
  return null;
}

export function classifyAndResolveRoute(
  input: HybridRouteInput,
  config: HybridRouterConfig = loadHybridRouterConfigFromEnv(),
): HybridRouteDecision {
  const sensitiveReport = detectSensitiveIndicators(
    input.contentToInspect,
    config.internalDomains,
  );
  const ollamaTarget = buildOllamaTarget(config);

  const mustForceLocal =
    input.declaredClassification === "internal_sensitive" ||
    sensitiveReport.hasSensitiveData;

  if (mustForceLocal) {
    const escalatedFromPublic =
      input.declaredClassification === "public_ioc" &&
      sensitiveReport.hasSensitiveData;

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
        : "Declared internal_sensitive; locked strictly to local Ollama.",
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

    if (decision.effectiveClassification === "internal_sensitive" || !decision.fallback) {
      routerLogger.error(
        {
          provider: decision.primary.provider,
          modelName: decision.primary.modelName,
          classification: decision.effectiveClassification,
          errorMessage,
        },
        "Local model execution failed under fail-closed policy",
      );

      throw new HybridRouterError(
        "LOCAL_MODEL_UNAVAILABLE",
        `Local Ollama model (${decision.primary.modelName}) failed for ${decision.effectiveClassification} payload: ${errorMessage}`,
        primaryError,
      );
    }

    routerLogger.warn(
      {
        failedProvider: decision.primary.provider,
        fallbackProvider: decision.fallback.provider,
        errorMessage,
      },
      "Cloud provider failed on public_ioc; falling back to local Ollama",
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
        `Cloud (${decision.primary.provider}) failed (${errorMessage}) and local Ollama fallback failed (${fallbackMessage}).`,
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
        "CLOUD_BLOCKED_FOR_SENSITIVE",
        "GEMINI_API_KEY is missing.",
      );
    }
    const google = createGoogleGenerativeAI({ apiKey: config.geminiApiKey });
    return google(target.modelName);
  }

  if (!config.groqApiKey) {
    throw new HybridRouterError(
      "CLOUD_BLOCKED_FOR_SENSITIVE",
      "GROQ_API_KEY is missing.",
    );
  }
  const groq = createGroq({ apiKey: config.groqApiKey });
  return groq(target.modelName);
}
