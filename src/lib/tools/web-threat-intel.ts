import dns from "node:dns/promises";
import net from "node:net";
import { z } from "zod";
import type {
  BulkThreatBatchReport,
  BulkThreatCheckItem,
  RedirectHop,
  RedirectTraceSummary,
  ThreatFeedProviderResult,
  ThreatIndicatorItem,
  ThreatIndicatorKind,
  ThreatIntelReport,
  ThreatReputationStatus,
} from "@/features/web-security/types";
import {
  detectTyposquatting,
  extractDomainIntelligence,
} from "@/lib/tools/osint-phishing";
import {
  assertSafePublicHost,
  assertSafePublicPort,
  clampScanTimeoutMs,
  isBlockedIpAddress,
  normalizeWebTargetUrl,
  sanitizeControlChars,
  stripHostBrackets,
  type DnsLookupFn,
} from "@/lib/tools/ssrf-guard";

export const ThreatCheckInputSchema = z.object({
  indicator: z
    .string()
    .transform((v) => sanitizeControlChars(v, 2048))
    .refine((v) => v.length >= 3, "Masukkan URL, domain, alamat IP, atau hash MD5/SHA-256."),
  protectedBrands: z.array(z.string().trim().min(1)).max(50).optional(),
});

export type ThreatCheckInput = z.input<typeof ThreatCheckInputSchema>;

export interface ThreatIntelDnsResolver {
  resolveA: (hostname: string) => Promise<string[]>;
  resolveAAAA: (hostname: string) => Promise<string[]>;
  resolveMx: (hostname: string) => Promise<Array<{ exchange: string; priority: number }>>;
  resolveTxt: (hostname: string) => Promise<string[][]>;
}

export interface ThreatIntelDependencies {
  fetchImpl?: typeof fetch;
  dnsLookupImpl?: DnsLookupFn;
  dnsResolver?: ThreatIntelDnsResolver;
  virusTotalApiKey?: string;
  googleSafeBrowsingApiKey?: string;
  timeoutMs?: number;
}

const DEFAULT_PROTECTED_BRANDS = [
  "google.com",
  "microsoft.com",
  "apple.com",
  "paypal.com",
  "bca.co.id",
  "bri.co.id",
  "bankmandiri.co.id",
  "bni.co.id",
  "tokopedia.com",
  "shopee.co.id",
  "dana.id",
  "ovo.id",
  "gojek.com",
  "kemenkeu.go.id",
  "pajak.go.id",
  "kominfo.go.id",
];

const URL_SHORTENER_DOMAINS = new Set([
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "s.id",
  "cutt.ly",
  "rb.gy",
  "is.gd",
  "ow.ly",
  "shorturl.at",
  "rebrand.ly",
  "tiny.cc",
]);

const HIGH_ABUSE_TLDS = new Set([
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
  "loan",
  "buzz",
  "club",
  "monster",
]);

const PHISHING_KEYWORDS = [
  "verify",
  "login",
  "signin",
  "suspend",
  "blokir",
  "rekening",
  "otp",
  "hadiah",
  "undian",
  "klaim",
  "update-akun",
  "confirm",
  "kurir",
  "paket",
  "resmi",
];

// Well-known deterministic test hashes so hash verification works in Mode Demo / Heuristik Lokal.
const KNOWN_LOCAL_MALICIOUS_HASHES: Record<string, { label: string; family: string }> = {
  "44d88612fea8a8f36de82e1278abb02f": {
    label: "EICAR-Test-File (MD5)",
    family: "Standard Antivirus Test Signature",
  },
  "275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f": {
    label: "EICAR-Test-File (SHA-256)",
    family: "Standard Antivirus Test Signature",
  },
  "094fd325049b8a9cf6d3e5ef2a6d4cc6a567d7d49c35f8bb8dd9e3c6acf3d78d": {
    label: "Sample Malware Stealer Hash (Demo)",
    family: "Trojan.Stealer.Demo",
  },
};

const DEFAULT_DNS_RESOLVER: ThreatIntelDnsResolver = {
  resolveA: (hostname) => dns.resolve4(hostname),
  resolveAAAA: (hostname) => dns.resolve6(hostname),
  resolveMx: (hostname) => dns.resolveMx(hostname),
  resolveTxt: (hostname) => dns.resolveTxt(hostname),
};

