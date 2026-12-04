import dns from "node:dns/promises";
import { parse as parseTld } from "tldts";
import { z } from "zod";
import type {
  DnsRecordsSummary,
  EmailPhishingAssessment,
  OsintDnsResolverPort,
  OsintPhishingResult,
  OsintRdapClientPort,
  RdapSummary,
  TyposquattingFinding,
} from "@/features/osint-phishing/types";
import {
  detectSensitiveIndicators,
  isPrivateOrReservedIpv4,
  isPrivateOrReservedIpv6,
} from "@/lib/ai/hybrid-router";
import {
  EmailHeaderAuthSchema,
  IocVerdictSchema,
  type EmailHeaderAuth,
  type IocVerdict,
} from "@/lib/schemas/security";

export const OsintPhishingInputSchema = z.object({
  target: z.string().trim().min(1).max(2048),
  protectedBrands: z.array(z.string().trim().min(1)).max(50).default([]),
  includeRdap: z.boolean().default(true),
  emailHeaders: EmailHeaderAuthSchema.optional(),
});

export const OsintPhishingResultSchema = z.object({
  target: z.string(),
  normalizedDomain: z.string().nullable(),
  etldPlusOne: z.string().nullable(),
  subdomain: z.string().nullable(),
  isPublicSuffixValid: z.boolean(),
  blockedBySsrfGuard: z.boolean(),
  blockReason: z.string().optional(),
  dns: z.object({
    a: z.array(z.string()),
    aaaa: z.array(z.string()),
    mx: z.array(z.object({ exchange: z.string(), priority: z.number() })),
    txt: z.array(z.string()),
  }),
  rdap: z
    .object({
      handle: z.string().optional(),
      registrar: z.string().optional(),
      registrationDate: z.string().optional(),
      expirationDate: z.string().optional(),
      statuses: z.array(z.string()),
    })
    .nullable(),
  typosquatting: z.object({
    isSuspected: z.boolean(),
    matchedBrand: z.string().nullable(),
    editDistance: z.number().nullable(),
    signals: z.array(z.string()),
  }),
  emailAssessment: z
    .object({
      replyToMismatch: z.boolean(),
      authFailures: z.array(z.string()),
      extractedUrlCount: z.number().int().nonnegative(),
      attachmentHashCount: z.number().int().nonnegative(),
      riskBoost: z.number().int().nonnegative(),
    })
    .optional(),
  riskScore: z.number().int().min(0).max(100),
  verdict: IocVerdictSchema,
  warnings: z.array(z.string()),
  lookupStatus: z.object({ dns: z.enum(["ok", "empty", "partial", "error", "skipped"]), rdap: z.enum(["ok", "error", "skipped"]) }).optional(),
});

export interface DomainIntelligence {
  hostname: string | null;
  etldPlusOne: string | null;
  subdomain: string | null;
  isIp: boolean;
  isPublicSuffixValid: boolean;
}

export interface OsintToolDeps {
  dnsResolver?: OsintDnsResolverPort;
  rdapClient?: OsintRdapClientPort;
  internalDomains?: string[];
  skipNetwork?: boolean;
  dnsTimeoutMs?: number;
}

const SUSPICIOUS_PHISHING_TLDS = new Set([
  "xyz",
  "top",
  "click",
  "gq",
  "tk",
  "ml",
  "cf",
  "work",
  "zip",
  "mov",
]);

const DEFAULT_DNS_RESOLVER: OsintDnsResolverPort = {
  resolveA: (hostname) => dns.resolve4(hostname),
  resolveAAAA: (hostname) => dns.resolve6(hostname),
  resolveMx: (hostname) => dns.resolveMx(hostname),
  resolveTxt: (hostname) => dns.resolveTxt(hostname),
};

/** rdap.org sits behind Cloudflare, which answers 403 to the default "node" User-Agent. */
const RDAP_USER_AGENT = "GUARDIAN-Lab/1.0 (passive OSINT; RDAP lookup)";

/** The registrar entity's vCard "fn" (formatted name), e.g. "MarkMonitor Inc.". */
function registrarName(entities: Array<{ roles?: string[]; vcardArray?: unknown[] }> | undefined): string | undefined {
  const card = entities?.find(entity => entity.roles?.includes("registrar"))?.vcardArray?.[1];
  if (!Array.isArray(card)) return undefined;
  const fn = card.find((field): field is unknown[] => Array.isArray(field) && field[0] === "fn")?.[3];
  return typeof fn === "string" && fn.trim() ? fn.trim().slice(0, 200) : undefined;
}

