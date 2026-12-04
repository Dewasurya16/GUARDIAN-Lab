import type { EmailHeaderAuth, IocVerdict } from "@/lib/schemas/security";

export interface DnsRecordsSummary {
  a: string[];
  aaaa: string[];
  mx: Array<{ exchange: string; priority: number }>;
  txt: string[];
}

export interface RdapSummary {
  handle?: string;
  registrar?: string;
  registrationDate?: string;
  expirationDate?: string;
  statuses: string[];
}

export interface TyposquattingFinding {
  isSuspected: boolean;
  matchedBrand: string | null;
  editDistance: number | null;
  signals: string[];
}

export interface PhishingScoreFactor {
  category: "sender" | "header" | "content" | "domain" | "url" | "threat_intel";
  label: string;
  points: number;
}

export interface PhishingMitreTechnique {
  techniqueId: string;
  name: string;
  tactic: string;
  reason: string;
  url: string;
}

export interface PhishingDefenseRules {
  emailGatewayRule: string;
  siemKqlQuery: string;
}

export interface EmailPhishingAssessment {
  fromAddress?: string | null;
  displayName?: string | null;
  replyToAddress?: string | null;
  returnPathAddress?: string | null;
  subject?: string | null;
  isFreeWebmail?: boolean;
  replyToMismatch: boolean;
  returnPathMismatch?: boolean;
  displayNameSpoofing?: boolean;
  freemailImpersonation?: boolean;
  disposableEmailDetected?: boolean;
  authFailures: string[];
  senderSignals?: string[];
  contentSignals?: string[];
  extractedUrls?: string[];
  extractedUrlCount: number;
  attachmentHashCount: number;
  domainEmailAuth?: {
    hasSpf: boolean;
    hasDmarc: boolean;
    hasMx: boolean;
  };
  riskBoost: number;
}

export interface OsintPhishingResult {
  target: string;
  normalizedDomain: string | null;
  etldPlusOne: string | null;
  subdomain: string | null;
  isPublicSuffixValid: boolean;
  blockedBySsrfGuard: boolean;
  blockReason?: string;
  dns: DnsRecordsSummary;
  rdap: RdapSummary | null;
  typosquatting: TyposquattingFinding;
  emailAssessment?: EmailPhishingAssessment;
  scoreBreakdown?: PhishingScoreFactor[];
  mitreTechniques?: PhishingMitreTechnique[];
  defangedIocs?: string[];
  defenseRules?: PhishingDefenseRules;
  riskScore: number;
  verdict: IocVerdict;
  warnings: string[];
  lookupStatus?: {
    dns: "ok" | "empty" | "partial" | "error" | "skipped";
    rdap: "ok" | "error" | "skipped";
  };
}

export interface OsintPhishingInput {
  target?: string;
  rawEmail?: string;
  subject?: string;
  bodyText?: string;
  protectedBrands?: string[];
  includeRdap?: boolean;
  emailHeaders?: EmailHeaderAuth;
}

export interface OsintDnsResolverPort {
  resolveA(hostname: string): Promise<string[]>;
  resolveAAAA(hostname: string): Promise<string[]>;
  resolveMx(hostname: string): Promise<Array<{ exchange: string; priority: number }>>;
  resolveTxt(hostname: string): Promise<string[][]>;
}

export interface OsintRdapClientPort {
  lookupDomain(domain: string): Promise<RdapSummary | null>;
}

export interface OsintPhishingProviderPort {
  analyze(input: OsintPhishingInput): Promise<OsintPhishingResult>;
}