export function detectIndicatorKind(raw: string): ThreatIndicatorKind {
  const cleaned = sanitizeControlChars(raw, 2048);
  const lower = cleaned.toLowerCase();

  if (/^[a-f0-9]{64}$/.test(lower)) return "sha256";
  if (/^[a-f0-9]{32}$/.test(lower)) return "md5";

  const bareHost = stripHostBrackets(lower);
  if (net.isIP(bareHost) !== 0) return "ip";

  if (/^https?:\/\//i.test(cleaned)) return "url";

  if (cleaned.includes("/") || cleaned.includes("?") || cleaned.includes("#")) {
    return "url";
  }

  return "domain";
}

function scoreToReputationStatus(score: number): ThreatReputationStatus {
  if (score >= 65) return "Berbahaya";
  if (score >= 30) return "Mencurigakan";
  return "Aman";
}

function encodeUrlForVirusTotal(url: string): string {
  return Buffer.from(url, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

async function safeResolve<T>(
  fn: () => Promise<T>,
  fallback: T,
  timeoutMs = 3_500,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      fn(),
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error("DNS timeout")), timeoutMs);
      }),
    ]);
  } catch {
    return fallback;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function traceRedirectChain(
  startUrl: string,
  deps: {
    fetchImpl: typeof fetch;
    dnsLookupImpl: DnsLookupFn;
    timeoutMs: number;
    maxHops?: number;
  },
): Promise<RedirectTraceSummary> {
  const maxHops = deps.maxHops ?? 8;
  const deadline = Date.now() + clampScanTimeoutMs(deps.timeoutMs);
  const hops: RedirectHop[] = [];
  const visited = new Set<string>();

  let currentUrl = startUrl;
  let hasProtocolDowngrade = false;
  let hasCrossDomainJump = false;
  let hasRedirectLoop = false;
  let usesUrlShortener = false;
  let blockedBySsrf = false;
  let blockReason: string | undefined;

  const initialIntel = extractDomainIntelligence(startUrl);
  if (initialIntel.etldPlusOne && URL_SHORTENER_DOMAINS.has(initialIntel.etldPlusOne)) {
    usesUrlShortener = true;
  }

  for (let hopIndex = 1; hopIndex <= maxHops; hopIndex += 1) {
    if (visited.has(currentUrl)) {
      hasRedirectLoop = true;
      hops.push({
        hop: hopIndex,
        url: currentUrl,
        statusCode: null,
        location: null,
        durationMs: 0,
        protocolDowngrade: false,
        crossDomainJump: false,
        note: "Redirect loop terdeteksi; pelacakan dihentikan.",
      });
      break;
    }
    visited.add(currentUrl);

    let parsedCurrent: URL;
    try {
      parsedCurrent = new URL(currentUrl);
    } catch {
      break;
    }

    const hopStart = Date.now();
    try {
      assertSafePublicPort(parsedCurrent.port);
      await assertSafePublicHost(parsedCurrent.hostname, deps.dnsLookupImpl);
    } catch (err) {
      blockedBySsrf = true;
      blockReason = err instanceof Error ? err.message : "Target diblokir SSRF Guard.";
      hops.push({
        hop: hopIndex,
        url: currentUrl,
        statusCode: null,
        location: null,
        durationMs: Date.now() - hopStart,
        protocolDowngrade: false,
        crossDomainJump: false,
        blockedBySsrf: true,
        note: blockReason,
      });
      break;
    }

    const remainingMs = deadline - Date.now();
    if (remainingMs <= 400) {
      hops.push({
        hop: hopIndex,
        url: currentUrl,
        statusCode: null,
        location: null,
        durationMs: 0,
        protocolDowngrade: false,
        crossDomainJump: false,
        note: "Batas waktu pelacakan 8 detik tercapai.",
      });
      break;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(remainingMs, 3_500));

    try {
      const res = await deps.fetchImpl(currentUrl, {
        method: "GET",
        redirect: "manual",
        headers: { "User-Agent": "GUARDIANS-RedirectTracer/2.0" },
        signal: controller.signal,
      });

      const location = res.headers.get("location");
      const isRedirect = res.status >= 300 && res.status < 400 && Boolean(location);
      void res.body?.cancel?.();

      if (!isRedirect || !location) {
        hops.push({
          hop: hopIndex,
          url: currentUrl,
          statusCode: res.status,
          location: null,
          durationMs: Date.now() - hopStart,
          protocolDowngrade: false,
          crossDomainJump: false,
          note: "Tujuan akhir tercapai.",
        });
        break;
      }

      const nextUrlObj = new URL(location, currentUrl);
      const protocolDowngrade =
        parsedCurrent.protocol === "https:" && nextUrlObj.protocol === "http:";
      const prevRoot = extractDomainIntelligence(currentUrl).etldPlusOne;
      const nextRoot = extractDomainIntelligence(nextUrlObj.toString()).etldPlusOne;
      const crossDomainJump = Boolean(prevRoot && nextRoot && prevRoot !== nextRoot);

      if (protocolDowngrade) hasProtocolDowngrade = true;
      if (crossDomainJump) hasCrossDomainJump = true;
      if (nextRoot && URL_SHORTENER_DOMAINS.has(nextRoot)) usesUrlShortener = true;

      if (nextUrlObj.protocol !== "http:" && nextUrlObj.protocol !== "https:") {
        blockedBySsrf = true;
        blockReason = `SSRF Guard: redirect menuju protokol tidak diizinkan (${nextUrlObj.protocol}).`;
        hops.push({
          hop: hopIndex,
          url: currentUrl,
          statusCode: res.status,
          location: nextUrlObj.toString(),
          durationMs: Date.now() - hopStart,
          protocolDowngrade,
          crossDomainJump,
          blockedBySsrf: true,
          note: blockReason,
        });
        break;
      }

      // Check SSRF port & host immediately for next hop before continuing loop.
      try {
        assertSafePublicPort(nextUrlObj.port);
        await assertSafePublicHost(nextUrlObj.hostname, deps.dnsLookupImpl);
      } catch (err) {
        blockedBySsrf = true;
        blockReason = err instanceof Error ? err.message : "Redirect menuju host privat diblokir SSRF Guard.";
        hops.push({
          hop: hopIndex,
          url: currentUrl,
          statusCode: res.status,
          location: nextUrlObj.toString(),
          durationMs: Date.now() - hopStart,
          protocolDowngrade,
          crossDomainJump,
          blockedBySsrf: true,
          note: blockReason,
        });
        break;
      }

      // Never forward embedded credentials across redirected hops.
      nextUrlObj.username = "";
      nextUrlObj.password = "";

      hops.push({
        hop: hopIndex,
        url: currentUrl,
        statusCode: res.status,
        location: nextUrlObj.toString(),
        durationMs: Date.now() - hopStart,
        protocolDowngrade,
        crossDomainJump,
        note: protocolDowngrade
          ? "Penurunan protokol HTTPS ke HTTP terdeteksi."
          : crossDomainJump
            ? `Pengalihan lintas domain ke ${nextRoot ?? nextUrlObj.hostname}.`
            : "Pengalihan dalam domain yang sama.",
      });

      currentUrl = nextUrlObj.toString();
    } catch (err) {
      hops.push({
        hop: hopIndex,
        url: currentUrl,
        statusCode: null,
        location: null,
        durationMs: Date.now() - hopStart,
        protocolDowngrade: false,
        crossDomainJump: false,
        note:
          err instanceof Error
            ? `Koneksi hop terhenti: ${err.message}`
            : "Koneksi hop gagal.",
      });
      break;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    traced: hops.length > 0,
    startUrl,
    finalUrl: currentUrl,
    totalHops: hops.length,
    hasProtocolDowngrade,
    hasCrossDomainJump,
    hasRedirectLoop,
    usesUrlShortener,
    blockedBySsrf,
    blockReason,
    hops,
  };
}

async function queryRdapSummary(
  etldPlusOne: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<ThreatIntelReport["whoisRdap"]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(4_500, clampScanTimeoutMs(timeoutMs)));
  try {
    const res = await fetchImpl(
      `https://rdap.org/domain/${encodeURIComponent(etldPlusOne)}`,
      {
        // rdap.org answers 403 to clients that send no User-Agent.
        headers: { Accept: "application/rdap+json", "User-Agent": "GUARDIANS-DomainCheck/1.0" },
        signal: controller.signal,
      },
    );
    if (!res.ok) return null;

    const body = (await res.json()) as {
      status?: string[];
      events?: Array<{ eventAction?: string; eventDate?: string }>;
      entities?: Array<{
        roles?: string[];
        vcardArray?: [string, Array<[string, Record<string, unknown>, string, string]>];
      }>;
    };

    const regEvent = body.events?.find((e) => e.eventAction === "registration");
    const expEvent = body.events?.find((e) => e.eventAction === "expiration");
    const regDate = regEvent?.eventDate ?? null;
    const expDate = expEvent?.eventDate ?? null;

    let domainAgeDays: number | null = null;
    if (regDate) {
      const ts = Date.parse(regDate);
      if (!Number.isNaN(ts)) {
        domainAgeDays = Math.max(0, Math.floor((Date.now() - ts) / 86_400_000));
      }
    }

    let registrar: string | null = null;
    const registrarEntity = body.entities?.find((e) => e.roles?.includes("registrar"));
    const fnRow = registrarEntity?.vcardArray?.[1]?.find((row) => row[0] === "fn");
    if (fnRow && typeof fnRow[3] === "string") {
      registrar = fnRow[3];
    }

    return {
      registrar,
      registrationDate: regDate,
      expirationDate: expDate,
      domainAgeDays,
      statuses: Array.isArray(body.status) ? body.status : [],
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function queryVirusTotalFeed(params: {
  indicatorKind: ThreatIndicatorKind;
  target: string;
  apiKey?: string;
  fetchImpl: typeof fetch;
  timeoutMs: number;
  localRiskHint: number;
  knownLocalHashHit?: { label: string; family: string };
}): Promise<ThreatFeedProviderResult> {
  if (!params.apiKey) {
    if (params.knownLocalHashHit) {
      return {
        provider: "VirusTotal",
        mode: "demo_local_heuristic",
        queried: false,
        flagged: true,
        verdictSummary: `Mode Demo / Heuristik Lokal: Hash cocok dengan tanda bahaya lokal (${params.knownLocalHashHit.label}). Isi VIRUSTOTAL_API_KEY untuk pengecekan 70+ mesin antivirus nyata.`,
        stats: { malicious: 1, suspicious: 0, harmless: 0 },
      };
    }

    const demoFlagged = params.localRiskHint >= 50;
    return {
      provider: "VirusTotal",
      mode: "demo_local_heuristic",
      queried: false,
      flagged: demoFlagged,
      verdictSummary: demoFlagged
        ? "Mode Demo / Heuristik Lokal: Indikator memicu sinyal risiko tinggi lokal (VIRUSTOTAL_API_KEY belum diisi)."
        : "Mode Demo / Heuristik Lokal: Tidak ada tanda berbahaya pada heuristik lokal (isi VIRUSTOTAL_API_KEY di .env.local untuk reputasi live).",
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(5_500, clampScanTimeoutMs(params.timeoutMs)));

  try {
    let endpoint: string;
    if (params.indicatorKind === "md5" || params.indicatorKind === "sha256") {
      endpoint = `https://www.virustotal.com/api/v3/files/${encodeURIComponent(params.target.toLowerCase())}`;
    } else if (params.indicatorKind === "ip") {
      endpoint = `https://www.virustotal.com/api/v3/ip_addresses/${encodeURIComponent(params.target)}`;
    } else if (params.indicatorKind === "url") {
      endpoint = `https://www.virustotal.com/api/v3/urls/${encodeUrlForVirusTotal(params.target)}`;
    } else {
      endpoint = `https://www.virustotal.com/api/v3/domains/${encodeURIComponent(params.target)}`;
    }

    const res = await params.fetchImpl(endpoint, {
      headers: { "x-apikey": params.apiKey, Accept: "application/json" },
      signal: controller.signal,
    });

    if (res.status === 404) {
      return {
        provider: "VirusTotal",
        mode: "live_api",
        queried: true,
        flagged: false,
        verdictSummary: "Belum ada catatan ancaman di basis data VirusTotal.",
        stats: { malicious: 0, suspicious: 0, harmless: 0, undetected: 0 },
      };
    }

    if (!res.ok) {
      return {
        provider: "VirusTotal",
        mode: "live_api",
        queried: true,
        flagged: false,
        verdictSummary: `VirusTotal API mengembalikan HTTP ${res.status}.`,
        error: `HTTP ${res.status}`,
      };
    }

    const payload = (await res.json()) as {
      data?: {
        attributes?: {
          last_analysis_stats?: {
            malicious?: number;
            suspicious?: number;
            harmless?: number;
            undetected?: number;
          };
        };
      };
    };

    const stats = payload.data?.attributes?.last_analysis_stats;
    const malicious = stats?.malicious ?? 0;
    const suspicious = stats?.suspicious ?? 0;
    const harmless = stats?.harmless ?? 0;
    const undetected = stats?.undetected ?? 0;

    return {
      provider: "VirusTotal",
      mode: "live_api",
      queried: true,
      flagged: malicious > 0 || suspicious >= 2,
      verdictSummary:
        malicious > 0
          ? `Terdeteksi berbahaya oleh ${malicious} vendor keamanan (suspicious: ${suspicious}).`
          : suspicious > 0
            ? `Ditandai mencurigakan oleh ${suspicious} vendor keamanan.`
            : `Bersih di VirusTotal (${harmless} vendor menilai aman).`,
      stats: { malicious, suspicious, harmless, undetected },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      provider: "VirusTotal",
      mode: "live_api",
      queried: true,
      flagged: false,
      verdictSummary: `Koneksi ke VirusTotal gagal (${message}).`,
      error: message,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function queryGoogleSafeBrowsingFeed(params: {
  urlToCheck: string | null;
  apiKey?: string;
  fetchImpl: typeof fetch;
  timeoutMs: number;
  localRiskHint: number;
}): Promise<ThreatFeedProviderResult> {
  if (!params.urlToCheck) {
    return {
      provider: "Google Safe Browsing",
      mode: params.apiKey ? "live_api" : "demo_local_heuristic",
      queried: false,
      flagged: false,
      verdictSummary: "Google Safe Browsing hanya berlaku untuk indikator URL atau domain.",
    };
  }

  if (!params.apiKey) {
    const demoFlagged = params.localRiskHint >= 60;
    return {
      provider: "Google Safe Browsing",
      mode: "demo_local_heuristic",
      queried: false,
      flagged: demoFlagged,
      verdictSummary: demoFlagged
        ? "Mode Demo / Heuristik Lokal: Pola URL menyerupai situs phishing/rekayasa sosial (GOOGLE_SAFE_BROWSING_API_KEY belum diisi)."
        : "Mode Demo / Heuristik Lokal: Tidak ditemukan kecocokan daftar phishing lokal (isi GOOGLE_SAFE_BROWSING_API_KEY untuk pengecekan live).",
      threatTypes: demoFlagged ? ["LOCAL_HEURISTIC_SOCIAL_ENGINEERING"] : [],
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(5_000, clampScanTimeoutMs(params.timeoutMs)));

  try {
    const res = await params.fetchImpl(
      `https://safebrowsing.googleapis.com/v4/threatMatches:find?key=${encodeURIComponent(params.apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          client: { clientId: "guardians-web-security", clientVersion: "2.0.0" },
          threatInfo: {
            threatTypes: [
              "MALWARE",
              "SOCIAL_ENGINEERING",
              "UNWANTED_SOFTWARE",
              "POTENTIALLY_HARMFUL_APPLICATION",
            ],
            platformTypes: ["ANY_PLATFORM"],
            threatEntryTypes: ["URL"],
            threatEntries: [{ url: params.urlToCheck }],
          },
        }),
        signal: controller.signal,
      },
    );

    if (!res.ok) {
      return {
        provider: "Google Safe Browsing",
        mode: "live_api",
        queried: true,
        flagged: false,
        verdictSummary: `Google Safe Browsing mengembalikan HTTP ${res.status}.`,
        error: `HTTP ${res.status}`,
      };
    }

    const body = (await res.json()) as {
      matches?: Array<{ threatType?: string }>;
    };
    const threatTypes = Array.from(
      new Set(
        (body.matches ?? [])
          .map((m) => m.threatType)
          .filter((t): t is string => Boolean(t)),
      ),
    );
    const flagged = threatTypes.length > 0;

    return {
      provider: "Google Safe Browsing",
      mode: "live_api",
      queried: true,
      flagged,
      verdictSummary: flagged
        ? `Terdaftar berbahaya di Google Safe Browsing: ${threatTypes.join(", ")}.`
        : "Tidak terdaftar dalam daftar ancaman Google Safe Browsing.",
      threatTypes,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      provider: "Google Safe Browsing",
      mode: "live_api",
      queried: true,
      flagged: false,
      verdictSummary: `Gagal menghubungi Google Safe Browsing (${message}).`,
      error: message,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function runThreatIntelligenceCheck(
  rawInput: ThreatCheckInput,
  deps: ThreatIntelDependencies = {},
): Promise<ThreatIntelReport> {
  const input = ThreatCheckInputSchema.parse(rawInput);
  const fetchImpl = deps.fetchImpl ?? fetch;
  const timeoutMs = clampScanTimeoutMs(deps.timeoutMs);
  const dnsLookupImpl: DnsLookupFn =
    deps.dnsLookupImpl ?? ((h: string) => dns.lookup(h, { all: true }));
  const dnsResolver = deps.dnsResolver ?? DEFAULT_DNS_RESOLVER;
  const vtKey =
    deps.virusTotalApiKey !== undefined
      ? deps.virusTotalApiKey.trim() || undefined
      : process.env.VIRUSTOTAL_API_KEY?.trim() || undefined;
  const gsbKey =
    deps.googleSafeBrowsingApiKey !== undefined
      ? deps.googleSafeBrowsingApiKey.trim() || undefined
      : process.env.GOOGLE_SAFE_BROWSING_API_KEY?.trim() || undefined;

  const indicatorKind = detectIndicatorKind(input.indicator);
  const indicators: ThreatIndicatorItem[] = [];
  let riskScore = 0;

  // --- Branch 1: File Hash (MD5 / SHA-256) ---
  if (indicatorKind === "md5" || indicatorKind === "sha256") {
    const normalizedHash = input.indicator.toLowerCase();
    const knownLocal = KNOWN_LOCAL_MALICIOUS_HASHES[normalizedHash];

    if (knownLocal) {
      riskScore += 85;
      indicators.push({
        id: "hash-local-signature",
        category: "hash",
        severity: "Critical",
        title: `Hash Cocok dengan Tanda Malware Dikenal (${knownLocal.label})`,
        detail: `Kategori: ${knownLocal.family}. Jangan membuka atau menjalankan berkas dengan hash ini.`,
      });
    } else {
      indicators.push({
        id: "hash-format-valid",
        category: "hash",
        severity: "Info",
        title: `Format Hash ${indicatorKind.toUpperCase()} Valid`,
        detail: `Panjang ${normalizedHash.length} karakter heksadesimal diverifikasi.`,
      });
    }

    const vtFeed = await queryVirusTotalFeed({
      indicatorKind,
      target: normalizedHash,
      apiKey: vtKey,
      fetchImpl,
      timeoutMs,
      localRiskHint: riskScore,
      knownLocalHashHit: knownLocal,
    });

    if (vtFeed.mode === "live_api" && vtFeed.stats) {
      if (vtFeed.stats.malicious > 0) {
        riskScore += Math.min(90, 45 + vtFeed.stats.malicious * 4);
        indicators.push({
          id: "vt-hash-malicious",
          category: "threat_feed",
          severity: "Critical",
          title: `Deteksi Malware di VirusTotal (${vtFeed.stats.malicious} vendor)`,
          detail: vtFeed.verdictSummary,
        });
      } else if (vtFeed.stats.suspicious > 0) {
        riskScore += 35;
        indicators.push({
          id: "vt-hash-suspicious",
          category: "threat_feed",
          severity: "Medium",
          title: `Hash Mencurigakan di VirusTotal (${vtFeed.stats.suspicious} vendor)`,
          detail: vtFeed.verdictSummary,
        });
      }
    }

    const clampedScore = Math.min(100, Math.max(0, Math.round(riskScore)));
    const demoFallbackActive = vtFeed.mode === "demo_local_heuristic";

    return {
      indicator: input.indicator,
      normalizedTarget: normalizedHash,
      indicatorKind,
      reputationStatus: scoreToReputationStatus(clampedScore),
      riskScore: clampedScore,
      demoFallbackActive,
      demoFallbackNotice: demoFallbackActive
        ? "Mode Demo / Heuristik Lokal aktif karena VIRUSTOTAL_API_KEY belum diisi di .env.local. Tambahkan API key untuk pengecekan reputasi hash 70+ mesin antivirus nyata."
        : null,
      indicators,
      redirectTrace: null,
      dns: null,
      whoisRdap: null,
      threatFeeds: [vtFeed],
      scannedAt: new Date().toISOString(),
    };
  }

  // --- Branch 2: IP Address ---
  if (indicatorKind === "ip") {
    const cleanIp = stripHostBrackets(input.indicator);
    if (isBlockedIpAddress(cleanIp)) {
      throw new Error(
        `SSRF Guard: alamat IP '${cleanIp}' diblokir karena termasuk IP privat, loopback, atau metadata cloud.`,
      );
    }

    const vtFeed = await queryVirusTotalFeed({
      indicatorKind: "ip",
      target: cleanIp,
      apiKey: vtKey,
      fetchImpl,
      timeoutMs,
      localRiskHint: 0,
    });

    if (vtFeed.mode === "live_api" && vtFeed.stats) {
      if (vtFeed.stats.malicious > 0) {
        riskScore += Math.min(90, 45 + vtFeed.stats.malicious * 5);
        indicators.push({
          id: "vt-ip-malicious",
          category: "threat_feed",
          severity: "Critical",
          title: `Reputasi IP Buruk di VirusTotal (${vtFeed.stats.malicious} vendor)`,
          detail: vtFeed.verdictSummary,
        });
      } else if (vtFeed.stats.suspicious > 0) {
        riskScore += 35;
        indicators.push({
          id: "vt-ip-suspicious",
          category: "threat_feed",
          severity: "Medium",
          title: `IP Ditandai Mencurigakan (${vtFeed.stats.suspicious} vendor)`,
          detail: vtFeed.verdictSummary,
        });
      } else {
        indicators.push({
          id: "vt-ip-clean",
          category: "threat_feed",
          severity: "Info",
          title: "Tidak Ada Laporan Berbahaya pada IP Publik",
          detail: vtFeed.verdictSummary,
        });
      }
    } else {
      indicators.push({
        id: "ip-public-verified",
        category: "heuristics",
        severity: "Info",
        title: "Alamat IP Publik Lolos Pemeriksaan SSRF",
        detail: `IP ${cleanIp} bukan alamat lokal/privat. Aktifkan VIRUSTOTAL_API_KEY untuk skor reputasi vendor global.`,
      });
    }

    const clampedScore = Math.min(100, Math.max(0, Math.round(riskScore)));
    const demoFallbackActive = vtFeed.mode === "demo_local_heuristic";

    return {
      indicator: input.indicator,
      normalizedTarget: cleanIp,
      indicatorKind: "ip",
      reputationStatus: scoreToReputationStatus(clampedScore),
      riskScore: clampedScore,
      demoFallbackActive,
      demoFallbackNotice: demoFallbackActive
        ? "Mode Demo / Heuristik Lokal aktif karena VIRUSTOTAL_API_KEY belum diisi di .env.local."
        : null,
      indicators,
      redirectTrace: null,
      dns: { a: net.isIPv4(cleanIp) ? [cleanIp] : [], aaaa: net.isIPv6(cleanIp) ? [cleanIp] : [], mx: [], txt: [] },
      whoisRdap: null,
      threatFeeds: [vtFeed],
      scannedAt: new Date().toISOString(),
    };
  }

  // --- Branch 3: URL or Domain ---
  // Preserve explicit non-HTTP URI schemes (e.g. file:, ftp://, javascript:) so they are rejected cleanly.
  const normalizedUrlString = String(normalizeWebTargetUrl(input.indicator));

  let parsedStart: URL;
  try {
    parsedStart = new URL(normalizedUrlString);
  } catch {
    throw new Error("Format URL atau domain tidak valid.");
  }

  if (parsedStart.protocol !== "http:" && parsedStart.protocol !== "https:") {
    throw new Error("SSRF Guard: hanya protokol http:// atau https:// yang diizinkan.");
  }

  // Mandatory SSRF port & host check on starting host before any outbound network activity.
  assertSafePublicPort(parsedStart.port);
  await assertSafePublicHost(parsedStart.hostname, dnsLookupImpl);

  // Strip embedded user:pass@ credentials before outbound fetch so Basic Auth is never sent.
  const hasEmbeddedCredentials = Boolean(parsedStart.username || parsedStart.password);
  const safeTraceStartUrl = new URL(parsedStart.toString());
  safeTraceStartUrl.username = "";
  safeTraceStartUrl.password = "";

  // 1. Trace redirect chain safely from server side.
  const redirectTrace = await traceRedirectChain(safeTraceStartUrl.toString(), {
    fetchImpl,
    dnsLookupImpl,
    timeoutMs: Math.min(timeoutMs, 5_500),
  });

  if (redirectTrace.blockedBySsrf) {
    riskScore += 45;
    indicators.push({
      id: "redirect-ssrf-blocked",
      category: "redirect",
      severity: "High",
      title: "Redirect Menuju Alamat Privat / Metadata Diblokir",
      detail: redirectTrace.blockReason ?? "Tautan mencoba mengalihkan koneksi ke jaringan internal.",
    });
  }
  if (redirectTrace.hasProtocolDowngrade) {
    riskScore += 20;
    indicators.push({
      id: "redirect-protocol-downgrade",
      category: "redirect",
      severity: "High",
      title: "Penurunan Protokol HTTPS ke HTTP Saat Redirect",
      detail: "Tautan awal menggunakan HTTPS namun dialihkan ke tujuan HTTP tanpa enkripsi.",
    });
  }
  if (redirectTrace.usesUrlShortener) {
    riskScore += 10;
    indicators.push({
      id: "redirect-shortener",
      category: "redirect",
      severity: "Low",
      title: "Menggunakan Layanan Pemendek Tautan (URL Shortener)",
      detail: "Pemendek tautan sering dimanfaatkan untuk menyembunyikan domain asli tujuan.",
    });
  }
  if (redirectTrace.hasCrossDomainJump) {
    let finalHost = redirectTrace.finalUrl;
    try {
      finalHost = new URL(redirectTrace.finalUrl).hostname;
    } catch {
      // Keep raw string if finalUrl cannot be parsed as URL.
    }
    riskScore += 12;
    indicators.push({
      id: "redirect-cross-domain",
      category: "redirect",
      severity: "Medium",
      title: "Pengalihan Lintas Domain Terdeteksi",
      detail: `Tautan dialihkan dari ${parsedStart.hostname} menuju ${finalHost}.`,
    });
  }
  if (redirectTrace.totalHops >= 4) {
    riskScore += 10;
    indicators.push({
      id: "redirect-excessive-hops",
      category: "redirect",
      severity: "Medium",
      title: `Rantai Pengalihan Terlalu Panjang (${redirectTrace.totalHops} hop)`,
      detail: "Redirect berantai panjang sering dipakai untuk menghindari filter keamanan email.",
    });
  }

  // Analyze final URL if safe, otherwise fall back to initial URL.
  const effectiveUrlStr = redirectTrace.blockedBySsrf
    ? parsedStart.toString()
    : redirectTrace.finalUrl;
  const effectiveUrl = new URL(effectiveUrlStr);
  const intel = extractDomainIntelligence(effectiveUrlStr);
  const brands =
    input.protectedBrands && input.protectedBrands.length > 0
      ? input.protectedBrands
      : DEFAULT_PROTECTED_BRANDS;

  // 2. Domain & Phishing Heuristics
  if (effectiveUrl.protocol === "http:") {
    riskScore += 15;
    indicators.push({
      id: "heuristic-insecure-http",
      category: "heuristics",
      severity: "Medium",
      title: "Protokol Tidak Aman (HTTP Tanpa Enkripsi)",
      detail: "Situs tujuan tidak menggunakan HTTPS sehingga data mudah disadap atau dimanipulasi.",
    });
  }

  if (net.isIP(stripHostBrackets(effectiveUrl.hostname)) !== 0) {
    riskScore += 25;
    indicators.push({
      id: "heuristic-raw-ip-url",
      category: "heuristics",
      severity: "High",
      title: "Tautan Menggunakan Alamat IP Langsung Tanpa Nama Domain",
      detail: "Situs resmi umumnya menggunakan nama domain terverifikasi, bukan alamat IP mentah.",
    });
  }

  if (hasEmbeddedCredentials || input.indicator.includes("@")) {
    riskScore += 25;
    indicators.push({
      id: "heuristic-at-symbol",
      category: "heuristics",
      severity: "High",
      title: "Karakter '@' atau Kredensial Tertanam Mencurigakan pada URL",
      detail: "Simbol '@' pada URL dapat menipu pengguna mengenai domain asli yang dituju browser (kredensial otomatis dihapus sebelum pelacakan).",
    });
  }

  if (effectiveUrl.hostname.includes("xn--")) {
    riskScore += 20;
    indicators.push({
      id: "heuristic-punycode",
      category: "heuristics",
      severity: "Medium",
      title: "Domain Punycode / IDN Homograph Terdeteksi",
      detail: `Hostname '${effectiveUrl.hostname}' memakai encoding punycode yang berpotensi meniru karakter mirip domain resmi.`,
    });
  }

  const subdomainLevels = intel.subdomain
    ? intel.subdomain.split(".").filter(Boolean).length
    : 0;
  if (subdomainLevels >= 3) {
    riskScore += 18;
    indicators.push({
      id: "heuristic-deep-subdomains",
      category: "heuristics",
      severity: "Medium",
      title: `Penggunaan Subdomain Berlebihan (${subdomainLevels} tingkat)`,
      detail: `Subdomain '${intel.subdomain}' memiliki banyak lapisan yang sering dipakai situs phishing untuk meniru struktur URL resmi.`,
    });
  }

  const hyphenCount = (effectiveUrl.hostname.match(/-/g) ?? []).length;
  if (hyphenCount >= 3) {
    riskScore += 10;
    indicators.push({
      id: "heuristic-excessive-hyphens",
      category: "heuristics",
      severity: "Low",
      title: "Banyak Tanda Hubung (-) pada Nama Domain",
      detail: `Domain '${effectiveUrl.hostname}' mengandung ${hyphenCount} tanda hubung.`,
    });
  }

  const tld = intel.etldPlusOne?.split(".").pop() ?? "";
  if (tld && HIGH_ABUSE_TLDS.has(tld)) {
    riskScore += 16;
    indicators.push({
      id: "heuristic-high-abuse-tld",
      category: "heuristics",
      severity: "Medium",
      title: `Ekstensi Domain Berisiko Tinggi (.${tld})`,
      detail: `TLD .${tld} memiliki tingkat penyalahgunaan phishing dan spam yang lebih tinggi dibanding domain institusi standar.`,
    });
  }

  const lowerFullUrl = effectiveUrlStr.toLowerCase();
  const matchedKeywords = PHISHING_KEYWORDS.filter((kw) => lowerFullUrl.includes(kw));
  if (matchedKeywords.length >= 2) {
    riskScore += 20;
    indicators.push({
      id: "heuristic-phishing-keywords",
      category: "heuristics",
      severity: "High",
      title: "Pola Kata Kunci Phishing Terdeteksi pada URL",
      detail: `Ditemukan beberapa kata pemicu kredensial/penipuan: ${matchedKeywords.slice(0, 5).join(", ")}.`,
    });
  } else if (matchedKeywords.length === 1 && (subdomainLevels >= 2 || HIGH_ABUSE_TLDS.has(tld))) {
    riskScore += 10;
    indicators.push({
      id: "heuristic-phishing-keyword-single",
      category: "heuristics",
      severity: "Low",
      title: `Kata Kunci Sensitif '${matchedKeywords[0]}' pada Domain Tidak Umum`,
      detail: "Pastikan halaman login atau verifikasi memang berada di domain resmi penyedia layanan.",
    });
  }

  if (intel.etldPlusOne) {
    const typo = detectTyposquatting(intel.etldPlusOne, brands);
    if (typo.isSuspected) {
      riskScore += 40;
      indicators.push({
        id: "heuristic-typosquatting",
        category: "heuristics",
        severity: "Critical",
        title: `Indikasi Typosquatting Meniru ${typo.matchedBrand}`,
        detail: `Domain '${intel.etldPlusOne}' sangat mirip dengan merek/instansi resmi '${typo.matchedBrand}' (${typo.signals.join(", ")}).`,
      });
    }
  }

  // 3. Basic DNS & WHOIS/RDAP in parallel with Live Threat Feeds
  const dnsHostname = intel.hostname ?? effectiveUrl.hostname;
  const dnsPromise =
    dnsHostname && net.isIP(stripHostBrackets(dnsHostname)) === 0
      ? Promise.all([
          safeResolve(() => dnsResolver.resolveA(dnsHostname), []),
          safeResolve(() => dnsResolver.resolveAAAA(dnsHostname), []),
          safeResolve(() => dnsResolver.resolveMx(dnsHostname), []),
          safeResolve(() => dnsResolver.resolveTxt(dnsHostname), []),
        ]).then(([a, aaaa, mx, txt]) => ({
          a,
          aaaa,
          mx: mx.map((item) => item.exchange),
          txt: txt.map((chunks) => chunks.join("")),
        }))
      : Promise.resolve(null);

  const rdapPromise =
    intel.etldPlusOne
      ? queryRdapSummary(intel.etldPlusOne, fetchImpl, timeoutMs)
      : Promise.resolve(null);

  const vtPromise = queryVirusTotalFeed({
    indicatorKind: indicatorKind === "domain" ? "domain" : "url",
    target: indicatorKind === "domain" ? (intel.etldPlusOne ?? dnsHostname) : effectiveUrlStr,
    apiKey: vtKey,
    fetchImpl,
    timeoutMs,
    localRiskHint: riskScore,
  });

  const gsbPromise = queryGoogleSafeBrowsingFeed({
    urlToCheck: effectiveUrlStr,
    apiKey: gsbKey,
    fetchImpl,
    timeoutMs,
    localRiskHint: riskScore,
  });

  const [dnsSummary, whoisRdap, vtFeed, gsbFeed] = await Promise.all([
    dnsPromise,
    rdapPromise,
    vtPromise,
    gsbPromise,
  ]);

  if (whoisRdap?.domainAgeDays !== null && whoisRdap?.domainAgeDays !== undefined) {
    if (whoisRdap.domainAgeDays <= 30) {
      riskScore += 20;
      indicators.push({
        id: "whois-young-domain",
        category: "dns_whois",
        severity: "High",
        title: `Domain Baru Didaftarkan (${whoisRdap.domainAgeDays} hari)`,
        detail: "Domain yang berumur kurang dari 30 hari sering dimanfaatkan untuk kampanye phishing singkat.",
      });
    }
  }

  if (vtFeed.mode === "live_api" && vtFeed.stats) {
    if (vtFeed.stats.malicious > 0) {
      riskScore += Math.min(75, 45 + vtFeed.stats.malicious * 4);
      indicators.push({
        id: "vt-url-malicious",
        category: "threat_feed",
        severity: "Critical",
        title: `VirusTotal Menandai Berbahaya (${vtFeed.stats.malicious} vendor)`,
        detail: vtFeed.verdictSummary,
      });
    } else if (vtFeed.stats.suspicious > 0) {
      riskScore += 25;
      indicators.push({
        id: "vt-url-suspicious",
        category: "threat_feed",
        severity: "Medium",
        title: `VirusTotal Menandai Mencurigakan (${vtFeed.stats.suspicious} vendor)`,
        detail: vtFeed.verdictSummary,
      });
    }
  }

  if (gsbFeed.mode === "live_api" && gsbFeed.flagged) {
    riskScore += 70;
    indicators.push({
      id: "gsb-flagged",
      category: "threat_feed",
      severity: "Critical",
      title: "Google Safe Browsing Mendeteksi Ancaman Aktif",
      detail: gsbFeed.verdictSummary,
    });
  }

  if (indicators.length === 0) {
    indicators.push({
      id: "threat-clean-baseline",
      category: "heuristics",
      severity: "Info",
      title: "Tidak Ditemukan Indikator Phishing atau Redirect Berbahaya",
      detail: "Struktur URL, jalur pengalihan, dan sinyal reputasi dasar tampak normal.",
    });
  }

  const threatFeeds = [vtFeed, gsbFeed];
  const demoFallbackActive = threatFeeds.some((f) => f.mode === "demo_local_heuristic");
  const clampedScore = Math.min(100, Math.max(0, Math.round(riskScore)));

  return {
    indicator: input.indicator,
    normalizedTarget: effectiveUrlStr,
    indicatorKind,
    reputationStatus: scoreToReputationStatus(clampedScore),
    riskScore: clampedScore,
    demoFallbackActive,
    demoFallbackNotice: demoFallbackActive
      ? `Mode Demo / Heuristik Lokal untuk: ${threatFeeds
          .filter((f) => f.mode === "demo_local_heuristic")
          .map((f) => f.provider)
          .join(", ")} (API key belum diisi di .env.local). Redirect, DNS/WHOIS, dan sumber lain tetap diperiksa secara live.`
      : null,
    indicators,
    redirectTrace,
    dns: dnsSummary,
    whoisRdap,
    threatFeeds,
    scannedAt: new Date().toISOString(),
  };
}

export const BulkThreatCheckInputSchema = z.object({
  indicators: z
    .array(
      z
        .string()
        .transform((v) => sanitizeControlChars(v, 2048))
        .refine((v) => v.length >= 3, "Setiap indikator minimal 3 karakter."),
    )
    .min(1, "Masukkan minimal 1 indikator.")
    .max(5, "Maksimal 5 indikator per pemeriksaan massal."),
});

export type BulkThreatCheckInput = z.input<typeof BulkThreatCheckInputSchema>;

export { defangIndicator } from "@/features/web-security/formatters";

export async function runBulkThreatIntelligenceCheck(
  rawInput: BulkThreatCheckInput,
  deps: ThreatIntelDependencies = {},
): Promise<BulkThreatBatchReport> {
  const parsed = BulkThreatCheckInputSchema.parse(rawInput);
  const uniqueIndicators = Array.from(new Set(parsed.indicators)).slice(0, 5);

  const items: BulkThreatCheckItem[] = await Promise.all(
    uniqueIndicators.map(async (indicator): Promise<BulkThreatCheckItem> => {
      try {
        const report = await runThreatIntelligenceCheck({ indicator }, deps);
        return { indicator, status: "ok", report };
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Gagal memeriksa indikator.";
        return {
          indicator,
          status: msg.startsWith("SSRF Guard:") ? "blocked" : "error",
          errorMessage: msg,
        };
      }
    }),
  );

  const summary = {
    total: items.length,
    aman: 0,
    mencurigakan: 0,
    berbahaya: 0,
    blockedOrError: 0,
  };

  for (const item of items) {
    if (item.status !== "ok" || !item.report) {
      summary.blockedOrError += 1;
    } else if (item.report.reputationStatus === "Aman") {
      summary.aman += 1;
    } else if (item.report.reputationStatus === "Mencurigakan") {
      summary.mencurigakan += 1;
    } else {
      summary.berbahaya += 1;
    }
  }

  return {
    items,
    summary,
    scannedAt: new Date().toISOString(),
  };
}
