import dns from "node:dns/promises";
import { parse as parseTld } from "tldts";
import { z } from "zod";
import type {
  DnsRecordsSummary,
  EmailPhishingAssessment,
  OsintDnsResolverPort,
  OsintPhishingResult,
  OsintRdapClientPort,
  PhishingDefenseRules,
  PhishingMitreTechnique,
  PhishingScoreFactor,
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
import type { OsintExternalIntel } from "@/lib/tools/threat-intel-enrichment";

export const OsintPhishingInputSchema = z
  .object({
    target: z.string().trim().max(2048).optional().default(""),
    rawEmail: z.string().max(100_000).optional(),
    subject: z.string().trim().max(500).optional(),
    bodyText: z.string().max(50_000).optional(),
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
        message: "Masukkan URL, domain, alamat email, atau isi email mentah (.eml) untuk dianalisis.",
      });
    }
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
    mx: z.array(z.object({ exchange: z.string(), priority: numberOrZero() })),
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
      fromAddress: z.string().nullable().optional(),
      displayName: z.string().nullable().optional(),
      replyToAddress: z.string().nullable().optional(),
      returnPathAddress: z.string().nullable().optional(),
      subject: z.string().nullable().optional(),
      isFreeWebmail: z.boolean().optional(),
      replyToMismatch: z.boolean(),
      returnPathMismatch: z.boolean().optional(),
      displayNameSpoofing: z.boolean().optional(),
      freemailImpersonation: z.boolean().optional(),
      disposableEmailDetected: z.boolean().optional(),
      authFailures: z.array(z.string()),
      senderSignals: z.array(z.string()).optional(),
      contentSignals: z.array(z.string()).optional(),
      extractedUrls: z.array(z.string()).optional(),
      extractedUrlCount: z.number().int().nonnegative(),
      attachmentHashCount: z.number().int().nonnegative(),
      domainEmailAuth: z
        .object({
          hasSpf: z.boolean(),
          hasDmarc: z.boolean(),
          hasMx: z.boolean(),
        })
        .optional(),
      riskBoost: z.number().int().nonnegative(),
    })
    .optional(),
  scoreBreakdown: z
    .array(
      z.object({
        category: z.enum(["sender", "header", "content", "domain", "url", "threat_intel"]),
        label: z.string(),
        points: z.number().int().nonnegative(),
      }),
    )
    .optional(),
  mitreTechniques: z
    .array(
      z.object({
        techniqueId: z.string(),
        name: z.string(),
        tactic: z.string(),
        reason: z.string(),
        url: z.string(),
      }),
    )
    .optional(),
  defangedIocs: z.array(z.string()).optional(),
  defenseRules: z
    .object({
      emailGatewayRule: z.string(),
      siemKqlQuery: z.string(),
    })
    .optional(),
  riskScore: z.number().int().min(0).max(100),
  verdict: IocVerdictSchema,
  warnings: z.array(z.string()),
  lookupStatus: z.object({ dns: z.enum(["ok", "empty", "partial", "error", "skipped"]), rdap: z.enum(["ok", "error", "skipped"]) }).optional(),
});

function numberOrZero() {
  return z.number();
}

export interface DomainIntelligence {
  hostname: string | null;
  etldPlusOne: string | null;
  subdomain: string | null;
  isIp: boolean;
  isPublicSuffixValid: boolean;
}

export interface ParsedRawEmail {
  fromAddress?: string;
  displayName?: string;
  replyToAddress?: string;
  returnPath?: string;
  subject?: string;
  bodyText?: string;
  spfResult: "pass" | "fail" | "softfail" | "neutral" | "none" | "unknown";
  dkimResult: "pass" | "fail" | "none" | "unknown";
  dmarcResult: "pass" | "fail" | "none" | "unknown";
  extractedUrls: string[];
  mismatchedHtmlLinks: Array<{ visible: string; href: string }>;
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
  "ga",
  "work",
  "zip",
  "mov",
  "icu",
  "buzz",
  "club",
  "online",
  "site",
  "shop",
  "vip",
  "cyou",
  "cfd",
  "sbs",
  "loan",
  "pw",
  "cc",
  "ru",
]);

const FREE_WEBMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.id",
  "ymail.com",
  "rocketmail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "proton.me",
  "protonmail.com",
  "aol.com",
  "mail.com",
  "gmx.com",
  "gmx.net",
  "yandex.com",
  "yandex.ru",
  "mail.ru",
  "zoho.com",
  "fastmail.com",
  "tutanota.com",
]);

const DISPOSABLE_EMAIL_DOMAINS = new Set([
  "mailinator.com",
  "guerrillamail.com",
  "guerrillamailblock.com",
  "tempmail.com",
  "temp-mail.org",
  "yopmail.com",
  "10minutemail.com",
  "sharklasers.com",
  "throwawaymail.com",
  "trashmail.com",
  "getnada.com",
  "dispostable.com",
  "maildrop.cc",
  "fakeinbox.com",
  "mohmal.com",
]);

const CORPORATE_ROLE_TOKENS = new Set([
  "hr",
  "hrd",
  "rekrutmen",
  "recruitment",
  "recruiting",
  "career",
  "careers",
  "karir",
  "talent",
  "hiring",
  "finance",
  "keuangan",
  "billing",
  "invoice",
  "tagihan",
  "payroll",
  "gaji",
  "accounting",
  "akuntansi",
  "admin",
  "administrator",
  "security",
  "keamanan",
  "secops",
  "soc",
  "helpdesk",
  "servicedesk",
  "support",
  "cs",
  "customercare",
  "customerservice",
  "layanan",
  "official",
  "resmi",
  "verify",
  "verifikasi",
  "validation",
  "validasi",
  "confirm",
  "konfirmasi",
  "noreply",
  "donotreply",
  "notif",
  "notification",
  "alert",
  "pajak",
  "tax",
  "beacukai",
  "customs",
  "ceo",
  "cfo",
  "director",
  "direktur",
  "management",
  "manajemen",
  "legal",
  "hukum",
  "procurement",
  "pengadaan",
  "tender",
  "vendor",
  "compliance",
  "audit",
]);

const CORPORATE_ENTITY_TOKENS = new Set([
  "logistics",
  "logistik",
  "shipping",
  "cargo",
  "kargo",
  "express",
  "ekspedisi",
  "freight",
  "courier",
  "kurir",
  "bank",
  "perbankan",
  "bri",
  "bca",
  "bni",
  "mandiri",
  "bsi",
  "btn",
  "cimb",
  "danamon",
  "ocbc",
  "ovo",
  "gopay",
  "dana",
  "shopeepay",
  "paypal",
  "stripe",
  "visa",
  "mastercard",
  "kemenkeu",
  "djp",
  "kominfo",
  "kemkominfo",
  "polri",
  "bpjs",
  "bumn",
  "pertamina",
  "pln",
  "telkom",
  "telkomsel",
  "indosat",
  "pos",
  "jne",
  "jnt",
  "dhl",
  "fedex",
  "ups",
  "maersk",
  "google",
  "microsoft",
  "apple",
  "meta",
  "whatsapp",
  "instagram",
  "facebook",
  "amazon",
  "netflix",
  "corp",
  "company",
  "persero",
  "tbk",
  "group",
  "holding",
  "global",
  "international",
  "internasional",
  "indonesia",
  "nusantara",
  "instansi",
  "pemerintah",
  "dinas",
  "kementerian",
  "pt",
]);

