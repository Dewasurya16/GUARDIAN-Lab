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

export interface EmailPhishingAssessment {
  replyToMismatch: boolean;
  authFailures: string[];
  extractedUrlCount: number;
  attachmentHashCount: number;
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
  riskScore: number;
  verdict: IocVerdict;
  warnings: string[];
  lookupStatus?: {
    dns: "ok" | "empty" | "partial" | "error" | "skipped";
    rdap: "ok" | "error" | "skipped";
  };
}

export interface OsintPhishingInput {
  target: string;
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