export const DEFAULT_RDAP_CLIENT: OsintRdapClientPort = {
  async lookupDomain(domain: string): Promise<RdapSummary | null> {
    const response = await fetch(
      `https://rdap.org/domain/${encodeURIComponent(domain)}`,
      {
        headers: { accept: "application/rdap+json", "user-agent": RDAP_USER_AGENT },
        signal: AbortSignal.timeout(6_000),
      },
    );

    if (!response.ok) {
      return null;
    }

    const body = (await response.json()) as {
      handle?: string;
      status?: string[];
      events?: Array<{ eventAction?: string; eventDate?: string }>;
      entities?: Array<{ roles?: string[]; vcardArray?: unknown[] }>;
    };

    const registrationEvent = body.events?.find(
      (event) => event.eventAction === "registration",
    );
    const expirationEvent = body.events?.find(
      (event) => event.eventAction === "expiration",
    );

    return {
      handle: body.handle,
      registrar: registrarName(body.entities),
      registrationDate: registrationEvent?.eventDate,
      expirationDate: expirationEvent?.eventDate,
      statuses: Array.isArray(body.status) ? body.status : [],
    };
  },
};

export function extractDomainIntelligence(target: string): DomainIntelligence {
  const parsed = parseTld(target.trim(), { allowPrivateDomains: true });
  return {
    hostname: parsed.hostname ? parsed.hostname.toLowerCase() : null,
    etldPlusOne: parsed.domain ? parsed.domain.toLowerCase() : null,
    subdomain: parsed.subdomain ? parsed.subdomain.toLowerCase() : null,
    isIp: Boolean(parsed.isIp),
    isPublicSuffixValid: Boolean(parsed.isIcann),
  };
}

function normalizeLookalikeLabel(label: string): string {
  return label
    .toLowerCase()
    .replace(/0/g, "o")
    .replace(/1/g, "l")
    .replace(/3/g, "e")
    .replace(/5/g, "s")
    .replace(/rn/g, "m")
    .replace(/vv/g, "w");
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    Array<number>(n + 1).fill(0),
  );

  for (let i = 0; i <= m; i += 1) {
    const row = dp[i];
    if (row) row[0] = i;
  }
  for (let j = 0; j <= n; j += 1) {
    const firstRow = dp[0];
    if (firstRow) firstRow[j] = j;
  }

  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const prevRow = dp[i - 1];
      const currRow = dp[i];
      if (!prevRow || !currRow) continue;
      currRow[j] = Math.min(
        (prevRow[j] ?? 0) + 1,
        (currRow[j - 1] ?? 0) + 1,
        (prevRow[j - 1] ?? 0) + cost,
      );
    }
  }

  return dp[m]?.[n] ?? Math.max(m, n);
}

export function detectTyposquatting(
  domain: string,
  protectedBrands: string[],
): TyposquattingFinding {
  const candidateIntel = extractDomainIntelligence(domain);
  const candidateRoot = candidateIntel.etldPlusOne ?? domain.toLowerCase();
  const candidateSld = candidateRoot.split(".")[0] ?? candidateRoot;
  const normalizedCandidateSld = normalizeLookalikeLabel(candidateSld);

  let bestBrand: string | null = null;
  let bestDistance: number | null = null;
  const signals: string[] = [];

  for (const rawBrand of protectedBrands) {
    const brandIntel = extractDomainIntelligence(rawBrand);
    const brandRoot = brandIntel.etldPlusOne ?? rawBrand.toLowerCase();
    const brandSld = brandRoot.split(".")[0] ?? brandRoot;

    // Exact match to official brand domain is not typosquatting.
    if (candidateRoot === brandRoot) {
      return {
        isSuspected: false,
        matchedBrand: null,
        editDistance: 0,
        signals: [],
      };
    }

    const normalizedBrandSld = normalizeLookalikeLabel(brandSld);
    const distance = levenshteinDistance(normalizedCandidateSld, normalizedBrandSld);

    const hasHomoglyphSubstitution =
      candidateSld !== normalizedCandidateSld &&
      normalizedCandidateSld.includes(normalizedBrandSld);
    const hasBrandCombosquatting =
      brandSld.length >= 4 &&
      normalizedCandidateSld.includes(normalizedBrandSld) &&
      candidateRoot !== brandRoot;
    const hasCloseEditDistance = brandSld.length >= 4 && distance > 0 && distance <= 2;

    if (hasHomoglyphSubstitution || hasBrandCombosquatting || hasCloseEditDistance) {
      if (bestDistance === null || distance < bestDistance) {
        bestBrand = brandRoot;
        bestDistance = distance;
      }
      if (hasHomoglyphSubstitution) {
        signals.push(`homoglyph_substitution:${brandRoot}`);
      }
      if (hasBrandCombosquatting) {
        signals.push(`brand_combosquatting:${brandRoot}`);
      }
      if (hasCloseEditDistance) {
        signals.push(`edit_distance_${distance}:${brandRoot}`);
      }
    }
  }

  return {
    isSuspected: bestBrand !== null,
    matchedBrand: bestBrand,
    editDistance: bestDistance,
    signals: Array.from(new Set(signals)),
  };
}