const URL_SHORTENER_DOMAINS = new Set([
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "s.id",
  "cutt.ly",
  "rb.gy",
  "shorturl.at",
  "ow.ly",
  "is.gd",
  "rebrand.ly",
  "linktr.ee",
  "tiny.cc",
]);

const ABUSED_HOSTING_DOMAINS = new Set([
  "sites.google.com",
  "forms.gle",
  "ngrok-free.app",
  "ngrok.io",
  "trycloudflare.com",
  "000webhostapp.com",
  "weebly.com",
  "wixsite.com",
  "web.app",
  "firebaseapp.com",
  "pages.dev",
  "blogspot.com",
]);

const PHISHING_URL_PATH_REGEX =
  /(?:^|[/?&._-])(login|signin|sign-in|verify|verification|verifikasi|secure|account|update|banking|confirm|konfirmasi|password|passwd|otp|webscr|wallet|rekrutmen|interview|karir|klaim|reset)(?:$|[/?&._-])/i;

const EMAIL_SIMPLE_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const EMAIL_IN_TEXT_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
const URL_IN_TEXT_REGEX = /https?:\/\/[a-zA-Z0-9.-]+(?::\d{1,5})?(?:\/[^\s"'<>()\\]{0,240})?/gi;
const HTML_ANCHOR_REGEX = /<a\b[^>]*href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;

const PHISHING_CONTENT_RULES: ReadonlyArray<{
  label: string;
  weight: number;
  regex: RegExp;
}> = [
  {
    label: "Tekanan urgensi / ancaman pemblokiran akun",
    weight: 20,
    regex:
      /\b(?:segera|dalam\s+24\s+jam|batas\s+waktu|akun\s+(?:anda\s+)?(?:akan\s+)?(?:diblokir|ditangguhkan|dinonaktifkan|terblokir)|suspended|account\s+(?:locked|suspended|restricted)|urgent|immediately|action\s+required|final\s+notice|verifikasi\s+sekarang|hari\s+ini\s+juga)\b/i,
  },
  {
    label: "Permintaan kredensial, password, OTP, PIN, atau data kartu/identitas",
    weight: 30,
    regex:
      /\b(?:kata\s+sandi|password|kode\s+otp|otp\b|kode\s+verifikasi|masukkan\s+pin|cvv|nomor\s+kartu|foto\s+ktp|verifikasi\s+akun|confirm\s+your\s+identity|reset\s+your\s+password|verify\s+your\s+account|login\s+(?:di\s+sini|segera|untuk\s+mengonfirmasi)|update\s+payment|masukkan\s+akun)\b/i,
  },
  {
    label: "Modus penipuan rekrutmen / logistik / biaya transfer / hadiah",
    weight: 30,
    regex:
      /\b(?:undangan\s+wawancara|panggilan\s+(?:interview|wawancara|kerja)|surat\s+panggilan\s+kerja|biaya\s+(?:akomodasi|transportasi|administrasi|bea\s+cukai|reservasi|tiket)|tiket\s+pesawat|reimburse|transfer\s+ke\s+rekening|pembayaran\s+biaya|paket\s+(?:anda\s+)?tertahan|customs\s+fee|wire\s+transfer|gift\s+card|tagihan\s+jatuh\s+tempo|klaim\s+(?:hadiah|dana)|pemenang\s+undian|dana\s+bantuan)\b/i,
  },
  {
    label: "Penyebutan lampiran berisiko tinggi (.apk / .exe / arsip)",
    weight: 20,
    regex: /\b[\w.-]+\.(?:apk|exe|scr|bat|vbs|iso|zip|rar|html)\b/i,
  },
];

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

export function parseMailboxHeader(rawValue: string): {
  email: string | null;
  displayName: string | null;
} {
  const trimmed = rawValue.trim().replace(/^mailto:/i, "").trim();
  if (!trimmed) {
    return { email: null, displayName: null };
  }

  const angleMatch = trimmed.match(/^(.*?)<\s*([^<>\s]+@[^<>\s]+)\s*>/);
  if (angleMatch) {
    const display = (angleMatch[1] ?? "").replace(/^["'\s]+|["'\s]+$/g, "").trim();
    const email = (angleMatch[2] ?? "").trim().toLowerCase();
    return {
      email: EMAIL_SIMPLE_REGEX.test(email) ? email : null,
      displayName: display || null,
    };
  }

  const plainMatch = trimmed.match(EMAIL_IN_TEXT_REGEX);
  if (plainMatch) {
    const email = plainMatch[0].toLowerCase();
    const remainder = trimmed.replace(plainMatch[0], "").replace(/^["'\s<>]+|["'\s<>]+$/g, "").trim();
    return {
      email,
      displayName: remainder || null,
    };
  }

  return { email: null, displayName: null };
}

function isDirectEmailInput(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) return false;
  const withoutMailto = trimmed.replace(/^mailto:/i, "").trim();
  if (EMAIL_SIMPLE_REGEX.test(withoutMailto)) return true;
  return /<\s*[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\s*>/.test(withoutMailto);
}

function extractUrlsFromText(text: string): string[] {
  const urls = new Set<string>();
  for (const match of text.matchAll(URL_IN_TEXT_REGEX)) {
    const cleaned = match[0].replace(/[.,;)>\]"']+$/, "");
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        urls.add(cleaned);
      }
    } catch {
      // Ignore malformed URL fragments in plain text.
    }
    if (urls.size >= 15) break;
  }
  return Array.from(urls);
}

function detectMismatchedHtmlLinks(text: string): Array<{ visible: string; href: string }> {
  const mismatches: Array<{ visible: string; href: string }> = [];
  for (const match of text.matchAll(HTML_ANCHOR_REGEX)) {
    const href = (match[1] ?? "").trim();
    const visibleRaw = (match[2] ?? "").replace(/<[^>]+>/g, "").trim();
    if (!visibleRaw || !href) continue;

    const visibleUrlMatch = visibleRaw.match(/https?:\/\/[^\s]+|(?:www\.)?[a-z0-9-]+\.[a-z]{2,}(?:\.[a-z]{2,})?/i);
    if (!visibleUrlMatch) continue;

    const visibleIntel = extractDomainIntelligence(visibleUrlMatch[0]);
    const hrefIntel = extractDomainIntelligence(href);
    if (
      visibleIntel.etldPlusOne &&
      hrefIntel.etldPlusOne &&
      visibleIntel.etldPlusOne !== hrefIntel.etldPlusOne
    ) {
      mismatches.push({ visible: visibleUrlMatch[0], href });
    }
    if (mismatches.length >= 5) break;
  }
  return mismatches;
}

export function parseRawEmailInput(rawEmail: string): ParsedRawEmail {
  const normalized = rawEmail.replace(/\r\n/g, "\n");
  const separatorIdx = normalized.indexOf("\n\n");
  const headerBlock = separatorIdx >= 0 ? normalized.slice(0, separatorIdx) : normalized;
  const bodyBlock = separatorIdx >= 0 ? normalized.slice(separatorIdx + 2) : normalized;

  // Unfold RFC 5322 multi-line headers (continuation lines starting with space/tab)
  const unfoldedLines: string[] = [];
  for (const line of headerBlock.split("\n")) {
    if (/^[ \t]+/.test(line) && unfoldedLines.length > 0) {
      const prevIdx = unfoldedLines.length - 1;
      unfoldedLines[prevIdx] = `${unfoldedLines[prevIdx]} ${line.trim()}`;
    } else {
      unfoldedLines.push(line);
    }
  }

  const headers = new Map<string, string[]>();
  for (const line of unfoldedLines) {
    const colonIdx = line.indexOf(":");
    if (colonIdx <= 0) continue;
    const key = line.slice(0, colonIdx).trim().toLowerCase();
    const val = line.slice(colonIdx + 1).trim();
    if (!key || !val) continue;
    const existing = headers.get(key) ?? [];
    existing.push(val);
    headers.set(key, existing);
  }

  const fromParsed = parseMailboxHeader(headers.get("from")?.[0] ?? "");
  const replyToParsed = parseMailboxHeader(headers.get("reply-to")?.[0] ?? "");
  const returnPathParsed = parseMailboxHeader(headers.get("return-path")?.[0] ?? "");
  const subject = headers.get("subject")?.[0]?.trim() || undefined;

  const authCombined = [
    ...(headers.get("authentication-results") ?? []),
    ...(headers.get("arc-authentication-results") ?? []),
    ...(headers.get("received-spf") ?? []),
  ]
    .join(" ")
    .toLowerCase();

  let spfResult: ParsedRawEmail["spfResult"] = "unknown";
  const spfMatch = authCombined.match(/\bspf=(pass|fail|softfail|neutral|none)\b/);
  if (spfMatch?.[1]) {
    spfResult = spfMatch[1] as ParsedRawEmail["spfResult"];
  } else if (/\breceived-spf:\s*(pass|fail|softfail|neutral|none)\b/.test(normalized.toLowerCase())) {
    const recMatch = normalized.toLowerCase().match(/received-spf:\s*(pass|fail|softfail|neutral|none)\b/);
    if (recMatch?.[1]) {
      spfResult = recMatch[1] as ParsedRawEmail["spfResult"];
    }
  }

  let dkimResult: ParsedRawEmail["dkimResult"] = "unknown";
  const dkimMatch = authCombined.match(/\bdkim=(pass|fail|none)\b/);
  if (dkimMatch?.[1]) {
    dkimResult = dkimMatch[1] as ParsedRawEmail["dkimResult"];
  }

  let dmarcResult: ParsedRawEmail["dmarcResult"] = "unknown";
  const dmarcMatch = authCombined.match(/\bdmarc=(pass|fail|none)\b/);
  if (dmarcMatch?.[1]) {
    dmarcResult = dmarcMatch[1] as ParsedRawEmail["dmarcResult"];
  }

  const extractedUrls = extractUrlsFromText(bodyBlock);
  const mismatchedHtmlLinks = detectMismatchedHtmlLinks(bodyBlock);

  return {
    fromAddress: fromParsed.email ?? undefined,
    displayName: fromParsed.displayName ?? undefined,
    replyToAddress: replyToParsed.email ?? undefined,
    returnPath: returnPathParsed.email ?? headers.get("return-path")?.[0] ?? undefined,
    subject,
    bodyText: bodyBlock.trim() || undefined,
    spfResult,
    dkimResult,
    dmarcResult,
    extractedUrls,
    mismatchedHtmlLinks,
  };
}

export function extractDomainIntelligence(target: string): DomainIntelligence {
  const trimmed = target.trim();
  const normalizedTarget = isDirectEmailInput(trimmed)
    ? (parseMailboxHeader(trimmed).email?.split("@")[1] ?? trimmed)
    : trimmed;

  const parsed = parseTld(normalizedTarget, { allowPrivateDomains: true });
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
  const normalizedSubdomain = candidateIntel.subdomain
    ? normalizeLookalikeLabel(candidateIntel.subdomain)
    : "";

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
    const hasBrandInSubdomain =
      brandSld.length >= 4 &&
      normalizedSubdomain.length > 0 &&
      normalizedSubdomain.includes(normalizedBrandSld) &&
      candidateRoot !== brandRoot;
    const hasCloseEditDistance = brandSld.length >= 4 && distance > 0 && distance <= 2;

    if (
      hasHomoglyphSubstitution ||
      hasBrandCombosquatting ||
      hasBrandInSubdomain ||
      hasCloseEditDistance
    ) {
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
      if (hasBrandInSubdomain) {
        signals.push(`brand_in_subdomain:${brandRoot}`);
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

function evaluateUrlHeuristics(
  rawUrl: string,
  protectedBrands: string[],
): { score: number; warnings: string[]; factors: PhishingScoreFactor[] } {
  const trimmed = rawUrl.trim();
  if (!trimmed || isDirectEmailInput(trimmed)) {
    return { score: 0, warnings: [], factors: [] };
  }

  const warnings: string[] = [];
  const factors: PhishingScoreFactor[] = [];
  let score = 0;
  const intel = extractDomainIntelligence(trimmed);
  const host = intel.hostname ?? "";
  const root = intel.etldPlusOne ?? "";

  if (host.includes("xn--")) {
    score += 30;
    const msg = `Domain punycode/IDN homograph terdeteksi (${host}): teknik umum penyamaran huruf mirip.`;
    warnings.push(msg);
    factors.push({ category: "url", label: `Domain punycode/IDN (${host})`, points: 30 });
  }

  if (/^https?:\/\/[^/\s]+@[^/\s]+/i.test(trimmed)) {
    score += 35;
    const msg = "Tautan mengandung simbol '@' untuk menyamarkan tujuan domain asli.";
    warnings.push(msg);
    factors.push({ category: "url", label: "Simbol '@' penyamaran URL", points: 35 });
  }

  if (intel.isIp && /^https?:\/\//i.test(trimmed)) {
    score += 25;
    const msg = `Tautan menggunakan alamat IP langsung (${host}) alih-alih domain resmi.`;
    warnings.push(msg);
    factors.push({ category: "url", label: `Tautan IP langsung (${host})`, points: 25 });
  }

  if (root && URL_SHORTENER_DOMAINS.has(root)) {
    score += 20;
    const msg = `Pemendek tautan (${root}) menyembunyikan URL tujuan akhir.`;
    warnings.push(msg);
    factors.push({ category: "url", label: `URL shortener (${root})`, points: 20 });
  }

  const isGoogleForm = /^https?:\/\/docs\.google\.com\/forms\b/i.test(trimmed);
  if ((host && ABUSED_HOSTING_DOMAINS.has(host)) || (root && ABUSED_HOSTING_DOMAINS.has(root)) || isGoogleForm) {
    score += 20;
    const platform = isGoogleForm ? "docs.google.com/forms" : host || root;
    const msg = `Tautan dihosting pada platform publik yang sering disalahgunakan phising (${platform}).`;
    warnings.push(msg);
    factors.push({ category: "url", label: `Hosting publik rawan disalahgunakan (${platform})`, points: 20 });
  }

  if (/^https?:\/\//i.test(trimmed) || host.includes(".")) {
    const isProtectedOfficial = protectedBrands.some((brand) => {
      const bRoot = extractDomainIntelligence(brand).etldPlusOne ?? brand.toLowerCase();
      return root === bRoot;
    });
    if (!isProtectedOfficial && PHISHING_URL_PATH_REGEX.test(trimmed)) {
      score += 15;
      const msg = "URL mengandung kata kunci sensitif phising (login/verifikasi/akun/password/rekrutmen).";
      warnings.push(msg);
      factors.push({ category: "url", label: "Kata kunci sensitif pada path/subdomain URL", points: 15 });
    }
  }

  return { score, warnings, factors };
}

function assessEmailPhishing(params: {
  headers?: EmailHeaderAuth;
  subject?: string;
  bodyText?: string;
  mismatchedHtmlLinks?: Array<{ visible: string; href: string }>;
  protectedBrands: string[];
  domainEmailAuth?: { hasSpf: boolean; hasDmarc: boolean; hasMx: boolean };
}): { assessment: EmailPhishingAssessment; factors: PhishingScoreFactor[] } {
  const fromAddress = params.headers?.fromAddress?.trim().toLowerCase() ?? null;
  const displayName = params.headers?.displayName?.trim() || null;
  const replyToAddress = params.headers?.replyToAddress?.trim().toLowerCase() ?? null;
  const returnPathParsed = params.headers?.returnPath
    ? parseMailboxHeader(params.headers.returnPath).email
    : null;
  const subject = (params.subject ?? params.headers?.subject ?? "").trim() || null;
  const bodyText = (params.bodyText ?? params.headers?.bodyText ?? "").trim();

  const fromLocal = fromAddress?.split("@")[0] ?? "";
  const fromDomain = fromAddress?.split("@")[1] ?? "";
  const isFreeWebmail = Boolean(fromDomain && FREE_WEBMAIL_DOMAINS.has(fromDomain));
  const replyToDomain = replyToAddress?.split("@")[1] ?? "";
  const returnPathDomain = returnPathParsed?.split("@")[1] ?? "";

  const replyToMismatch = Boolean(replyToDomain && fromDomain && replyToDomain !== fromDomain);
  const returnPathMismatch = Boolean(
    returnPathDomain && fromDomain && returnPathDomain !== fromDomain,
  );

  const authFailures: string[] = [];
  const senderSignals: string[] = [];
  const contentSignals: string[] = [];
  const factors: PhishingScoreFactor[] = [];

  if (params.headers?.spfResult === "fail" || params.headers?.spfResult === "softfail") {
    authFailures.push(`spf:${params.headers.spfResult}`);
    factors.push({ category: "header", label: `Autentikasi SPF gagal (${params.headers.spfResult.toUpperCase()})`, points: 15 });
  }
  if (params.headers?.dkimResult === "fail") {
    authFailures.push("dkim:fail");
    factors.push({ category: "header", label: "Autentikasi DKIM gagal (FAIL)", points: 15 });
  }
  if (params.headers?.dmarcResult === "fail") {
    authFailures.push("dmarc:fail");
    factors.push({ category: "header", label: "Autentikasi DMARC gagal (FAIL)", points: 15 });
  }

  let riskBoost = 0;

  if (replyToMismatch) {
    riskBoost += 25;
    senderSignals.push(
      `Domain Reply-To (${replyToDomain}) berbeda dengan domain pengirim From (${fromDomain}).`,
    );
    factors.push({
      category: "header",
      label: `Mismatch domain From (${fromDomain}) vs Reply-To (${replyToDomain})`,
      points: 25,
    });
  }

  if (returnPathMismatch) {
    riskBoost += 20;
    senderSignals.push(
      `Domain Return-Path (${returnPathDomain}) tidak cocok dengan domain pengirim From (${fromDomain}).`,
    );
    factors.push({
      category: "header",
      label: `Mismatch domain From (${fromDomain}) vs Return-Path (${returnPathDomain})`,
      points: 20,
    });
  }

  riskBoost += authFailures.length * 15;

  let freemailImpersonation = false;
  let disposableEmailDetected = false;
  let displayNameSpoofing = false;

  if (
    (fromDomain && DISPOSABLE_EMAIL_DOMAINS.has(fromDomain)) ||
    (replyToDomain && DISPOSABLE_EMAIL_DOMAINS.has(replyToDomain))
  ) {
    disposableEmailDetected = true;
    riskBoost += 45;
    senderSignals.push(
      `Alamat email sementara/disposable terdeteksi (${fromDomain || replyToDomain}), sering dipakai kampanye phising sekali pakai.`,
    );
    factors.push({
      category: "sender",
      label: `Domain email disposable (${fromDomain || replyToDomain})`,
      points: 45,
    });
  }

  const protectedBrandSlds = params.protectedBrands
    .map((b) => (extractDomainIntelligence(b).etldPlusOne ?? b.toLowerCase()).split(".")[0] ?? "")
    .filter((s) => s.length >= 3);

  // Detect corporate/institutional/HR impersonation on free public webmail (e.g., hr.winglobal.logistics@gmail.com)
  if (isFreeWebmail && fromLocal) {
    const tokens = fromLocal
      .split(/[._+-]+/)
      .map((t) => t.replace(/\d+$/g, "").trim())
      .filter((t) => t.length >= 2);

    const matchedRoles = tokens.filter((t) => CORPORATE_ROLE_TOKENS.has(t));
    const matchedEntities = tokens.filter(
      (t) =>
        CORPORATE_ENTITY_TOKENS.has(t) ||
        protectedBrandSlds.some((brand) => t === brand || t.includes(brand)),
    );
    const hasMultiPartCorporateStructure = tokens.length >= 3 && matchedRoles.length > 0;

    if (matchedRoles.length > 0 && (matchedEntities.length > 0 || hasMultiPartCorporateStructure)) {
      freemailImpersonation = true;
      riskBoost += 70;
      senderSignals.push(
        `Penyamaran peran resmi (${matchedRoles.join(", ")}) mengatasnamakan perusahaan/entitas (${fromLocal}) melalui layanan email publik gratis (${fromDomain}): pola kuat BEC / phising rekrutmen.`,
      );
      factors.push({
        category: "sender",
        label: `Peran/departemen resmi (${matchedRoles.join(", ")}) pada webmail gratis (${fromDomain})`,
        points: 40,
      });
      factors.push({
        category: "sender",
        label: `Struktur entitas perusahaan (${fromLocal}) pada domain publik gratis`,
        points: 30,
      });
    } else if (matchedRoles.length > 0) {
      freemailImpersonation = true;
      riskBoost += 40;
      senderSignals.push(
        `Peran/departemen resmi (${matchedRoles.join(", ")}) menggunakan email publik gratis (${fromDomain}), bukan domain instansi/perusahaan resmi.`,
      );
      factors.push({
        category: "sender",
        label: `Peran resmi (${matchedRoles.join(", ")}) pada webmail publik (${fromDomain})`,
        points: 40,
      });
    } else if (matchedEntities.length > 0) {
      freemailImpersonation = true;
      riskBoost += 40;
      senderSignals.push(
        `Nama entitas/merek (${matchedEntities.join(", ")}) disematkan pada alamat email publik gratis (${fromDomain}).`,
      );
      factors.push({
        category: "sender",
        label: `Nama entitas/merek (${matchedEntities.join(", ")}) pada webmail publik (${fromDomain})`,
        points: 40,
      });
    }
  }

  // Detect Display Name spoofing (official org name or another email inside Display Name)
  if (displayName && fromAddress) {
    const embeddedEmail = displayName.match(EMAIL_IN_TEXT_REGEX)?.[0]?.toLowerCase();
    const embeddedDomain = embeddedEmail?.split("@")[1] ?? "";
    const lowerDisplay = displayName.toLowerCase();
    const claimsCorporateOrBrand =
      /\b(?:pt\.?|cv\.?|hrd?|bank|kemenkeu|djp|pajak|beacukai|security|admin|support|official|resmi|google|microsoft|logistics|rekrutmen)\b/i.test(
        lowerDisplay,
      ) || protectedBrandSlds.some((b) => lowerDisplay.includes(b));

    if (embeddedDomain && fromDomain && embeddedDomain !== fromDomain) {
      displayNameSpoofing = true;
      riskBoost += 35;
      senderSignals.push(
        `Display Name menyematkan email palsu (${embeddedEmail}) yang berbeda dari pengirim sebenarnya (${fromAddress}).`,
      );
      factors.push({
        category: "sender",
        label: `Display Name menyematkan alamat email palsu (${embeddedEmail})`,
        points: 35,
      });
    } else if (claimsCorporateOrBrand && isFreeWebmail) {
      displayNameSpoofing = true;
      riskBoost += 25;
      senderSignals.push(
        `Display Name "${displayName}" mengklaim identitas resmi namun dikirim dari email publik gratis (${fromDomain}).`,
      );
      factors.push({
        category: "sender",
        label: `Display Name resmi dikirim via webmail publik (${fromDomain})`,
        points: 25,
      });
    }
  }

  // Inspect subject + body for Indonesian & English phishing lures
  const combinedContent = [subject ?? "", bodyText].filter(Boolean).join("\n");
  if (combinedContent.length > 0) {
    for (const rule of PHISHING_CONTENT_RULES) {
      if (rule.regex.test(combinedContent)) {
        riskBoost += rule.weight;
        contentSignals.push(rule.label);
        factors.push({ category: "content", label: rule.label, points: rule.weight });
      }
    }
  }

  if ((params.mismatchedHtmlLinks?.length ?? 0) > 0) {
    riskBoost += 35;
    const first = params.mismatchedHtmlLinks?.[0];
    contentSignals.push(
      `Tautan HTML menipu: teks menampilkan "${first?.visible}" tetapi mengarah ke "${first?.href}".`,
    );
    factors.push({
      category: "content",
      label: "Tautan HTML menipu (teks tampilan berbeda dari href)",
      points: 35,
    });
  }

  if ((params.headers?.attachmentSha256Hashes.length ?? 0) > 0) {
    riskBoost += 5;
    factors.push({ category: "content", label: "Lampiran berkas terdeteksi pada header", points: 5 });
  }

  // Domain-level missing SPF & DMARC warning on custom (non-freemail) sender domains
  if (
    params.domainEmailAuth &&
    fromDomain &&
    !isFreeWebmail &&
    !params.domainEmailAuth.hasSpf &&
    !params.domainEmailAuth.hasDmarc
  ) {
    riskBoost += 10;
    senderSignals.push(
      `Domain pengirim (${fromDomain}) tidak memiliki catatan DNS SPF maupun DMARC, sehingga rentan spoofing.`,
    );
    factors.push({
      category: "domain",
      label: `Domain (${fromDomain}) tanpa catatan DNS SPF dan DMARC`,
      points: 10,
    });
  }

  const extractedUrls = Array.from(
    new Set([
      ...(params.headers?.extractedUrls ?? []),
      ...extractUrlsFromText(combinedContent),
    ]),
  ).slice(0, 15);

  return {
    assessment: {
      fromAddress,
      displayName,
      replyToAddress,
      returnPathAddress: returnPathParsed,
      subject,
      isFreeWebmail,
      replyToMismatch,
      returnPathMismatch,
      displayNameSpoofing,
      freemailImpersonation,
      disposableEmailDetected,
      authFailures,
      senderSignals,
      contentSignals,
      extractedUrls,
      extractedUrlCount: extractedUrls.length,
      attachmentHashCount: params.headers?.attachmentSha256Hashes.length ?? 0,
      domainEmailAuth: params.domainEmailAuth,
      riskBoost: Math.min(riskBoost, 100),
    },
    factors,
  };
}

export function defangIoc(rawValue: string): string {
  const trimmed = rawValue.trim();
  if (!trimmed) return "";

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed
      .replace(/^https:\/\//i, "hxxps://")
      .replace(/^http:\/\//i, "hxxp://")
      .replace(/\./g, "[.]");
  }

  if (trimmed.includes("@")) {
    const [local, domain] = trimmed.split("@");
    return `${local}[@]${(domain ?? "").replace(/\./g, "[.]")}`;
  }

  return trimmed.replace(/\./g, "[.]");
}

function mapPhishingMitreTechniques(params: {
  typosquatting: TyposquattingFinding;
  emailAssessment?: EmailPhishingAssessment;
  warnings: string[];
  hasExternalHit?: boolean;
}): PhishingMitreTechnique[] {
  const hits: PhishingMitreTechnique[] = [];
  const seen = new Set<string>();
  const add = (item: PhishingMitreTechnique) => {
    if (!seen.has(item.techniqueId)) {
      seen.add(item.techniqueId);
      hits.push(item);
    }
  };

  const ea = params.emailAssessment;
  const joinedWarnings = params.warnings.join(" ").toLowerCase();

  if (ea?.freemailImpersonation || ea?.displayNameSpoofing) {
    add({
      techniqueId: "T1656",
      name: "Impersonation",
      tactic: "Defense Evasion / Initial Access",
      reason:
        "Pengirim menyamar sebagai departemen/perusahaan resmi (BEC atau rekrutmen palsu) menggunakan identitas yang tidak sah.",
      url: "https://attack.mitre.org/techniques/T1656/",
    });
  }

  if (ea?.freemailImpersonation || ea?.disposableEmailDetected) {
    add({
      techniqueId: "T1586.002",
      name: "Compromise / Abuse of Email Accounts",
      tactic: "Resource Development",
      reason:
        "Pelaku memanfaatkan akun webmail publik gratis atau email disposable untuk mengirim pesan phising tanpa domain korporat.",
      url: "https://attack.mitre.org/techniques/T1586/002/",
    });
  }

  if (
    params.typosquatting.isSuspected ||
    ea?.replyToMismatch ||
    ea?.returnPathMismatch ||
    joinedWarnings.includes("punycode") ||
    joinedWarnings.includes("tautan html menipu")
  ) {
    add({
      techniqueId: "T1036",
      name: "Masquerading",
      tactic: "Defense Evasion",
      reason:
        "Terdeteksi teknik penyamaran domain tiruan (typosquatting), ketidakcocokan Reply-To/Return-Path, atau manipulasi tautan.",
      url: "https://attack.mitre.org/techniques/T1036/",
    });
  }

  if (
    params.typosquatting.isSuspected ||
    (ea?.extractedUrlCount ?? 0) > 0 ||
    joinedWarnings.includes("pemendek tautan") ||
    joinedWarnings.includes("tautan") ||
    params.hasExternalHit
  ) {
    add({
      techniqueId: "T1566.002",
      name: "Phising: Spearphising Link",
      tactic: "Initial Access",
      reason:
        "Target mengandung tautan phising, URL shortener, domain baru/berisiko tinggi, atau tercatat di intelijen ancaman.",
      url: "https://attack.mitre.org/techniques/T1566/002/",
    });
  }

  if (
    (ea?.attachmentHashCount ?? 0) > 0 ||
    joinedWarnings.includes("lampiran berisiko")
  ) {
    add({
      techniqueId: "T1566.001",
      name: "Phising: Spearphising Attachment",
      tactic: "Initial Access",
      reason: "Email menyertakan atau merujuk lampiran berkas berisiko tinggi (.apk/.exe/arsip).",
      url: "https://attack.mitre.org/techniques/T1566/001/",
    });
  }

  if (
    joinedWarnings.includes("kredensial") ||
    joinedWarnings.includes("rekrutmen") ||
    joinedWarnings.includes("urgensi")
  ) {
    add({
      techniqueId: "T1598",
      name: "Phising for Information",
      tactic: "Reconnaissance / Initial Access",
      reason:
        "Pesan menggunakan rekayasa sosial (urgensi, permintaan OTP/password, atau modus biaya rekrutmen/transfer).",
      url: "https://attack.mitre.org/techniques/T1598/",
    });
  }

  return hits;
}

function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildPhishingDefenseRules(params: {
  target: string;
  normalizedDomain: string | null;
  emailAssessment?: EmailPhishingAssessment;
}): PhishingDefenseRules {
  const ea = params.emailAssessment;
  const sender = ea?.fromAddress ?? null;
  const replyTo = ea?.replyToAddress ?? null;
  const isFreemail = Boolean(ea?.isFreeWebmail);

  const customDomainsToBlock = new Set<string>();
  const targetDomain = params.normalizedDomain?.toLowerCase() ?? "";
  if (targetDomain && !FREE_WEBMAIL_DOMAINS.has(targetDomain) && targetDomain.includes(".")) {
    customDomainsToBlock.add(targetDomain);
  }
  if (replyTo) {
    const replyDomain = replyTo.split("@")[1]?.toLowerCase() ?? "";
    if (replyDomain && !FREE_WEBMAIL_DOMAINS.has(replyDomain)) {
      customDomainsToBlock.add(replyDomain);
    }
  }
  for (const url of ea?.extractedUrls ?? []) {
    const urlDomain = extractDomainIntelligence(url).etldPlusOne ?? "";
    if (urlDomain && !FREE_WEBMAIL_DOMAINS.has(urlDomain) && !URL_SHORTENER_DOMAINS.has(urlDomain)) {
      customDomainsToBlock.add(urlDomain);
    }
  }

  const gatewayLines: string[] = [
    "# GUARDIANS SOC - Aturan Blokir Email Gateway (Postfix header_checks / Transport)",
    "# Terapkan hanya setelah persetujuan HITL oleh Admin SOC.",
  ];

  if (sender) {
    gatewayLines.push(
      `/^From:.*${escapeRegexLiteral(sender)}/i  REJECT Terblokir oleh GUARDIANS SOC (Indikasi Phising/BEC)`,
    );
    if (isFreemail) {
      gatewayLines.push(
        `# Catatan: Hanya memblokir alamat pengirim spesifik (JANGAN blokir seluruh domain webmail publik).`,
      );
    }
  }
  if (replyTo && replyTo !== sender) {
    gatewayLines.push(
      `/^Reply-To:.*${escapeRegexLiteral(replyTo)}/i  REJECT Terblokir oleh GUARDIANS SOC (Reply-To Spoofing)`,
    );
  }
  for (const dom of Array.from(customDomainsToBlock).slice(0, 4)) {
    gatewayLines.push(
      `/@${escapeRegexLiteral(dom)}/i  REJECT Domain terindikasi phising oleh GUARDIANS SOC`,
    );
  }
  if (gatewayLines.length === 2) {
    gatewayLines.push(
      `/${escapeRegexLiteral(params.target)}/i  HOLD Karantina manual oleh GUARDIANS SOC`,
    );
  }

  const kqlFilters: string[] = [];
  if (sender) {
    kqlFilters.push(`SenderFromAddress =~ "${sender.replace(/"/g, "")}"`);
  }
  if (replyTo && replyTo !== sender) {
    kqlFilters.push(`SenderMailFromAddress =~ "${replyTo.replace(/"/g, "")}"`);
  }
  for (const dom of Array.from(customDomainsToBlock).slice(0, 3)) {
    kqlFilters.push(`SenderFromDomain =~ "${dom.replace(/"/g, "")}"`);
  }

  const kqlWhere =
    kqlFilters.length > 0
      ? kqlFilters.join("\n  or ")
      : `SenderFromDomain =~ "${(targetDomain || params.target).replace(/"/g, "")}"`;

  const siemKqlQuery = [
    "// GUARDIANS SOC - SIEM / Microsoft Defender Hunting Query (30 hari terakhir)",
    "EmailEvents",
    "| where Timestamp > ago(30d)",
    `| where ${kqlWhere}`,
    "| project Timestamp, NetworkMessageId, SenderFromAddress, RecipientEmailAddress, Subject, DeliveryAction, ThreatTypes",
    "| sort by Timestamp desc",
  ].join("\n");

  return {
    emailGatewayRule: gatewayLines.join("\n"),
    siemKqlQuery,
  };
}

function collectDefangedIocs(params: {
  target: string;
  normalizedDomain: string | null;
  emailAssessment?: EmailPhishingAssessment;
}): string[] {
  const rawSet = new Set<string>();
  const ea = params.emailAssessment;

  if (ea?.fromAddress) rawSet.add(ea.fromAddress);
  if (ea?.replyToAddress) rawSet.add(ea.replyToAddress);
  if (ea?.returnPathAddress) rawSet.add(ea.returnPathAddress);
  if (params.target && params.target !== "email-phising-content") {
    rawSet.add(params.target);
  }
  if (params.normalizedDomain && !FREE_WEBMAIL_DOMAINS.has(params.normalizedDomain)) {
    rawSet.add(params.normalizedDomain);
  }
  for (const url of ea?.extractedUrls ?? []) {
    rawSet.add(url);
  }

  return Array.from(rawSet)
    .map((item) => defangIoc(item))
    .filter(Boolean)
    .slice(0, 12);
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

export function applyExternalThreatIntelToAnalysis(
  analysis: OsintPhishingResult,
  externalIntel: OsintExternalIntel | null,
): OsintPhishingResult {
  if (!externalIntel) return analysis;

  let riskScore = analysis.riskScore;
  const warnings = [...analysis.warnings];
  const scoreBreakdown = [...(analysis.scoreBreakdown ?? [])];
  let hasExternalHit = false;

  if (externalIntel.urlhaus.found) {
    hasExternalHit = true;
    const boost = Math.max(0, 90 - riskScore);
    riskScore = Math.max(riskScore, 90);
    warnings.push(
      `URLhaus menandai host ini sebagai ancaman aktif (${externalIntel.urlhaus.threat ?? "malware/phising"}).`,
    );
    scoreBreakdown.push({
      category: "threat_intel",
      label: `URLhaus active threat (${externalIntel.urlhaus.threat ?? "phising"})`,
      points: boost > 0 ? boost : 90,
    });
  }

  if (externalIntel.virusTotal.malicious >= 3) {
    hasExternalHit = true;
    const boost = Math.max(0, 88 - riskScore);
    riskScore = Math.max(riskScore, 88);
    warnings.push(
      `VirusTotal mendeteksi ${externalIntel.virusTotal.malicious} engine AV menandai target sebagai malicious.`,
    );
    scoreBreakdown.push({
      category: "threat_intel",
      label: `VirusTotal (${externalIntel.virusTotal.malicious} engine AV malicious)`,
      points: boost > 0 ? boost : 88,
    });
  } else if (externalIntel.virusTotal.malicious >= 1) {
    hasExternalHit = true;
    const boost = Math.max(0, 60 - riskScore);
    riskScore = Math.max(riskScore, 60);
    warnings.push(
      `VirusTotal mendeteksi ${externalIntel.virusTotal.malicious} engine AV menandai target sebagai malicious.`,
    );
    scoreBreakdown.push({
      category: "threat_intel",
      label: `VirusTotal (${externalIntel.virusTotal.malicious} engine AV malicious)`,
      points: boost > 0 ? boost : 60,
    });
  } else if (externalIntel.virusTotal.suspicious >= 2) {
    hasExternalHit = true;
    const boost = Math.max(0, 45 - riskScore);
    riskScore = Math.max(riskScore, 45);
    warnings.push(
      `VirusTotal mendeteksi ${externalIntel.virusTotal.suspicious} engine AV menandai target sebagai suspicious.`,
    );
    scoreBreakdown.push({
      category: "threat_intel",
      label: `VirusTotal (${externalIntel.virusTotal.suspicious} engine AV suspicious)`,
      points: boost > 0 ? boost : 45,
    });
  }

  const clampedScore = Math.min(100, Math.max(0, Math.round(riskScore)));
  let verdict = scoreToVerdict(clampedScore);
  if (
    clampedScore === 0 &&
    externalIntel.virusTotal.found &&
    externalIntel.virusTotal.malicious === 0 &&
    externalIntel.virusTotal.suspicious === 0 &&
    !externalIntel.urlhaus.found &&
    !analysis.emailAssessment?.freemailImpersonation
  ) {
    verdict = "benign";
  }

  const mergedWarnings = Array.from(new Set(warnings));
  const mitreTechniques = mapPhishingMitreTechniques({
    typosquatting: analysis.typosquatting,
    emailAssessment: analysis.emailAssessment,
    warnings: mergedWarnings,
    hasExternalHit,
  });

  return {
    ...analysis,
    riskScore: clampedScore,
    verdict,
    warnings: mergedWarnings,
    scoreBreakdown,
    mitreTechniques,
  };
}

async function boundedLookup<T>(fn: () => Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      fn(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("DNS timeout")), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function analyzeOsintPhishing(
  rawInput: unknown,
  deps: OsintToolDeps = {},
): Promise<OsintPhishingResult> {
  const input = OsintPhishingInputSchema.parse(rawInput);
  const parsedRawEmail = input.rawEmail?.trim() ? parseRawEmailInput(input.rawEmail) : null;

  // Build merged email headers from explicit emailHeaders, parsed raw .eml, or direct email address target.
  const directEmailParsed = isDirectEmailInput(input.target)
    ? parseMailboxHeader(input.target)
    : { email: null, displayName: null };

  const mergedFromAddress =
    input.emailHeaders?.fromAddress ??
    parsedRawEmail?.fromAddress ??
    directEmailParsed.email ??
    undefined;

  const mergedDisplayName =
    input.emailHeaders?.displayName ??
    parsedRawEmail?.displayName ??
    directEmailParsed.displayName ??
    undefined;

  const mergedReplyTo =
    input.emailHeaders?.replyToAddress ?? parsedRawEmail?.replyToAddress ?? undefined;

  const mergedReturnPath =
    input.emailHeaders?.returnPath ?? parsedRawEmail?.returnPath ?? undefined;

  const mergedSubject =
    input.subject?.trim() ||
    input.emailHeaders?.subject?.trim() ||
    parsedRawEmail?.subject ||
    undefined;

  const mergedBodyText =
    input.bodyText?.trim() ||
    input.emailHeaders?.bodyText?.trim() ||
    parsedRawEmail?.bodyText ||
    undefined;

  const mergedExtractedUrls = Array.from(
    new Set([
      ...(input.emailHeaders?.extractedUrls ?? []),
      ...(parsedRawEmail?.extractedUrls ?? []),
      ...extractUrlsFromText([mergedSubject ?? "", mergedBodyText ?? ""].join("\n")),
    ]),
  ).slice(0, 15);

  const mergedEmailHeaders: EmailHeaderAuth | undefined = mergedFromAddress
    ? {
        fromAddress: mergedFromAddress,
        displayName: mergedDisplayName,
        replyToAddress: mergedReplyTo,
        returnPath: mergedReturnPath,
        subject: mergedSubject,
        bodyText: mergedBodyText,
        spfResult:
          input.emailHeaders?.spfResult && input.emailHeaders.spfResult !== "unknown"
            ? input.emailHeaders.spfResult
            : (parsedRawEmail?.spfResult ?? "unknown"),
        dkimResult:
          input.emailHeaders?.dkimResult && input.emailHeaders.dkimResult !== "unknown"
            ? input.emailHeaders.dkimResult
            : (parsedRawEmail?.dkimResult ?? "unknown"),
        dmarcResult:
          input.emailHeaders?.dmarcResult && input.emailHeaders.dmarcResult !== "unknown"
            ? input.emailHeaders.dmarcResult
            : (parsedRawEmail?.dmarcResult ?? "unknown"),
        extractedUrls: mergedExtractedUrls,
        attachmentSha256Hashes: input.emailHeaders?.attachmentSha256Hashes ?? [],
      }
    : undefined;

  // Choose primary inspection target: explicit target -> first extracted URL -> From email -> fallback label.
  const effectiveTarget =
    input.target.trim() ||
    mergedExtractedUrls[0] ||
    mergedFromAddress ||
    "email-phising-content";

  const intel = extractDomainIntelligence(effectiveTarget);
  const warnings: string[] = [];
  const emptyDns: DnsRecordsSummary = { a: [], aaaa: [], mx: [], txt: [] };

  // SSRF Guard: block private, loopback, metadata, and internal institutional targets before any network I/O.
  const hostname = intel.hostname ?? effectiveTarget.trim().toLowerCase();
  const sensitiveCheck = detectSensitiveIndicators(
    `${effectiveTarget} ${hostname}`,
    deps.internalDomains ?? [],
  );
  const isBlockedTarget =
    isPrivateOrReservedIpv4(hostname) ||
    isPrivateOrReservedIpv6(hostname) ||
    sensitiveCheck.hasSensitiveData;

  if (isBlockedTarget) {
    return OsintPhishingResultSchema.parse({
      target: effectiveTarget,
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
  let dmarcTxtRecords: string[] = [];
  let dnsStatus: NonNullable<OsintPhishingResult["lookupStatus"]>["dns"] = "skipped";

  if (dnsTarget && !intel.isIp && !deps.skipNetwork) {
    const dmarcLookupHost = intel.etldPlusOne ? `_dmarc.${intel.etldPlusOne}` : null;
    const timeoutMs = deps.dnsTimeoutMs ?? 6_000;
    // NXDOMAIN (ENOTFOUND) and "no such record" (ENODATA) are answers, not failed lookups.
    const answered =
      <T,>(lookup: () => Promise<T[]>) =>
      () =>
        lookup().catch((error: unknown) => {
          const code = (error as { code?: unknown } | null)?.code;
          if (code === "ENOTFOUND" || code === "ENODATA") return [] as T[];
          throw error;
        });
    const [a, aaaa, mx, txtRaw, dmarcRaw] = await Promise.allSettled([
      boundedLookup(answered(() => dnsResolver.resolveA(dnsTarget)), timeoutMs),
      boundedLookup(answered(() => dnsResolver.resolveAAAA(dnsTarget)), timeoutMs),
      boundedLookup(answered(() => dnsResolver.resolveMx(dnsTarget)), timeoutMs),
      boundedLookup(answered(() => dnsResolver.resolveTxt(dnsTarget)), timeoutMs),
      dmarcLookupHost
        ? boundedLookup(answered(() => dnsResolver.resolveTxt(dmarcLookupHost)), timeoutMs)
        : Promise.resolve([] as string[][]),
    ]);

    dnsSummary = {
      a: a.status === "fulfilled" ? a.value : [],
      aaaa: aaaa.status === "fulfilled" ? aaaa.value : [],
      mx: mx.status === "fulfilled" ? mx.value : [],
      txt: txtRaw.status === "fulfilled" ? txtRaw.value.map((chunks) => chunks.join("")) : [],
    };
    dmarcTxtRecords =
      dmarcRaw.status === "fulfilled"
        ? dmarcRaw.value.map((chunks) => chunks.join(""))
        : [];
    const failed = [a, aaaa, mx, txtRaw].filter((item) => item.status === "rejected").length;
    dnsStatus =
      failed === 4
        ? "error"
        : failed
          ? "partial"
          : Object.values(dnsSummary).some((items) => items.length)
            ? "ok"
            : "empty";
    if (failed) {
      warnings.push(
        "Sebagian atau seluruh record DNS tidak dapat diperiksa; data kosong bukan bukti aman.",
      );
    }
  }

  const hasDnsResponses =
    dnsSummary.a.length > 0 ||
    dnsSummary.aaaa.length > 0 ||
    dnsSummary.mx.length > 0 ||
    dnsSummary.txt.length > 0;

  const domainEmailAuth = hasDnsResponses
    ? {
        hasSpf: dnsSummary.txt.some((record) => record.toLowerCase().includes("v=spf1")),
        hasDmarc: dmarcTxtRecords.some((record) => record.toLowerCase().includes("v=dmarc1")),
        hasMx: dnsSummary.mx.length > 0,
      }
    : undefined;

  let rdapSummary: RdapSummary | null = null;
  if (input.includeRdap && intel.etldPlusOne && !deps.skipNetwork) {
    rdapSummary = await safeResolve(
      () => rdapClient.lookupDomain(intel.etldPlusOne ?? ""),
      null,
    );
  }

  // Run typosquatting against the primary domain AND all extracted URLs from the email.
  let typosquatting: TyposquattingFinding = intel.hostname
    ? detectTyposquatting(intel.hostname, input.protectedBrands)
    : { isSuspected: false, matchedBrand: null, editDistance: null, signals: [] };

  if (!typosquatting.isSuspected && mergedExtractedUrls.length > 0) {
    for (const extractedUrl of mergedExtractedUrls) {
      const urlCheck = detectTyposquatting(extractedUrl, input.protectedBrands);
      if (urlCheck.isSuspected) {
        typosquatting = urlCheck;
        break;
      }
    }
  }

  const shouldRunEmailAssessment = Boolean(
    mergedEmailHeaders || mergedSubject || mergedBodyText || parsedRawEmail,
  );
  const emailEval = shouldRunEmailAssessment
    ? assessEmailPhishing({
        headers: mergedEmailHeaders,
        subject: mergedSubject,
        bodyText: mergedBodyText,
        mismatchedHtmlLinks:
          parsedRawEmail?.mismatchedHtmlLinks ?? detectMismatchedHtmlLinks(mergedBodyText ?? ""),
        protectedBrands: input.protectedBrands,
        domainEmailAuth,
      })
    : undefined;
  const emailAssessment = emailEval?.assessment;

  let riskScore = 0;
  const scoreBreakdown: PhishingScoreFactor[] = [];

  if (typosquatting.isSuspected) {
    riskScore += 45;
    warnings.push(`Suspected typosquatting targeting ${typosquatting.matchedBrand}`);
    scoreBreakdown.push({
      category: "domain",
      label: `Typosquatting / domain tiruan (${typosquatting.matchedBrand})`,
      points: 45,
    });
  }

  const tld = intel.etldPlusOne?.split(".").pop() ?? "";
  if (SUSPICIOUS_PHISHING_TLDS.has(tld)) {
    riskScore += 15;
    warnings.push(`High-abuse TLD detected (.${tld})`);
    scoreBreakdown.push({
      category: "domain",
      label: `TLD berisiko tinggi / sering disalahgunakan (.${tld})`,
      points: 15,
    });
  }

  if (rdapSummary?.registrationDate) {
    const registeredAt = Date.parse(rdapSummary.registrationDate);
    if (!Number.isNaN(registeredAt)) {
      const ageDays = (Date.now() - registeredAt) / (1000 * 60 * 60 * 24);
      if (ageDays >= 0 && ageDays <= 30) {
        riskScore += 20;
        warnings.push("Newly registered domain (<= 30 days)");
        scoreBreakdown.push({
          category: "domain",
          label: `Domain baru terdaftar (${Math.round(ageDays)} hari)`,
          points: 20,
        });
      }
    }
  }

  // Evaluate URL-level phishing heuristics on primary target and extracted email URLs.
  const urlsToInspect = Array.from(
    new Set([effectiveTarget, ...mergedExtractedUrls].filter(Boolean)),
  ).slice(0, 8);
  let urlHeuristicCap = 0;
  for (const candidateUrl of urlsToInspect) {
    const urlCheck = evaluateUrlHeuristics(candidateUrl, input.protectedBrands);
    if (urlCheck.score > 0) {
      urlHeuristicCap = Math.min(50, urlHeuristicCap + urlCheck.score);
      for (const w of urlCheck.warnings) {
        warnings.push(w);
      }
      for (const factor of urlCheck.factors) {
        if (!scoreBreakdown.some((item) => item.label === factor.label)) {
          scoreBreakdown.push(factor);
        }
      }
    }
  }
  riskScore += urlHeuristicCap;

  if (emailAssessment && emailEval) {
    riskScore += emailAssessment.riskBoost;
    scoreBreakdown.push(...emailEval.factors);
    if (emailAssessment.authFailures.length > 0) {
      warnings.push(`Email auth failures: ${emailAssessment.authFailures.join(", ")}`);
    }
    for (const signal of emailAssessment.senderSignals ?? []) {
      warnings.push(signal);
    }
    for (const signal of emailAssessment.contentSignals ?? []) {
      warnings.push(signal);
    }
  }

  const clampedScore = Math.min(100, Math.max(0, Math.round(riskScore)));
  const uniqueWarnings = Array.from(new Set(warnings));
  const mitreTechniques = mapPhishingMitreTechniques({
    typosquatting,
    emailAssessment,
    warnings: uniqueWarnings,
  });
  const defangedIocs = collectDefangedIocs({
    target: effectiveTarget,
    normalizedDomain: intel.hostname,
    emailAssessment,
  });
  const defenseRules = buildPhishingDefenseRules({
    target: effectiveTarget,
    normalizedDomain: intel.hostname,
    emailAssessment,
  });

  return OsintPhishingResultSchema.parse({
    target: effectiveTarget,
    normalizedDomain: intel.hostname,
    etldPlusOne: intel.etldPlusOne,
    subdomain: intel.subdomain,
    isPublicSuffixValid: intel.isPublicSuffixValid,
    blockedBySsrfGuard: false,
    dns: dnsSummary,
    rdap: rdapSummary,
    typosquatting,
    emailAssessment,
    scoreBreakdown,
    mitreTechniques,
    defangedIocs,
    defenseRules,
    riskScore: clampedScore,
    verdict: scoreToVerdict(clampedScore),
    warnings: uniqueWarnings,
    lookupStatus: {
      dns: dnsStatus,
      rdap:
        !deps.skipNetwork && input.includeRdap && intel.etldPlusOne
          ? rdapSummary
            ? "ok"
            : "error"
          : "skipped",
    },
  });
}