function assessEmailHeaders(headers: EmailHeaderAuth): EmailPhishingAssessment {
  const fromDomain = headers.fromAddress.split("@")[1]?.toLowerCase() ?? "";
  const replyToDomain = headers.replyToAddress?.split("@")[1]?.toLowerCase() ?? "";
  const replyToMismatch = Boolean(replyToDomain && fromDomain && replyToDomain !== fromDomain);

  const authFailures: string[] = [];
  if (headers.spfResult === "fail" || headers.spfResult === "softfail") {
    authFailures.push(`spf:${headers.spfResult}`);
  }
  if (headers.dkimResult === "fail") {
    authFailures.push("dkim:fail");
  }
  if (headers.dmarcResult === "fail") {
    authFailures.push("dmarc:fail");
  }

  let riskBoost = 0;
  if (replyToMismatch) riskBoost += 20;
  riskBoost += authFailures.length * 15;
  if (headers.attachmentSha256Hashes.length > 0) riskBoost += 5;

  return {
    replyToMismatch,
    authFailures,
    extractedUrlCount: headers.extractedUrls.length,
    attachmentHashCount: headers.attachmentSha256Hashes.length,
    riskBoost: Math.min(riskBoost, 55),
  };
}

function scoreToVerdict(score: number): IocVerdict {
  if (score >= 70) return "malicious";
  if (score >= 35) return "suspicious";
  if (score > 0) return "benign";
  return "unknown";
}

async function safeResolve<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch {
    return fallback;
  }
}

async function boundedLookup<T>(fn: () => Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([fn(), new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("DNS timeout")), timeoutMs);
    })]);
  } finally { if (timer) clearTimeout(timer); }
}

export async function analyzeOsintPhishing(
  rawInput: unknown,
  deps: OsintToolDeps = {},
): Promise<OsintPhishingResult> {
  const input = OsintPhishingInputSchema.parse(rawInput);
  const intel = extractDomainIntelligence(input.target);
  const warnings: string[] = [];

  const emptyDns: DnsRecordsSummary = { a: [], aaaa: [], mx: [], txt: [] };

  // SSRF Guard: block private, loopback, metadata, and internal institutional targets before any network I/O.
  const hostname = intel.hostname ?? input.target.trim().toLowerCase();
  const sensitiveCheck = detectSensitiveIndicators(
    `${input.target} ${hostname}`,
    deps.internalDomains ?? [],
  );
  const isBlockedTarget =
    isPrivateOrReservedIpv4(hostname) ||
    isPrivateOrReservedIpv6(hostname) ||
    sensitiveCheck.hasSensitiveData;

  if (isBlockedTarget) {
    return OsintPhishingResultSchema.parse({
      target: input.target,
      normalizedDomain: intel.hostname,
      etldPlusOne: intel.etldPlusOne,
      subdomain: intel.subdomain,
      isPublicSuffixValid: intel.isPublicSuffixValid,
      blockedBySsrfGuard: true,
      blockReason:
        "Target resolves to a private, loopback, link-local, or internal institutional address; outbound OSINT lookup blocked.",
      dns: emptyDns,
      rdap: null,
      typosquatting: {
        isSuspected: false,
        matchedBrand: null,
        editDistance: null,
        signals: [],
      },
      riskScore: 0,
      verdict: "unknown",
      warnings: ["internal_target_blocked"],
      lookupStatus: { dns: "skipped", rdap: "skipped" },
    });
  }

  const dnsResolver = deps.dnsResolver ?? DEFAULT_DNS_RESOLVER;
  const rdapClient = deps.rdapClient ?? DEFAULT_RDAP_CLIENT;

  const dnsTarget = intel.hostname;
  let dnsSummary = emptyDns;
  let dnsStatus: NonNullable<OsintPhishingResult["lookupStatus"]>["dns"] = "skipped";

  if (dnsTarget && !intel.isIp && !deps.skipNetwork) {
    // NXDOMAIN (ENOTFOUND) and "no such record" (ENODATA) are answers, not failed lookups.
    const answered = <T,>(lookup: () => Promise<T[]>) => () => lookup().catch((error: unknown) => {
      const code = (error as { code?: unknown } | null)?.code;
      if (code === "ENOTFOUND" || code === "ENODATA") return [] as T[];
      throw error;
    });
    const [a, aaaa, mx, txtRaw] = await Promise.allSettled([
      boundedLookup(answered(() => dnsResolver.resolveA(dnsTarget)), deps.dnsTimeoutMs ?? 6_000),
      boundedLookup(answered(() => dnsResolver.resolveAAAA(dnsTarget)), deps.dnsTimeoutMs ?? 6_000),
      boundedLookup(answered(() => dnsResolver.resolveMx(dnsTarget)), deps.dnsTimeoutMs ?? 6_000),
      boundedLookup(answered(() => dnsResolver.resolveTxt(dnsTarget)), deps.dnsTimeoutMs ?? 6_000),
    ]);

    dnsSummary = {
      a: a.status === "fulfilled" ? a.value : [],
      aaaa: aaaa.status === "fulfilled" ? aaaa.value : [],
      mx: mx.status === "fulfilled" ? mx.value : [],
      txt: txtRaw.status === "fulfilled" ? txtRaw.value.map((chunks) => chunks.join("")) : [],
    };
    const failed = [a, aaaa, mx, txtRaw].filter(item => item.status === "rejected").length;
    dnsStatus = failed === 4 ? "error" : failed ? "partial" : Object.values(dnsSummary).some(items => items.length) ? "ok" : "empty";
    if (failed) warnings.push("Sebagian atau seluruh record DNS tidak dapat diperiksa; data kosong bukan bukti aman.");
  }

  let rdapSummary: RdapSummary | null = null;
  if (input.includeRdap && intel.etldPlusOne && !deps.skipNetwork) {
    rdapSummary = await safeResolve(
      () => rdapClient.lookupDomain(intel.etldPlusOne ?? ""),
      null,
    );
  }

  const typosquatting = intel.etldPlusOne
    ? detectTyposquatting(intel.etldPlusOne, input.protectedBrands)
    : { isSuspected: false, matchedBrand: null, editDistance: null, signals: [] };

  const emailAssessment = input.emailHeaders
    ? assessEmailHeaders(input.emailHeaders)
    : undefined;

  let riskScore = 0;

  if (typosquatting.isSuspected) {
    riskScore += 45;
    warnings.push(`Suspected typosquatting targeting ${typosquatting.matchedBrand}`);
  }

  const tld = intel.etldPlusOne?.split(".").pop() ?? "";
  if (SUSPICIOUS_PHISHING_TLDS.has(tld)) {
    riskScore += 15;
    warnings.push(`High-abuse TLD detected (.${tld})`);
  }

  if (rdapSummary?.registrationDate) {
    const registeredAt = Date.parse(rdapSummary.registrationDate);
    if (!Number.isNaN(registeredAt)) {
      const ageDays = (Date.now() - registeredAt) / (1000 * 60 * 60 * 24);
      if (ageDays >= 0 && ageDays <= 30) {
        riskScore += 20;
        warnings.push("Newly registered domain (<= 30 days)");
      }
    }
  }

  if (emailAssessment) {
    riskScore += emailAssessment.riskBoost;
    if (emailAssessment.replyToMismatch) {
      warnings.push("Email From and Reply-To domains do not match");
    }
    if (emailAssessment.authFailures.length > 0) {
      warnings.push(`Email auth failures: ${emailAssessment.authFailures.join(", ")}`);
    }
  }

  const clampedScore = Math.min(100, Math.max(0, Math.round(riskScore)));

  return OsintPhishingResultSchema.parse({
    target: input.target,
    normalizedDomain: intel.hostname,
    etldPlusOne: intel.etldPlusOne,
    subdomain: intel.subdomain,
    isPublicSuffixValid: intel.isPublicSuffixValid,
    blockedBySsrfGuard: false,
    dns: dnsSummary,
    rdap: rdapSummary,
    typosquatting,
    emailAssessment,
    riskScore: clampedScore,
    verdict: scoreToVerdict(clampedScore),
    warnings,
    lookupStatus: { dns: dnsStatus, rdap: !deps.skipNetwork && input.includeRdap && intel.etldPlusOne ? (rdapSummary ? "ok" : "error") : "skipped" },
  });
}
