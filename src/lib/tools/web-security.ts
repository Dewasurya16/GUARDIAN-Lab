import dns from "node:dns/promises";
import net from "node:net";
import tls from "node:tls";
import { z } from "zod";
import type {
  BrowserIsolationAndCacheAudit,
  CategoryScoreItem,
  CookieSecurityCheck,
  CorsConfigurationAudit,
  CspDirectiveAudit,
  DeprecatedHeaderFinding,
  DetectedTechnology,
  DetailedWebFinding,
  DnsCaaAudit,
  EmailAuthPosture,
  FindingRiskLevel,
  HtmlSecurityAudit,
  HttpToHttpsRedirectCheck,
  OwaspComplianceSummary,
  PublicFileExposureCheck,
  TlsCipherAudit,
  WebRemediationSnippets,
} from "@/features/web-security/types";
import { extractDomainIntelligence } from "@/lib/tools/osint-phishing";
import {
  assertSafePublicHost,
  assertSafePublicPort,
  clampScanTimeoutMs,
  isBlockedIpAddress,
  isReservedHostname,
  normalizeWebTargetUrl,
  stripHostBrackets,
  type DnsLookupFn,
} from "@/lib/tools/ssrf-guard";
import { generateWebRemediationSnippets } from "@/lib/tools/web-remediation-snippets";
import {
  buildOwaspComplianceSummary,
  enrichFindingWithStandards,
  evaluateCookiePrefixScope,
  evaluateCspDirectives,
  evaluateDeprecatedHeaders,
  evaluateTlsCipherStrength,
  isCspFrameAncestorsStrict,
  isExpectedClientReadableCookie,
  isLikelySessionCookieName,
  parseCspDirectives,
  type CookiePrefixScopeFinding,
} from "@/lib/tools/web-security-standards";

const MAX_HTML_INSPECT_BYTES = 131_072; // 128 KB streaming cap to prevent OOM

export const WebSecurityScanInputSchema = z.object({
  targetUrl: z.preprocess(
    normalizeWebTargetUrl,
    z
      .string()
      .trim()
      .url("URL target harus valid (http:// atau https://).")
      .refine(
        (url) => url.startsWith("http://") || url.startsWith("https://"),
        "Hanya protokol http:// atau https:// yang diizinkan.",
      ),
  ),
  mode: z
    .enum(["passive_headers_tls", "authorized_active_scan"])
    .default("passive_headers_tls"),
});

export type WebSecurityScanInput = z.input<typeof WebSecurityScanInputSchema>;

export interface SecurityHeaderCheck {
  header: string;
  present: boolean;
  value: string | null;
  status: "pass" | "warn" | "fail";
  recommendation: string;
  qualityNote?: string;
  riskLevel?: FindingRiskLevel;
}

export interface TlsInspectionResult {
  inspected: boolean;
  protocol: string | null;
  cipherName?: string | null;
  subjectCn: string | null;
  subjectAltNames?: string[];
  issuer: string | null;
  validFrom?: string | null;
  validTo: string | null;
  daysRemaining: number | null;
  isExpired: boolean;
  authorized?: boolean;
  authorizationError?: string | null;
  isSelfSigned?: boolean;
  validStatus?:
    | "valid"
    | "expiring_soon"
    | "expired"
    | "untrusted"
    | "no_https"
    | "error";
  error?: string;
}

export interface UrlscanIntel {
  queried: boolean;
  recentScansCount: number;
  latestVerdictScore: number | null;
  error?: string;
}

export interface WebSecurityScanReport {
  targetUrl: string;
  finalUrl: string;
  isHttps: boolean;
  httpStatus: number | null;
  securityScore: number;
  grade: "A" | "B" | "C" | "D" | "F";
  categoryScores: CategoryScoreItem[];
  headers: SecurityHeaderCheck[];
  informationLeakHeaders: string[];
  detectedTechnologies: DetectedTechnology[];
  cookieAudit: CookieSecurityCheck[];
  cookiePrefixFindings?: CookiePrefixScopeFinding[];
  corsAudit: CorsConfigurationAudit;
  browserIsolation: BrowserIsolationAndCacheAudit;
  htmlAudit: HtmlSecurityAudit;
  httpToHttpsCheck: HttpToHttpsRedirectCheck;
  emailAuthPosture: EmailAuthPosture;
  caaAudit: DnsCaaAudit;
  publicFiles: {
    robotsTxt: PublicFileExposureCheck;
    securityTxt: PublicFileExposureCheck;
  };
  findings: DetailedWebFinding[];
  findingCounts: Record<FindingRiskLevel, number>;
  fixSnippets: WebRemediationSnippets;
  tls: TlsInspectionResult;
  tlsCipherAudit?: TlsCipherAudit;
  cspDirectiveAudit?: CspDirectiveAudit;
  deprecatedHeaders?: DeprecatedHeaderFinding[];
  owaspCompliance?: OwaspComplianceSummary;
  urlscan: UrlscanIntel;
  sourcesUsed: string[];
  sourcesSkipped: string[];
  scannedAt: string;
}

export interface WebSecurityDependencies {
  fetchImpl?: typeof fetch;
  dnsLookupImpl?: DnsLookupFn;
  dnsTxtLookupImpl?: (hostname: string) => Promise<string[][]>;
  dnsCaaLookupImpl?: (
    hostname: string,
  ) => Promise<Array<{ critical?: number; issue?: string; issuewild?: string }>>;
  tlsInspectImpl?: (host: string, port: number) => Promise<TlsInspectionResult>;
  urlscanApiKey?: string;
  timeoutMs?: number;
}

const SEVERITY_RANK: Record<FindingRiskLevel, number> = {
  Critical: 0,
  High: 1,
  Medium: 2,
  Low: 3,
  Info: 4,
};

const TECHNOLOGY_HEADERS: Array<{
  header: string;
  label: string;
  exposureRisk: "Low" | "Info";
}> = [
  { header: "server", label: "Web Server", exposureRisk: "Low" },
  { header: "x-powered-by", label: "Backend / Framework", exposureRisk: "Low" },
  { header: "x-aspnet-version", label: "ASP.NET Runtime", exposureRisk: "Low" },
  { header: "x-aspnetmvc-version", label: "ASP.NET MVC", exposureRisk: "Low" },
  { header: "x-generator", label: "CMS / Generator", exposureRisk: "Info" },
  { header: "via", label: "Proxy / CDN", exposureRisk: "Info" },
  { header: "cf-ray", label: "Cloudflare Edge", exposureRisk: "Info" },
  { header: "x-vercel-id", label: "Vercel Edge", exposureRisk: "Info" },
  { header: "x-nextjs-cache", label: "Next.js Runtime", exposureRisk: "Info" },
];

function evaluateHeaderQuality(
  headerName: string,
  value: string | null,
  cspValue: string | null,
): SecurityHeaderCheck {
  switch (headerName) {
    case "strict-transport-security": {
      const recommendation =
        "Aktifkan HSTS (Strict-Transport-Security: max-age=31536000; includeSubDomains).";
      if (!value) {
        return {
          header: headerName,
          present: false,
          value: null,
          status: "fail",
          riskLevel: "High",
          qualityNote: "Header HSTS belum terpasang sehingga browser belum dipaksa memakai HTTPS.",
          recommendation,
        };
      }
      const maxAgeMatch = value.match(/max-age\s*=\s*(\d+)/i);
      const maxAge = maxAgeMatch ? Number(maxAgeMatch[1]) : 0;
      if (!maxAgeMatch || maxAge < 15_552_000) {
        return {
          header: headerName,
          present: true,
          value,
          status: "warn",
          riskLevel: "Medium",
          qualityNote: `Durasi max-age terlalu singkat (${maxAge} detik). Disarankan minimal 15552000 detik (6 bulan) atau 31536000 detik (1 tahun).`,
          recommendation,
        };
      }
      return {
        header: headerName,
        present: true,
        value,
        status: "pass",
        riskLevel: "Info",
        qualityNote: "Konfigurasi HSTS sudah kuat.",
        recommendation,
      };
    }

    case "content-security-policy": {
      const recommendation =
        "Terapkan Content-Security-Policy (CSP) ketat untuk memitigasi XSS dan script injection.";
      if (!value) {
        return {
          header: headerName,
          present: false,
          value: null,
          status: "fail",
          riskLevel: "High",
          qualityNote: "CSP belum ditemukan; situs lebih rentan terhadap serangan Cross-Site Scripting (XSS).",
          recommendation,
        };
      }
      const directives = parseCspDirectives(value);
      const scriptSrcElem = directives.get("script-src-elem");
      const scriptSrc = directives.get("script-src");
      const defaultSrc = directives.get("default-src");
      const effectiveScriptDirectives: Array<{ name: string; tokens: string[] }> = [];
      if (scriptSrcElem) {
        effectiveScriptDirectives.push({ name: "script-src-elem", tokens: scriptSrcElem });
      }
      if (scriptSrc) {
        effectiveScriptDirectives.push({ name: "script-src", tokens: scriptSrc });
      }
      if (effectiveScriptDirectives.length === 0 && defaultSrc) {
        effectiveScriptDirectives.push({ name: "default-src", tokens: defaultSrc });
      }

      const evalTokens = scriptSrc ?? defaultSrc ?? [];
      const weakSignals: string[] = [];
      if (
        evalTokens.includes("'unsafe-eval'") ||
        Boolean(scriptSrcElem?.includes("'unsafe-eval'"))
      ) {
        weakSignals.push("mengizinkan 'unsafe-eval'");
      }
      if (effectiveScriptDirectives.some((dir) => dir.tokens.includes("*"))) {
        weakSignals.push("memakai wildcard '*' pada sumber skrip");
      }
      const unsafeInlineDir = effectiveScriptDirectives.find((dir) => {
        if (!dir.tokens.includes("'unsafe-inline'")) return false;
        const hasNonceOrHash = dir.tokens.some((token) =>
          /^'(?:nonce-|sha(?:256|384|512)-)/.test(token),
        );
        return !hasNonceOrHash;
      });
      if (unsafeInlineDir) {
        weakSignals.push(`mengizinkan 'unsafe-inline' pada ${unsafeInlineDir.name}`);
      }
      if (effectiveScriptDirectives.some((dir) => dir.tokens.includes("data:"))) {
        weakSignals.push("mengizinkan skema data: pada sumber skrip");
      }
      if (
        effectiveScriptDirectives.some((dir) =>
          dir.tokens.some((token) => token === "http:" || token.startsWith("http://")),
        )
      ) {
        weakSignals.push("mengizinkan sumber skrip HTTP tidak terenkripsi");
      }

      if (weakSignals.length > 0) {
        return {
          header: headerName,
          present: true,
          value,
          status: "warn",
          riskLevel: "Medium",
          qualityNote: `CSP terpasang namun konfigurasinya masih longgar (${weakSignals.join(", ")}).`,
          recommendation,
        };
      }
      return {
        header: headerName,
        present: true,
        value,
        status: "pass",
        riskLevel: "Info",
        qualityNote: "CSP aktif tanpa direktif eksekusi skrip berisiko tinggi.",
        recommendation,
      };
    }

    case "x-frame-options": {
      const recommendation =
        "Tambahkan X-Frame-Options: DENY atau frame-ancestors pada CSP untuk mencegah clickjacking.";
      const hasCspFrameAncestors = isCspFrameAncestorsStrict(cspValue);
      if (!value) {
        if (hasCspFrameAncestors) {
          return {
            header: headerName,
            present: false,
            value: null,
            status: "pass",
            riskLevel: "Info",
            qualityNote: "Perlindungan clickjacking sudah ditangani oleh direktif CSP frame-ancestors.",
            recommendation,
          };
        }
        return {
          header: headerName,
          present: false,
          value: null,
          status: "fail",
          riskLevel: "Medium",
          qualityNote: "Header X-Frame-Options tidak ditemukan; halaman berisiko disematkan dalam iframe clickjacking.",
          recommendation,
        };
      }
      const upper = value.trim().toUpperCase();
      if (upper !== "DENY" && upper !== "SAMEORIGIN") {
        return {
          header: headerName,
          present: true,
          value,
          status: "warn",
          riskLevel: "Low",
          qualityNote: `Nilai '${value}' bukan standar modern DENY atau SAMEORIGIN.`,
          recommendation,
        };
      }
      return {
        header: headerName,
        present: true,
        value,
        status: "pass",
        riskLevel: "Info",
        qualityNote: `Proteksi clickjacking aktif (${upper}).`,
        recommendation,
      };
    }

    case "x-content-type-options": {
      const recommendation = "Tambahkan X-Content-Type-Options: nosniff.";
      if (!value || value.trim().toLowerCase() !== "nosniff") {
        return {
          header: headerName,
          present: Boolean(value),
          value,
          status: "fail",
          riskLevel: "Medium",
          qualityNote: "Browser dapat melakukan MIME-type sniffing yang membuka celah eksekusi konten berbahaya.",
          recommendation,
        };
      }
      return {
        header: headerName,
        present: true,
        value,
        status: "pass",
        riskLevel: "Info",
        qualityNote: "MIME sniffing dinonaktifkan dengan nosniff.",
        recommendation,
      };
    }

    case "referrer-policy": {
      const recommendation =
        "Atur Referrer-Policy: strict-origin-when-cross-origin untuk mencegah kebocoran URL sensitif.";
      if (!value) {
        return {
          header: headerName,
          present: false,
          value: null,
          status: "warn",
          riskLevel: "Low",
          qualityNote: "Referrer-Policy belum diatur secara eksplisit.",
          recommendation,
        };
      }
      if (value.toLowerCase().includes("unsafe-url")) {
        return {
          header: headerName,
          present: true,
          value,
          status: "warn",
          riskLevel: "Medium",
          qualityNote: "Nilai 'unsafe-url' membocorkan path dan query string penuh ke situs pihak ketiga.",
          recommendation,
        };
      }
      return {
        header: headerName,
        present: true,
        value,
        status: "pass",
        riskLevel: "Info",
        qualityNote: "Kebijakan pengiriman Referer sudah aman.",
        recommendation,
      };
    }

    default: {
      const recommendation =
        "Batasi API browser (camera, microphone, geolocation) menggunakan Permissions-Policy.";
      if (!value) {
        return {
          header: headerName,
          present: false,
          value: null,
          status: "warn",
          riskLevel: "Low",
          qualityNote: "Permissions-Policy belum dikonfigurasi untuk membatasi fitur perangkat browser.",
          recommendation,
        };
      }
      return {
        header: headerName,
        present: true,
        value,
        status: "pass",
        riskLevel: "Info",
        qualityNote: "Pembatasan izin API browser aktif.",
        recommendation,
      };
    }
  }
}

export function splitCombinedSetCookieHeader(combined: string): string[] {
  const result: string[] = [];
  let start = 0;
  let inExpiresDate = false;

  for (let i = 0; i < combined.length; i += 1) {
    if (combined.slice(i, i + 8).toLowerCase() === "expires=") {
      inExpiresDate = true;
    } else if (inExpiresDate && combined[i] === ";") {
      inExpiresDate = false;
    } else if (combined[i] === ",") {
      if (inExpiresDate) {
        // IMF-fixdate contains a single comma right after the weekday (e.g. "Thu, 01 Jan 1970").
        inExpiresDate = false;
        continue;
      }
      const candidate = combined.slice(start, i).trim();
      if (candidate) result.push(candidate);
      start = i + 1;
    }
  }

  const tail = combined.slice(start).trim();
  if (tail) result.push(tail);
  return result;
}

function extractSetCookieHeaders(headers: Headers): string[] {
  const withGetSetCookie = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof withGetSetCookie.getSetCookie === "function") {
    const list = withGetSetCookie.getSetCookie();
    if (list.length > 0) return list;
  }
  const single = headers.get("set-cookie");
  return single ? splitCombinedSetCookieHeader(single) : [];
}

function auditCookies(rawSetCookies: string[]): CookieSecurityCheck[] {
  return rawSetCookies.slice(0, 12).map((raw) => {
    const segments = raw
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean);
    const namePart = segments[0]?.split("=")[0]?.trim() || "cookie";
    const attrs = segments.slice(1);
    const lowerAttrs = attrs.map((a) => a.toLowerCase());

    const secure = lowerAttrs.includes("secure");
    const httpOnly = lowerAttrs.includes("httponly");
    const sameSiteAttr = attrs.find((a) => /^samesite\s*=/i.test(a));
    const sameSite = sameSiteAttr ? sameSiteAttr.split("=")[1]?.trim() ?? null : null;

    const isClientReadable = isExpectedClientReadableCookie(namePart);
    const isSessionCookie = isLikelySessionCookieName(namePart) && !isClientReadable;

    const issues: string[] = [];
    if (!secure) issues.push("Atribut Secure belum aktif (cookie berisiko terkirim lewat HTTP).");
    if (!httpOnly && !isClientReadable) {
      issues.push("Atribut HttpOnly belum aktif (cookie dapat dibaca skrip XSS).");
    }
    if (!sameSite) {
      issues.push("Atribut SameSite belum diatur (disarankan Lax atau Strict untuk mitigasi CSRF).");
    } else if (sameSite.toLowerCase() === "none" && !secure) {
      issues.push("SameSite=None mewajibkan atribut Secure.");
    }

    const status: CookieSecurityCheck["status"] =
      !secure && !httpOnly && !isClientReadable
        ? "fail"
        : issues.length > 0
          ? "warn"
          : "pass";

    return {
      name: namePart,
      secure,
      httpOnly,
      sameSite,
      isSessionCookie,
      issues,
      status,
    };
  });
}

const SYNTHETIC_CORS_PROBE_ORIGIN = "https://cors-probe.guardians.invalid";

function hasVaryOrigin(varyHeader: string | null | undefined): boolean {
  if (!varyHeader) return false;
  return varyHeader.split(",").some((token) => {
    const normalized = token.trim().toLowerCase();
    return normalized === "origin" || normalized === "*";
  });
}

async function sendSingleCorsProbe(
  finalUrl: string,
  fetchImpl: typeof fetch,
  originHeader: string,
  timeoutMs: number,
): Promise<{ allowOrigin: string | null; allowCredentials: boolean; varyOrigin: boolean } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, 2_500));
  try {
    const res = await fetchImpl(finalUrl, {
      method: "GET",
      redirect: "manual",
      signal: controller.signal,
      headers: {
        origin: originHeader,
        "user-agent": "GUARDIANS-WebSecurity-PassiveAudit/1.0",
      },
    });
    void res.body?.cancel?.();

    const allowOrigin = res.headers.get("access-control-allow-origin")?.trim() ?? null;
    const allowCredentials =
      (res.headers.get("access-control-allow-credentials") ?? "")
        .trim()
        .toLowerCase() === "true";
    const varyOrigin = hasVaryOrigin(res.headers.get("vary"));
    return { allowOrigin, allowCredentials, varyOrigin };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function probePassiveReflectedCors(
  finalUrl: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
  baseCors: CorsConfigurationAudit,
): Promise<CorsConfigurationAudit> {
  if (baseCors.status === "fail") {
    return {
      ...baseCors,
      reflectedOriginTested: false,
      reflectedArbitraryOrigin: false,
      allowsNullOrigin: baseCors.allowOrigin?.trim().toLowerCase() === "null",
    };
  }

  const arbitraryProbe = await sendSingleCorsProbe(
    finalUrl,
    fetchImpl,
    SYNTHETIC_CORS_PROBE_ORIGIN,
    timeoutMs,
  );
  if (!arbitraryProbe) {
    return {
      ...baseCors,
      reflectedOriginTested: false,
      reflectedArbitraryOrigin: false,
      allowsNullOrigin: baseCors.allowOrigin?.trim().toLowerCase() === "null",
    };
  }

  const reflectedArbitraryOrigin =
    arbitraryProbe.allowOrigin?.toLowerCase() === SYNTHETIC_CORS_PROBE_ORIGIN;

  if (reflectedArbitraryOrigin && arbitraryProbe.allowCredentials) {
    return {
      allowOrigin: arbitraryProbe.allowOrigin,
      allowCredentials: true,
      reflectedOriginTested: true,
      reflectedArbitraryOrigin: true,
      allowsNullOrigin: false,
      varyOrigin: arbitraryProbe.varyOrigin,
      missingVaryOrigin: !arbitraryProbe.varyOrigin,
      status: "fail",
      note: "CORS memantulkan sembarang Origin eksternal disertai Access-Control-Allow-Credentials: true (celah kritis OWASP WSTG-CLNT-07).",
    };
  }

  if (reflectedArbitraryOrigin) {
    return {
      allowOrigin: arbitraryProbe.allowOrigin,
      allowCredentials: false,
      reflectedOriginTested: true,
      reflectedArbitraryOrigin: true,
      allowsNullOrigin: false,
      varyOrigin: arbitraryProbe.varyOrigin,
      missingVaryOrigin: !arbitraryProbe.varyOrigin,
      status: "warn",
      note: "Server memantulkan sembarang header Origin secara dinamis. Pastikan whitelist origin divalidasi ketat di server.",
    };
  }

  // Probe 2: OWASP WSTG-CLNT-07 Origin: null reflection test (sandboxed iframe bypass).
  let allowsNullOrigin =
    arbitraryProbe.allowOrigin?.toLowerCase() === "null" ||
    baseCors.allowOrigin?.trim().toLowerCase() === "null";
  let nullProbeCreds = arbitraryProbe.allowCredentials || baseCors.allowCredentials;
  let nullProbeVaryOrigin =
    arbitraryProbe.allowOrigin?.toLowerCase() === "null"
      ? arbitraryProbe.varyOrigin
      : Boolean(baseCors.varyOrigin);

  if (!allowsNullOrigin) {
    const nullProbe = await sendSingleCorsProbe(finalUrl, fetchImpl, "null", timeoutMs);
    if (nullProbe?.allowOrigin?.toLowerCase() === "null") {
      allowsNullOrigin = true;
      nullProbeCreds = nullProbe.allowCredentials;
      nullProbeVaryOrigin = nullProbe.varyOrigin;
    }
  }

  if (allowsNullOrigin) {
    return {
      allowOrigin: "null",
      allowCredentials: nullProbeCreds,
      reflectedOriginTested: true,
      reflectedArbitraryOrigin: false,
      allowsNullOrigin: true,
      varyOrigin: nullProbeVaryOrigin,
      missingVaryOrigin: !nullProbeVaryOrigin,
      status: nullProbeCreds ? "fail" : "warn",
      note: nullProbeCreds
        ? "Server menerima Origin: null bersama Access-Control-Allow-Credentials: true (celah kritis bypass sandboxed iframe OWASP WSTG-CLNT-07)."
        : "Header Access-Control-Allow-Origin: null dapat dimanfaatkan melalui sandboxed iframe lintas origin.",
    };
  }

  return {
    ...baseCors,
    reflectedOriginTested: true,
    reflectedArbitraryOrigin: false,
    allowsNullOrigin: false,
  };
}

function auditCorsHeaders(responseHeaders: Map<string, string>): CorsConfigurationAudit {
  const allowOrigin = responseHeaders.get("access-control-allow-origin") ?? null;
  const allowCredentials =
    (responseHeaders.get("access-control-allow-credentials") ?? "").trim().toLowerCase() ===
    "true";
  const varyOrigin = hasVaryOrigin(responseHeaders.get("vary"));
  const missingVaryOrigin = Boolean(allowOrigin && allowOrigin !== "*" && !varyOrigin);

  if (allowOrigin === "*" && allowCredentials) {
    return {
      allowOrigin,
      allowCredentials,
      varyOrigin,
      missingVaryOrigin: false,
      status: "fail",
      note: "Konfigurasi CORS berbahaya: wildcard '*' dikombinasikan dengan Allow-Credentials: true.",
    };
  }
  if (allowOrigin === "*") {
    return {
      allowOrigin,
      allowCredentials,
      varyOrigin,
      missingVaryOrigin: false,
      status: "warn",
      note: "CORS mengizinkan seluruh origin ('*'). Pastikan endpoint ini memang publik dan tidak memuat data sensitif.",
    };
  }
  if (allowOrigin) {
    return {
      allowOrigin,
      allowCredentials,
      varyOrigin,
      missingVaryOrigin,
      status: "pass",
      note: missingVaryOrigin
        ? `CORS dibatasi ke origin spesifik (${allowOrigin}), tetapi header Vary: Origin belum disetel.`
        : `CORS dibatasi ke origin spesifik (${allowOrigin}).`,
    };
  }
  return {
    allowOrigin: null,
    allowCredentials: false,
    varyOrigin,
    missingVaryOrigin: false,
    status: "pass",
    note: "Tidak ada header CORS permisif (mengikuti Same-Origin Policy default browser).",
  };
}

function auditBrowserIsolationAndCache(
  responseHeaders: Map<string, string>,
  hasSetCookies: boolean,
): BrowserIsolationAndCacheAudit {
  const coop = responseHeaders.get("cross-origin-opener-policy") ?? null;
  const corp = responseHeaders.get("cross-origin-resource-policy") ?? null;
  const coep = responseHeaders.get("cross-origin-embedder-policy") ?? null;
  const cacheControl = responseHeaders.get("cache-control") ?? null;

  let isolationScore = 0;
  if (coop && /same-origin/i.test(coop)) isolationScore += 40;
  if (corp && /same-(?:origin|site)/i.test(corp)) isolationScore += 35;
  if (coep && /require-corp|credentialless/i.test(coep)) isolationScore += 25;

  const lowerCache = (cacheControl ?? "").toLowerCase();
  const hasSafePrivateCache =
    lowerCache.includes("no-store") || lowerCache.includes("private");
  const sensitiveCacheWarning = hasSetCookies && !hasSafePrivateCache;

  const activeLabels = [
    coop ? "COOP" : null,
    corp ? "CORP" : null,
    coep ? "COEP" : null,
  ].filter(Boolean);

  const note = sensitiveCacheWarning
    ? "Respons mengirim Set-Cookie tanpa Cache-Control: private atau no-store; berisiko tersimpan di cache proxy bersama."
    : activeLabels.length > 0
      ? `Header isolasi browser modern aktif (${activeLabels.join(", ")}).`
      : "Belum mengaktifkan header isolasi lintas-origin modern (COOP / CORP / COEP).";

  return {
    coop,
    corp,
    coep,
    cacheControl,
    sensitiveCacheWarning,
    isolationScore,
    note,
  };
}

async function readBoundedResponseText(
  res: Response,
  maxBytes = MAX_HTML_INSPECT_BYTES,
): Promise<{ text: string; bytesRead: number }> {
  const reader = res.body?.getReader?.();
  if (!reader) {
    try {
      const full = await res.text();
      const sliced = full.slice(0, maxBytes);
      return { text: sliced, bytesRead: Buffer.byteLength(sliced, "utf8") };
    } catch {
      return { text: "", bytesRead: 0 };
    }
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (totalBytes < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      const remaining = maxBytes - totalBytes;
      if (value.byteLength <= remaining) {
        chunks.push(value);
        totalBytes += value.byteLength;
      } else {
        chunks.push(value.subarray(0, remaining));
        totalBytes += remaining;
        break;
      }
    }
  } catch {
    // Return partial buffer collected so far if stream aborts early.
  } finally {
    void reader.cancel().catch(() => {});
  }

  const combined = Buffer.concat(chunks.map((c) => Buffer.from(c)));
  return { text: combined.toString("utf8"), bytesRead: totalBytes };
}

function auditHtmlSecurity(
  html: string,
  bytesRead: number,
  pageUrl: URL,
): HtmlSecurityAudit {
  const isHtmlDocument = /<html|<head|<body|<script|<form|<meta|<!doctype/i.test(html);
  if (!isHtmlDocument) {
    return {
      inspected: false,
      bytesRead,
      mixedContentUrls: [],
      insecureFormActions: [],
      externalScriptsWithoutSri: [],
      unsafeBlankLinks: [],
      metaGenerator: null,
    };
  }

  const isHttpsPage = pageUrl.protocol === "https:";
  const mixedSet = new Set<string>();
  const insecureFormSet = new Set<string>();
  const missingSriSet = new Set<string>();
  const unsafeBlankSet = new Set<string>();

  // 1. Inspect <script ...> tags for Mixed Content and missing Subresource Integrity (SRI)
  const scriptTagRegex = /<script\b([^>]*)>/gi;
  for (const match of html.matchAll(scriptTagRegex)) {
    const attrs = match[1] ?? "";
    const srcMatch = attrs.match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    const src = (srcMatch?.[1] ?? srcMatch?.[2] ?? srcMatch?.[3] ?? "").trim();
    if (!src) continue;

    if (isHttpsPage && /^http:\/\//i.test(src)) {
      mixedSet.add(src);
    }

    if (/^https?:\/\//i.test(src)) {
      try {
        const scriptUrl = new URL(src);
        const isThirdParty = scriptUrl.hostname.toLowerCase() !== pageUrl.hostname.toLowerCase();
        const hasIntegrity = /\bintegrity\s*=\s*["']?sha(?:256|384|512)-/i.test(attrs);
        if (isThirdParty && !hasIntegrity) {
          missingSriSet.add(src);
        }
      } catch {
        // Ignore malformed src URLs.
      }
    }
  }

  // 2. Inspect <iframe src="http://..."> and <link rel="stylesheet" href="http://..."> for Mixed Content
  if (isHttpsPage) {
    const iframeRegex = /<iframe\b[^>]*\bsrc\s*=\s*(?:"(http:\/\/[^"]+)"|'(http:\/\/[^']+)')/gi;
    for (const match of html.matchAll(iframeRegex)) {
      const url = match[1] ?? match[2];
      if (url) mixedSet.add(url);
    }

    const linkRegex = /<link\b[^>]*\bhref\s*=\s*(?:"(http:\/\/[^"]+)"|'(http:\/\/[^']+)')[^>]*>/gi;
    for (const match of html.matchAll(linkRegex)) {
      const tag = match[0] ?? "";
      const url = match[1] ?? match[2];
      if (url && /stylesheet|preload|modulepreload/i.test(tag)) {
        mixedSet.add(url);
      }
    }
  }

  // 3. Inspect <form action="http://..."> for insecure plaintext submissions
  const formRegex = /<form\b[^>]*\baction\s*=\s*(?:"(http:\/\/[^"]+)"|'(http:\/\/[^']+)')/gi;
  for (const match of html.matchAll(formRegex)) {
    const action = match[1] ?? match[2];
    if (action) insecureFormSet.add(action);
  }

  // 4. Inspect <a target="_blank"> without rel="noopener" or rel="noreferrer" (Reverse Tabnabbing)
  const anchorTagRegex = /<a\b([^>]*)>/gi;
  for (const match of html.matchAll(anchorTagRegex)) {
    const attrs = match[1] ?? "";
    const opensBlank = /\btarget\s*=\s*(?:"_blank"|'_blank'|_blank\b)/i.test(attrs);
    if (!opensBlank) continue;
    const relMatch = attrs.match(/\brel\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    const relValue = (relMatch?.[1] ?? relMatch?.[2] ?? relMatch?.[3] ?? "").toLowerCase();
    const hasSafeRel = /\b(?:noopener|noreferrer)\b/.test(relValue);
    if (!hasSafeRel) {
      const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
      const href = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? "").trim();
      if (href && /^https?:\/\//i.test(href)) {
        unsafeBlankSet.add(href);
      }
    }
  }

  // 5. Inspect <meta name="generator" content="..."> for CMS version disclosure
  let metaGenerator: string | null = null;
  const metaTagRegex = /<meta\b([^>]*)>/gi;
  for (const match of html.matchAll(metaTagRegex)) {
    const attrs = match[1] ?? "";
    if (/\bname\s*=\s*["']?generator["']?/i.test(attrs)) {
      const contentMatch = attrs.match(/\bcontent\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
      const val = (contentMatch?.[1] ?? contentMatch?.[2] ?? "").trim();
      if (val) {
        metaGenerator = val.slice(0, 120);
        break;
      }
    }
  }

  return {
    inspected: true,
    bytesRead,
    mixedContentUrls: Array.from(mixedSet).slice(0, 8),
    insecureFormActions: Array.from(insecureFormSet).slice(0, 5),
    externalScriptsWithoutSri: Array.from(missingSriSet).slice(0, 8),
    unsafeBlankLinks: Array.from(unsafeBlankSet).slice(0, 8),
    metaGenerator,
  };
}

async function checkHttpToHttpsEnforcement(
  finalUrl: URL,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<HttpToHttpsRedirectCheck> {
  if (finalUrl.protocol !== "https:" || (finalUrl.port && finalUrl.port !== "443")) {
    return {
      checked: false,
      enforcesHttps: false,
      status: "not_applicable",
      httpStatus: null,
      redirectLocation: null,
      note:
        finalUrl.protocol === "http:"
          ? "Target utama sendiri masih berjalan di atas HTTP."
          : "Pemeriksaan port 80 dilewati untuk port non-standar.",
    };
  }

  const httpUrl = `http://${finalUrl.hostname}/`;
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    Math.min(2_500, clampScanTimeoutMs(timeoutMs)),
  );

  try {
    const res = await fetchImpl(httpUrl, {
      method: "GET",
      redirect: "manual",
      headers: { "User-Agent": "GUARDIANS-Passive-WebScanner/2.0" },
      signal: controller.signal,
    });
    void res.body?.cancel?.();

    const location = res.headers.get("location");
    let isRedirectToSafeHttps = false;
    if (res.status >= 300 && res.status < 400 && location) {
      try {
        const resolvedRedirect = new URL(location, httpUrl);
        const destHost = resolvedRedirect.hostname.toLowerCase();
        const isSafeDestHost =
          !isBlockedIpAddress(destHost) && !isReservedHostname(destHost);
        const srcRoot = extractDomainIntelligence(finalUrl.hostname).etldPlusOne;
        const destRoot = extractDomainIntelligence(destHost).etldPlusOne;
        const isSameFamily =
          destHost === finalUrl.hostname.toLowerCase() ||
          Boolean(srcRoot && destRoot && srcRoot === destRoot);
        isRedirectToSafeHttps =
          resolvedRedirect.protocol === "https:" && isSafeDestHost && isSameFamily;
      } catch {
        isRedirectToSafeHttps = false;
      }
    }

    if (isRedirectToSafeHttps) {
      return {
        checked: true,
        enforcesHttps: true,
        status: "enforced",
        httpStatus: res.status,
        redirectLocation: location,
        note: `Port 80 otomatis mengalihkan pengunjung ke HTTPS domain yang sama (HTTP ${res.status}).`,
      };
    }

    return {
      checked: true,
      enforcesHttps: false,
      status: "not_enforced",
      httpStatus: res.status,
      redirectLocation: location,
      note: `Akses HTTP port 80 merespons HTTP ${res.status} tanpa pengalihan langsung ke HTTPS.`,
    };
  } catch {
    return {
      checked: true,
      enforcesHttps: false,
      status: "unreachable",
      httpStatus: null,
      redirectLocation: null,
      note: "Port 80 (HTTP) tertutup atau tidak merespons (akses plaintext tidak dilayani).",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function auditEmailAuthPosture(
  hostname: string,
  dnsTxtLookupImpl: (h: string) => Promise<string[][]>,
): Promise<EmailAuthPosture> {
  const intel = extractDomainIntelligence(hostname);
  const rootDomain = intel.etldPlusOne;
  if (!rootDomain || intel.isIp) {
    return {
      domainChecked: null,
      spf: {
        present: false,
        record: null,
        status: "warn",
        note: "Pemeriksaan SPF hanya berlaku untuk nama domain publik.",
      },
      dmarc: {
        present: false,
        record: null,
        policy: null,
        status: "warn",
        note: "Pemeriksaan DMARC hanya berlaku untuk nama domain publik.",
      },
    };
  }

  const safeTxt = async (host: string): Promise<string[]> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const records = await Promise.race([
        dnsTxtLookupImpl(host),
        new Promise<string[][]>((_, reject) => {
          timer = setTimeout(() => reject(new Error("DNS TXT timeout")), 3_000);
        }),
      ]);
      return records.map((chunks) => chunks.join(""));
    } catch {
      return [];
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const [rootTxt, dmarcTxt] = await Promise.all([
    safeTxt(rootDomain),
    safeTxt(`_dmarc.${rootDomain}`),
  ]);

  const spfRecord = rootTxt.find((t) => /^v=spf1\b/i.test(t.trim())) ?? null;
  let spfStatus: "pass" | "warn" | "fail" = "warn";
  let spfNote =
    "Catatan DNS SPF (v=spf1) belum ditemukan; domain lebih mudah dipalsukan untuk pengiriman email phishing.";
  if (spfRecord) {
    if (/\+all\b/i.test(spfRecord)) {
      spfStatus = "fail";
      spfNote =
        "SPF menggunakan '+all' yang mengizinkan server mana pun di dunia mengirim email atas nama domain Anda.";
    } else if (/[-~]all\b/i.test(spfRecord)) {
      spfStatus = "pass";
      spfNote = "Catatan SPF aktif dan membatasi pengirim tidak sah.";
    } else {
      spfStatus = "warn";
      spfNote = "Catatan SPF ditemukan namun mekanisme akhir (-all atau ~all) belum ketat.";
    }
  }

  const dmarcRecord = dmarcTxt.find((t) => /^v=DMARC1\b/i.test(t.trim())) ?? null;
  const policyMatch = dmarcRecord?.match(/\bp=(none|quarantine|reject)\b/i);
  const dmarcPolicy = policyMatch?.[1]?.toLowerCase() ?? null;

  let dmarcStatus: "pass" | "warn" | "fail" = "warn";
  let dmarcNote =
    "Catatan DNS DMARC (_dmarc) belum ditemukan; penerima email tidak memiliki instruksi penolakan email palsu.";
  if (dmarcRecord) {
    if (dmarcPolicy === "reject" || dmarcPolicy === "quarantine") {
      dmarcStatus = "pass";
      dmarcNote = `Kebijakan DMARC aktif dengan penegakan p=${dmarcPolicy}.`;
    } else {
      dmarcStatus = "warn";
      dmarcNote =
        "DMARC ditemukan namun kebijakan masih p=none (hanya pemantauan, belum memblokir email palsu).";
    }
  }

  return {
    domainChecked: rootDomain,
    spf: { present: Boolean(spfRecord), record: spfRecord, status: spfStatus, note: spfNote },
    dmarc: {
      present: Boolean(dmarcRecord),
      record: dmarcRecord,
      policy: dmarcPolicy,
      status: dmarcStatus,
      note: dmarcNote,
    },
  };
}

async function auditDnsCaa(
  hostname: string,
  dnsCaaLookupImpl: (
    host: string,
  ) => Promise<Array<{ critical?: number; issue?: string; issuewild?: string }>>,
): Promise<DnsCaaAudit> {
  const intel = extractDomainIntelligence(hostname);
  const rootDomain = intel.etldPlusOne;
  if (!rootDomain || intel.isIp) {
    return {
      domainChecked: null,
      present: false,
      issuers: [],
      status: "info",
      note: "Pemeriksaan DNS CAA hanya berlaku untuk nama domain publik.",
    };
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const records = await Promise.race([
      dnsCaaLookupImpl(rootDomain),
      new Promise<Array<{ critical?: number; issue?: string; issuewild?: string }>>(
        (_, reject) => {
          timer = setTimeout(() => reject(new Error("DNS CAA timeout")), 2_500);
        },
      ),
    ]);

    const issuers = Array.from(
      new Set(
        records
          .map((r) => (r.issue ?? r.issuewild ?? "").trim())
          .filter((v) => v.length > 0 && v !== ";"),
      ),
    ).slice(0, 8);

    if (issuers.length > 0) {
      return {
        domainChecked: rootDomain,
        present: true,
        issuers,
        status: "pass",
        note: `DNS CAA aktif membatasi penerbit sertifikat SSL/TLS resmi (${issuers.join(", ")}).`,
      };
    }

    return {
      domainChecked: rootDomain,
      present: false,
      issuers: [],
      status: "info",
      note: "Catatan DNS CAA belum dikonfigurasi; semua CA publik secara default diizinkan menerbitkan sertifikat domain ini.",
    };
  } catch {
    return {
      domainChecked: rootDomain,
      present: false,
      issuers: [],
      status: "info",
      note: "Catatan DNS CAA tidak ditemukan atau tidak tersedia pada resolver.",
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function parseValidDateOrNull(raw: string | undefined): Date | null {
  if (!raw) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function buildSafeTlsConnectOptions(
  rawHost: string,
  port: number,
  pinnedPublicIp: string,
): tls.ConnectionOptions {
  const cleanHost = stripHostBrackets(rawHost);
  const isIpTarget = net.isIP(cleanHost) !== 0;

  // RFC 6066 prohibits IP literals in TLS SNI; pin TCP target to the SSRF-validated IP to prevent DNS rebinding.
  return {
    host: pinnedPublicIp,
    port,
    ...(isIpTarget ? {} : { servername: cleanHost }),
    rejectUnauthorized: false,
  };
}

async function defaultInspectTls(
  host: string,
  port: number,
  timeoutMs = 6_000,
  dnsLookupImpl?: DnsLookupFn,
): Promise<TlsInspectionResult> {
  const safeTimeout = clampScanTimeoutMs(timeoutMs);
  let pinnedIp: string;
  try {
    const resolvedIps = await assertSafePublicHost(host, dnsLookupImpl);
    pinnedIp = resolvedIps[0] ?? stripHostBrackets(host);
  } catch (err) {
    return {
      inspected: false,
      protocol: null,
      subjectCn: null,
      issuer: null,
      validFrom: null,
      validTo: null,
      daysRemaining: null,
      isExpired: false,
      authorized: false,
      validStatus: "error",
      error: err instanceof Error ? err.message : String(err),
    };
  }

  return new Promise((resolve) => {
    const socket = tls.connect(
      buildSafeTlsConnectOptions(host, port, pinnedIp),
      () => {
        try {
          const cert = socket.getPeerCertificate();
          const protocol = socket.getProtocol();
          const cipher = socket.getCipher();
          const cipherName = cipher?.standardName ?? cipher?.name ?? null;
          const authorized = socket.authorized;
          const authError = socket.authorizationError
            ? String(socket.authorizationError)
            : null;
          socket.end();

          if (!cert || Object.keys(cert).length === 0) {
            resolve({
              inspected: true,
              protocol,
              cipherName,
              subjectCn: null,
              subjectAltNames: [],
              issuer: null,
              validFrom: null,
              validTo: null,
              daysRemaining: null,
              isExpired: false,
              authorized: false,
              authorizationError: "Sertifikat TLS tidak ditemukan.",
              isSelfSigned: false,
              validStatus: "error",
              error: "Sertifikat TLS tidak ditemukan.",
            });
            return;
          }

          const validFromDate = parseValidDateOrNull(cert.valid_from);
          const validToDate = parseValidDateOrNull(cert.valid_to);
          const daysRemaining = validToDate
            ? Math.floor((validToDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
            : null;
          const isExpired = daysRemaining !== null ? daysRemaining < 0 : false;
          const subjectCn =
            typeof cert.subject?.CN === "string" ? cert.subject.CN : null;
          const subjectAltNames =
            typeof cert.subjectaltname === "string"
              ? cert.subjectaltname
                  .split(",")
                  .map((item) => item.trim().replace(/^DNS:/i, ""))
                  .filter(Boolean)
                  .slice(0, 8)
              : [];
          const issuer =
            typeof cert.issuer?.O === "string"
              ? cert.issuer.O
              : typeof cert.issuer?.CN === "string"
                ? cert.issuer.CN
                : null;
          const issuerCn =
            typeof cert.issuer?.CN === "string" ? cert.issuer.CN : null;
          const isSelfSigned =
            !authorized && Boolean(subjectCn && issuerCn && subjectCn === issuerCn);

          const validStatus: TlsInspectionResult["validStatus"] = isExpired
            ? "expired"
            : !authorized
              ? "untrusted"
              : daysRemaining !== null && daysRemaining <= 21
                ? "expiring_soon"
                : "valid";

          resolve({
            inspected: true,
            protocol,
            cipherName,
            subjectCn,
            subjectAltNames,
            issuer,
            validFrom: validFromDate ? validFromDate.toISOString() : null,
            validTo: validToDate ? validToDate.toISOString() : null,
            daysRemaining,
            isExpired,
            authorized,
            authorizationError: authError,
            isSelfSigned,
            validStatus,
          });
        } catch (err) {
          socket.destroy();
          resolve({
            inspected: true,
            protocol: null,
            subjectCn: null,
            issuer: null,
            validFrom: null,
            validTo: null,
            daysRemaining: null,
            isExpired: false,
            authorized: false,
            validStatus: "error",
            error: err instanceof Error ? err.message : String(err),
          });
        }
      },
    );

    socket.setTimeout(safeTimeout, () => {
      socket.destroy();
      resolve({
        inspected: true,
        protocol: null,
        subjectCn: null,
        issuer: null,
        validFrom: null,
        validTo: null,
        daysRemaining: null,
        isExpired: false,
        authorized: false,
        validStatus: "error",
        error: "TLS handshake timeout.",
      });
    });

    socket.on("error", (err) => {
      socket.destroy();
      resolve({
        inspected: true,
        protocol: null,
        subjectCn: null,
        issuer: null,
        validFrom: null,
        validTo: null,
        daysRemaining: null,
        isExpired: false,
        authorized: false,
        validStatus: "error",
        error: err.message,
      });
    });
  });
}

async function fetchWithSsrfSafeRedirects(
  startUrl: string,
  fetchImpl: typeof fetch,
  dnsLookupImpl: DnsLookupFn,
  timeoutMs: number,
  maxHops = 6,
): Promise<{ response: Response; finalUrl: string }> {
  const deadline = Date.now() + clampScanTimeoutMs(timeoutMs);
  let currentUrl = startUrl;

  for (let hop = 0; hop <= maxHops; hop += 1) {
    const parsed = new URL(currentUrl);
    if (parsed.username || parsed.password) {
      throw new Error(
        "SSRF Guard: kredensial tertanam (user:pass@) pada URL ditolak demi keamanan.",
      );
    }
    assertSafePublicPort(parsed.port);
    await assertSafePublicHost(parsed.hostname, dnsLookupImpl);

    const remaining = deadline - Date.now();
    if (remaining <= 250) {
      throw new Error("Batas waktu permintaan 8 detik tercapai saat menghubungi situs target.");
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), remaining);

    let res: Response;
    try {
      res = await fetchImpl(currentUrl, {
        method: "GET",
        redirect: "manual",
        headers: {
          "User-Agent": "GUARDIANS-Passive-WebScanner/2.0",
          Accept: "text/html,application/xhtml+xml,text/plain,*/*;q=0.8",
        },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    const isRedirect =
      res.status >= 300 && res.status < 400 && Boolean(res.headers.get("location"));
    if (!isRedirect || hop === maxHops) {
      return { response: res, finalUrl: res.url || currentUrl };
    }

    void res.body?.cancel?.();

    const location = res.headers.get("location") ?? "";
    let nextUrl: URL;
    try {
      nextUrl = new URL(location, currentUrl);
    } catch {
      return { response: res, finalUrl: currentUrl };
    }

    if (nextUrl.protocol !== "http:" && nextUrl.protocol !== "https:") {
      throw new Error(
        `SSRF Guard: redirect menuju protokol tidak diizinkan (${nextUrl.protocol}).`,
      );
    }

    if (nextUrl.username || nextUrl.password) {
      throw new Error(
        "SSRF Guard: redirect dengan kredensial tertanam (user:pass@) diblokir.",
      );
    }
    assertSafePublicPort(nextUrl.port);
    await assertSafePublicHost(nextUrl.hostname, dnsLookupImpl);
    currentUrl = nextUrl.toString();
  }

  throw new Error("Terlalu banyak pengalihan (redirect) saat memeriksa situs target.");
}

async function probePublicTextFile(
  origin: string,
  candidatePaths: string[],
  fetchImpl: typeof fetch,
  dnsLookupImpl: DnsLookupFn,
  timeoutMs: number,
  validator: (text: string) => boolean,
): Promise<PublicFileExposureCheck> {
  const perProbeTimeout = Math.min(3_500, clampScanTimeoutMs(timeoutMs));
  let lastStatus: number | null = null;
  let lastUrl = `${origin}${candidatePaths[0] ?? "/robots.txt"}`;

  for (const path of candidatePaths) {
    let target = `${origin}${path}`;
    lastUrl = target;

    for (let redirectStep = 0; redirectStep <= 1; redirectStep += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), perProbeTimeout);

      try {
        const res = await fetchImpl(target, {
          method: "GET",
          redirect: "manual",
          headers: { "User-Agent": "GUARDIANS-Passive-WebScanner/2.0" },
          signal: controller.signal,
        });
        lastStatus = res.status;

        if (
          redirectStep === 0 &&
          res.status >= 300 &&
          res.status < 400 &&
          res.headers.get("location")
        ) {
          void res.body?.cancel?.();
          const redirectedUrl = new URL(res.headers.get("location") ?? "", target);
          if (
            (redirectedUrl.protocol === "http:" || redirectedUrl.protocol === "https:") &&
            !redirectedUrl.username &&
            !redirectedUrl.password
          ) {
            assertSafePublicPort(redirectedUrl.port);
            await assertSafePublicHost(redirectedUrl.hostname, dnsLookupImpl);
            target = redirectedUrl.toString();
            lastUrl = target;
            continue;
          }
          break;
        }

        if (res.status >= 200 && res.status < 300) {
          const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
          const { text } = await readBoundedResponseText(res, 4_096);
          const body = text.slice(0, 1200);
          const looksLikeHtml =
            contentType.includes("text/html") || /^\s*<!doctype\s+html|^\s*<html/i.test(body);

          if (!looksLikeHtml && validator(body)) {
            const lines = body
              .split(/\r?\n/)
              .map((line) => line.trim())
              .filter((line) => line.length > 0 && !line.startsWith("#"));
            return {
              path,
              checkedUrl: target,
              found: true,
              httpStatus: res.status,
              summary:
                path === "/robots.txt"
                  ? `Ditemukan (${lines.length} direktif aktif).`
                  : `Ditemukan dengan kontak pelaporan keamanan (${lines.length} baris).`,
              preview: lines.slice(0, 6).join("\n") || null,
            };
          }
        } else {
          void res.body?.cancel?.();
        }
        break;
      } catch {
        break;
      } finally {
        clearTimeout(timer);
      }
    }
  }

  return {
    path: candidatePaths[0] ?? "/robots.txt",
    checkedUrl: lastUrl,
    found: false,
    httpStatus: lastStatus,
    summary:
      candidatePaths[0] === "/robots.txt"
        ? "File robots.txt valid tidak ditemukan."
        : "File security.txt standar RFC 9116 belum tersedia.",
    preview: null,
  };
}

async function queryUrlscanSearch(
  hostname: string,
  fetchImpl: typeof fetch,
  apiKey: string | undefined,
  timeoutMs: number,
): Promise<UrlscanIntel> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), clampScanTimeoutMs(timeoutMs));

  try {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (apiKey) {
      headers["API-Key"] = apiKey;
    }

    const res = await fetchImpl(
      `https://urlscan.io/api/v1/search/?q=domain:${encodeURIComponent(hostname)}&size=3`,
      { headers, signal: controller.signal },
    );

    if (!res.ok) {
      return {
        queried: true,
        recentScansCount: 0,
        latestVerdictScore: null,
        error: `HTTP ${res.status}`,
      };
    }

    const data = (await res.json()) as {
      total?: number;
      results?: Array<{ verdicts?: { overall?: { score?: number } } }>;
    };

    return {
      queried: true,
      recentScansCount: data.total ?? data.results?.length ?? 0,
      latestVerdictScore:
        data.results?.[0]?.verdicts?.overall?.score ?? null,
    };
  } catch (err) {
    return {
      queried: true,
      recentScansCount: 0,
      latestVerdictScore: null,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

function buildCategoryScores(params: {
  isHttps: boolean;
  tls: TlsInspectionResult;
  tlsCipherAudit: TlsCipherAudit;
  httpToHttpsCheck: HttpToHttpsRedirectCheck;
  headers: SecurityHeaderCheck[];
  cspDirectiveAudit: CspDirectiveAudit;
  deprecatedHeaders: DeprecatedHeaderFinding[];
  cookieAudit: CookieSecurityCheck[];
  cookiePrefixFindings: CookiePrefixScopeFinding[];
  corsAudit: CorsConfigurationAudit;
  browserIsolation: BrowserIsolationAndCacheAudit;
  htmlAudit: HtmlSecurityAudit;
  emailAuthPosture: EmailAuthPosture;
}): CategoryScoreItem[] {
  const toStatus = (score: number): "pass" | "warn" | "fail" =>
    score >= 80 ? "pass" : score >= 50 ? "warn" : "fail";

  // 1. SSL/TLS
  let tlsScore = 100;
  if (!params.isHttps) tlsScore = 0;
  else {
    if (params.tls.error) tlsScore -= 45;
    if (params.tls.isExpired) tlsScore -= 60;
    if (params.tls.authorized === false && !params.tls.error) tlsScore -= 40;
    if (params.tls.protocol === "TLSv1" || params.tls.protocol === "TLSv1.1") {
      tlsScore -= 40;
    } else if (params.tlsCipherAudit.strength === "weak") {
      tlsScore -= 20;
    }
    if (params.tls.daysRemaining !== null && params.tls.daysRemaining >= 0 && params.tls.daysRemaining <= 21) {
      tlsScore -= 15;
    }
    if (params.httpToHttpsCheck.status === "not_enforced") {
      tlsScore -= 15;
    }
  }
  tlsScore = Math.max(0, Math.min(100, tlsScore));

  // 2. Security Headers
  let headersScore = 100;
  for (const h of params.headers) {
    if (h.status === "fail") headersScore -= 20;
    if (h.status === "warn") headersScore -= 10;
  }
  if (
    params.cspDirectiveAudit.present &&
    params.cspDirectiveAudit.missingHardeningDirectives.length > 0
  ) {
    headersScore -= Math.min(12, params.cspDirectiveAudit.missingHardeningDirectives.length * 3);
  }
  if (params.deprecatedHeaders.length > 0) {
    headersScore -= Math.min(10, params.deprecatedHeaders.length * 5);
  }
  headersScore = Math.max(0, Math.min(100, headersScore));

  // 3. Cookies & CORS
  let cookieCorsScore = 100;
  if (params.corsAudit.status === "fail") cookieCorsScore -= 50;
  else if (params.corsAudit.status === "warn") cookieCorsScore -= 20;
  if (params.corsAudit.missingVaryOrigin) cookieCorsScore -= 5;
  const failCookies = params.cookieAudit.filter((c) => c.status === "fail").length;
  const warnCookies = params.cookieAudit.filter((c) => c.status === "warn").length;
  cookieCorsScore -= failCookies * 30 + warnCookies * 15;
  if (params.cookiePrefixFindings.length > 0) cookieCorsScore -= 10;
  if (params.browserIsolation.sensitiveCacheWarning) cookieCorsScore -= 10;
  cookieCorsScore = Math.max(0, Math.min(100, cookieCorsScore));

  // 4. HTML & Mixed Content
  let htmlScore = 100;
  if (params.htmlAudit.mixedContentUrls.length > 0) htmlScore -= 40;
  if (params.htmlAudit.insecureFormActions.length > 0) htmlScore -= 40;
  if (params.htmlAudit.externalScriptsWithoutSri.length > 0) htmlScore -= 15;
  if ((params.htmlAudit.unsafeBlankLinks ?? []).length > 0) htmlScore -= 10;
  if (params.htmlAudit.metaGenerator) htmlScore -= 10;
  htmlScore = Math.max(0, Math.min(100, htmlScore));

  // 5. Email Anti-Spoofing (SPF & DMARC)
  let emailScore = 100;
  if (params.emailAuthPosture.domainChecked) {
    if (params.emailAuthPosture.spf.status === "fail") emailScore -= 50;
    else if (params.emailAuthPosture.spf.status === "warn") emailScore -= 25;
    if (params.emailAuthPosture.dmarc.status === "warn") emailScore -= 25;
  }
  emailScore = Math.max(0, Math.min(100, emailScore));

  return [
    { id: "tls", label: "SSL / TLS", score: tlsScore, status: toStatus(tlsScore) },
    { id: "headers", label: "Security Headers", score: headersScore, status: toStatus(headersScore) },
    { id: "cookies_cors", label: "Cookie & CORS", score: cookieCorsScore, status: toStatus(cookieCorsScore) },
    { id: "html", label: "HTML & SRI", score: htmlScore, status: toStatus(htmlScore) },
    { id: "email_auth", label: "SPF & DMARC", score: emailScore, status: toStatus(emailScore) },
  ];
}

function buildFindings(params: {
  isHttps: boolean;
  tls: TlsInspectionResult;
  tlsCipherAudit: TlsCipherAudit;
  headers: SecurityHeaderCheck[];
  cspDirectiveAudit: CspDirectiveAudit;
  deprecatedHeaders: DeprecatedHeaderFinding[];
  detectedTechnologies: DetectedTechnology[];
  cookieAudit: CookieSecurityCheck[];
  cookiePrefixFindings: CookiePrefixScopeFinding[];
  corsAudit: CorsConfigurationAudit;
  browserIsolation: BrowserIsolationAndCacheAudit;
  htmlAudit: HtmlSecurityAudit;
  httpToHttpsCheck: HttpToHttpsRedirectCheck;
  emailAuthPosture: EmailAuthPosture;
  caaAudit: DnsCaaAudit;
  publicFiles: {
    robotsTxt: PublicFileExposureCheck;
    securityTxt: PublicFileExposureCheck;
  };
}): DetailedWebFinding[] {
  const findings: DetailedWebFinding[] = [];

  if (!params.isHttps) {
    findings.push({
      id: "tls-no-https",
      title: "Situs Tidak Menggunakan HTTPS",
      category: "tls",
      severity: "Critical",
      summary: "Koneksi masih berjalan di atas HTTP tanpa enkripsi sehingga lalu lintas mudah disadap.",
      technicalDetail: "Target diakses melalui protokol http:// tanpa pengalihan otomatis ke https://.",
      evidence: "Protokol aktif: HTTP (plaintext)",
      remediation: "Pasang sertifikat SSL/TLS valid dan aktifkan pengalihan 301 dari HTTP ke HTTPS.",
    });
  } else {
    if (params.tls.error) {
      findings.push({
        id: "tls-inspection-error",
        title: "Inspeksi Sertifikat SSL/TLS Tidak Dapat Diverifikasi",
        category: "tls",
        severity: "Medium",
        summary: "Handshake TLS gagal diselesaikan sehingga validitas sertifikat dan cipher suite belum terverifikasi.",
        technicalDetail: params.tls.error,
        evidence: `TLS inspector error: ${params.tls.error}`,
        remediation: "Pastikan port HTTPS target merespons handshake TLS 1.2/1.3 dengan rantai sertifikat lengkap.",
      });
    } else if (params.tls.isExpired) {
      findings.push({
        id: "tls-expired",
        title: "Sertifikat SSL/TLS Sudah Kedaluwarsa",
        category: "tls",
        severity: "Critical",
        summary: "Pengunjung akan melihat peringatan keamanan browser dan koneksi dianggap tidak terpercaya.",
        technicalDetail: `Masa berlaku sertifikat berakhir pada ${params.tls.validTo ?? "tanggal tidak diketahui"}.`,
        evidence: `Issuer: ${params.tls.issuer ?? "-"} | Sisa hari: ${params.tls.daysRemaining ?? "-"}`,
        remediation: "Segera perbarui sertifikat SSL/TLS dan aktifkan auto-renewal ACME/Certbot.",
      });
    } else if (params.tls.authorized === false && !params.tls.error) {
      findings.push({
        id: "tls-untrusted",
        title: params.tls.isSelfSigned
          ? "Sertifikat SSL/TLS Self-Signed (Tidak Dipercaya CA Publik)"
          : "Rantai Sertifikat SSL/TLS Tidak Valid",
        category: "tls",
        severity: "High",
        summary: "Sertifikat gagal diverifikasi terhadap otoritas sertifikat (CA) standar browser.",
        technicalDetail: params.tls.authorizationError ?? "Otoritas penerbit sertifikat tidak terverifikasi.",
        evidence: `Issuer: ${params.tls.issuer ?? "-"} | Subject CN: ${params.tls.subjectCn ?? "-"}`,
        remediation: "Gunakan sertifikat dari CA tepercaya (misalnya Let's Encrypt atau DigiCert) dengan rantai intermediate lengkap.",
      });
    } else if (
      params.tls.daysRemaining !== null &&
      params.tls.daysRemaining >= 0 &&
      params.tls.daysRemaining <= 21
    ) {
      findings.push({
        id: "tls-expiring-soon",
        title: "Sertifikat SSL/TLS Segera Kedaluwarsa",
        category: "tls",
        severity: "Medium",
        summary: `Sertifikat hanya tersisa ${params.tls.daysRemaining} hari sebelum tidak lagi valid.`,
        technicalDetail: `Tanggal kedaluwarsa: ${params.tls.validTo ?? "-"}.`,
        evidence: `Protokol: ${params.tls.protocol ?? "-"} | Issuer: ${params.tls.issuer ?? "-"}`,
        remediation: "Jadwalkan pembaruan sertifikat sebelum masa aktif berakhir agar layanan tidak terganggu.",
      });
    }

    if (params.tls.protocol === "TLSv1" || params.tls.protocol === "TLSv1.1") {
      findings.push({
        id: "tls-legacy-protocol",
        title: `Protokol TLS Usang (${params.tls.protocol})`,
        category: "tls",
        severity: "High",
        summary: "Protokol TLS lama rentan terhadap serangan downgrade dan kriptografi lemah.",
        technicalDetail: `Server menegosiasikan ${params.tls.protocol} yang sudah tidak direkomendasikan IETF/RFC 8996.`,
        evidence: `Negosiasi protokol: ${params.tls.protocol}`,
        remediation: "Batasi konfigurasi server hanya pada TLSv1.2 dan TLSv1.3.",
      });
    } else if (params.tlsCipherAudit.strength === "weak") {
      findings.push({
        id: "tls-weak-cipher",
        title: `Cipher Suite TLS Lemah (${params.tls.cipherName ?? "Non-AEAD"})`,
        category: "tls",
        severity: "Medium",
        summary: params.tlsCipherAudit.note,
        technicalDetail: params.tlsCipherAudit.warnings.join(" "),
        evidence: `Protokol: ${params.tls.protocol ?? "-"} | Cipher: ${params.tls.cipherName ?? "-"}`,
        remediation:
          "Prioritaskan cipher AEAD dengan Perfect Forward Secrecy (ECDHE-ECDSA/RSA dengan AES-GCM atau CHACHA20-POLY1305) dan aktifkan TLSv1.3.",
      });
    }

    if (params.httpToHttpsCheck.status === "not_enforced") {
      const hasStrongHsts = params.headers.some(
        (h) => h.header === "strict-transport-security" && h.status === "pass",
      );
      findings.push({
        id: "tls-http-port80-no-redirect",
        title: "Port 80 (HTTP) Tidak Mengalihkan Otomatis ke HTTPS",
        category: "tls",
        severity: hasStrongHsts ? "Info" : "Medium",
        summary: params.httpToHttpsCheck.note,
        technicalDetail:
          "Pengunjung pertama kali yang mengetik alamat tanpa https:// dapat masuk melalui koneksi plaintext.",
        evidence: `GET http:// port 80 -> HTTP ${params.httpToHttpsCheck.httpStatus ?? "-"}`,
        remediation: "Tambahkan aturan redirect 301 permanen dari HTTP port 80 menuju HTTPS port 443.",
      });
    }
  }

  for (const h of params.headers) {
    if (h.status === "pass") continue;
    findings.push({
      id: `header-${h.header}`,
      title: h.present
        ? `Konfigurasi Header ${h.header} Perlu Diperkuat`
        : `Header Keamanan ${h.header} Belum Terpasang`,
      category: "headers",
      severity: h.riskLevel ?? (h.status === "fail" ? "High" : "Low"),
      summary: h.qualityNote ?? h.recommendation,
      technicalDetail: h.present
        ? `Nilai terdeteksi: ${h.value}`
        : `Header '${h.header}' tidak ditemukan pada respons HTTP utama.`,
      evidence: h.present ? `${h.header}: ${h.value}` : `${h.header}: (tidak ada)`,
      remediation: h.recommendation,
    });
  }

  if (
    params.cspDirectiveAudit.present &&
    params.cspDirectiveAudit.missingHardeningDirectives.length > 0
  ) {
    findings.push({
      id: "header-csp-directives",
      title: "Direktif Pengerasan CSP OWASP Belum Lengkap",
      category: "headers",
      severity: "Low",
      summary: params.cspDirectiveAudit.note,
      technicalDetail:
        "OWASP CSP Cheat Sheet dan ASVS V14.4.3 merekomendasikan object-src 'none', base-uri, frame-ancestors, dan form-action untuk mencegah bypass XSS.",
      evidence: `Direktif belum diatur: ${params.cspDirectiveAudit.missingHardeningDirectives.join(", ")}`,
      remediation: `Lengkapi kebijakan Content-Security-Policy Anda dengan: ${params.cspDirectiveAudit.missingHardeningDirectives.join("; ")}.`,
    });
  }

  for (const dep of params.deprecatedHeaders) {
    findings.push({
      id: `header-deprecated-${dep.header}`,
      title: `Header Keamanan Usang Terdeteksi (${dep.header})`,
      category: "headers",
      severity: "Low",
      summary: dep.reason,
      technicalDetail: `Header '${dep.header}: ${dep.value}' tidak lagi direkomendasikan oleh OWASP Secure Headers Project.`,
      evidence: `${dep.header}: ${dep.value}`,
      remediation: dep.recommendation,
    });
  }

  // Passive HTML Security Findings
  if (params.htmlAudit.mixedContentUrls.length > 0) {
    findings.push({
      id: "html-mixed-content",
      title: `Mixed Content Aktif Terdeteksi (${params.htmlAudit.mixedContentUrls.length} aset HTTP)`,
      category: "html",
      severity: "High",
      summary:
        "Halaman HTTPS memuat skrip, iframe, atau stylesheet melalui HTTP tidak terenkripsi sehingga rentan dimodifikasi di tengah jalan (MITM).",
      technicalDetail: `Aset HTTP ditemukan: ${params.htmlAudit.mixedContentUrls.slice(0, 3).join(", ")}`,
      evidence: params.htmlAudit.mixedContentUrls.slice(0, 3).join(" | "),
      remediation:
        "Ubah seluruh URL aset skrip/iframe/CSS ke https:// dan aktifkan direktif CSP upgrade-insecure-requests.",
    });
  }

  if (params.htmlAudit.insecureFormActions.length > 0) {
    findings.push({
      id: "html-insecure-form",
      title: `Formulir Mengirim Data Lewat HTTP Tanpa Enkripsi (${params.htmlAudit.insecureFormActions.length})`,
      category: "html",
      severity: "High",
      summary:
        "Tag <form> mengarah ke endpoint http:// sehingga input pengguna atau kredensial dapat disadap di jaringan publik.",
      technicalDetail: `Action tidak aman: ${params.htmlAudit.insecureFormActions.join(", ")}`,
      evidence: params.htmlAudit.insecureFormActions.join(" | "),
      remediation: "Ganti seluruh atribut action formulir menjadi URL HTTPS atau path relatif di atas HTTPS.",
    });
  }

  if (params.htmlAudit.externalScriptsWithoutSri.length > 0) {
    findings.push({
      id: "html-missing-sri",
      title: `${params.htmlAudit.externalScriptsWithoutSri.length} Skrip Pihak Ketiga Tanpa Subresource Integrity (SRI)`,
      category: "html",
      severity: "Low",
      summary:
        "Skrip eksternal dari CDN tanpa atribut integrity= tidak memverifikasi keaslian file apabila CDN diretas.",
      technicalDetail: `Skrip tanpa SRI: ${params.htmlAudit.externalScriptsWithoutSri.slice(0, 3).join(", ")}`,
      evidence: params.htmlAudit.externalScriptsWithoutSri.slice(0, 3).join(" | "),
      remediation:
        'Tambahkan atribut integrity="sha384-..." dan crossorigin="anonymous" pada tag <script> eksternal.',
    });
  }

  if ((params.htmlAudit.unsafeBlankLinks ?? []).length > 0) {
    const unsafeLinks = params.htmlAudit.unsafeBlankLinks ?? [];
    findings.push({
      id: "html-reverse-tabnabbing",
      title: `${unsafeLinks.length} Tautan target="_blank" Tanpa rel="noopener"`,
      category: "html",
      severity: "Low",
      summary:
        "Tautan eksternal yang membuka tab baru tanpa rel='noopener noreferrer' berisiko terhadap serangan reverse tabnabbing pada browser lama.",
      technicalDetail: `Tautan eksternal tanpa noopener: ${unsafeLinks.slice(0, 3).join(", ")}`,
      evidence: unsafeLinks.slice(0, 3).join(" | "),
      remediation:
        'Tambahkan rel="noopener noreferrer" pada seluruh elemen <a target="_blank"> yang mengarah ke situs luar.',
    });
  }

  if (params.htmlAudit.metaGenerator) {
    findings.push({
      id: "html-meta-generator",
      title: "Versi CMS / Generator Terekspos di Meta Tag HTML",
      category: "html",
      severity: "Low",
      summary: `Tag <meta name="generator"> mengungkapkan teknologi yang dipakai (${params.htmlAudit.metaGenerator}).`,
      technicalDetail: "Informasi versi CMS memudahkan penyerang mencari celah CVE spesifik versi tersebut.",
      evidence: `<meta name="generator" content="${params.htmlAudit.metaGenerator}">`,
      remediation: "Hapus tag meta generator dari template HTML atau nonaktifkan opsi generator pada CMS.",
    });
  }

  // Cookie Security Findings
  const insecureCookies = params.cookieAudit.filter((c) => c.status !== "pass");
  if (insecureCookies.length > 0) {
    const hasFailCookie = insecureCookies.some((c) => c.status === "fail");
    findings.push({
      id: "cookie-security-flags",
      title: `${insecureCookies.length} Cookie Belum Dilengkapi Flag Keamanan Lengkap`,
      category: "cookies_cors",
      severity: hasFailCookie ? "High" : "Medium",
      summary:
        "Cookie tanpa atribut Secure, HttpOnly, dan SameSite berisiko dicuri melalui serangan XSS, penyadapan, atau CSRF.",
      technicalDetail: insecureCookies
        .map((c) => `${c.name}: ${c.issues.join(" ")}`)
        .join(" | "),
      evidence: insecureCookies
        .map(
          (c) =>
            `${c.name} (Secure=${c.secure}, HttpOnly=${c.httpOnly}, SameSite=${c.sameSite ?? "none"})`,
        )
        .join("; "),
      remediation:
        "Tambahkan flag Secure; HttpOnly; SameSite=Lax (atau Strict) pada setiap cookie autentikasi/sesi.",
    });
  }

  if (params.cookiePrefixFindings.length > 0) {
    findings.push({
      id: "cookie-prefix-scope",
      title: `${params.cookiePrefixFindings.length} Cookie Sesi Belum Memakai Prefix __Host-/__Secure- atau Scope Ketat`,
      category: "cookies_cors",
      severity: "Info",
      summary:
        "OWASP ASVS V3.4.4 menyarankan prefix __Host- atau __Secure- pada cookie sesi serta menghindari atribut Domain yang terlalu luas.",
      technicalDetail: params.cookiePrefixFindings
        .map((item) => `${item.cookieName}: ${item.issues.join(" ")}`)
        .join(" | "),
      evidence: params.cookiePrefixFindings.map((item) => item.cookieName).join(", "),
      remediation:
        "Gunakan nama cookie berawalan __Host- (dengan Secure, Path=/, tanpa Domain) untuk cookie sesi utama.",
    });
  }

  // CORS Configuration Findings
  if (params.corsAudit.reflectedArbitraryOrigin && params.corsAudit.allowCredentials) {
    findings.push({
      id: "cors-reflected-origin-credentials",
      title: "CORS Memantulkan Sembarang Origin Dengan Allow-Credentials: true",
      category: "cookies_cors",
      severity: "Critical",
      summary: params.corsAudit.note,
      technicalDetail:
        "Situs pihak ketiga mana pun dapat membaca data terautentikasi pengguna secara lintas origin melalui browser korban (OWASP WSTG-CLNT-07).",
      evidence: `Origin uji dipantulkan: ${params.corsAudit.allowOrigin} | Allow-Credentials: true`,
      remediation:
        "Jangan pernah memantulkan header Origin secara mentah; cocokkan terhadap daftar whitelist origin resmi yang persis sama.",
    });
  } else if (params.corsAudit.allowsNullOrigin) {
    findings.push({
      id: "cors-null-origin",
      title: params.corsAudit.allowCredentials
        ? "CORS Mengizinkan Origin 'null' Dengan Allow-Credentials: true"
        : "CORS Mengizinkan Origin 'null'",
      category: "cookies_cors",
      severity: params.corsAudit.allowCredentials ? "Critical" : "Medium",
      summary: params.corsAudit.note,
      technicalDetail:
        "Origin 'null' dapat dipalsukan lewat iframe sandboxed atau redirect lokal sehingga membahayakan isolasi data terautentikasi (OWASP WSTG-CLNT-07).",
      evidence: `Access-Control-Allow-Origin: null | Allow-Credentials: ${params.corsAudit.allowCredentials}`,
      remediation: "Tolak Origin 'null' dan terapkan whitelist origin HTTPS yang eksplisit.",
      owaspTop10: params.corsAudit.allowCredentials
        ? "A01:2021 Broken Access Control"
        : undefined,
    });
  } else if (params.corsAudit.status === "fail") {
    findings.push({
      id: "cors-wildcard-credentials",
      title: "Konfigurasi CORS Wildcard Dengan Allow-Credentials Berbahaya",
      category: "cookies_cors",
      severity: "High",
      summary: params.corsAudit.note,
      technicalDetail:
        "Kombinasi Access-Control-Allow-Origin: * dengan Access-Control-Allow-Credentials: true melanggar batas isolasi lintas situs.",
      evidence: `Access-Control-Allow-Origin: ${params.corsAudit.allowOrigin} | Allow-Credentials: true`,
      remediation:
        "Ganti wildcard '*' dengan daftar whitelist origin frontend resmi yang diizinkan.",
    });
  } else if (params.corsAudit.status === "warn") {
    findings.push({
      id: "cors-wildcard-origin",
      title: params.corsAudit.reflectedArbitraryOrigin
        ? "CORS Memantulkan Origin Eksternal Secara Dinamis"
        : "CORS Mengizinkan Semua Origin (Access-Control-Allow-Origin: *)",
      category: "cookies_cors",
      severity: "Low",
      summary: params.corsAudit.note,
      technicalDetail: "Semua domain luar diizinkan membaca respons halaman/endpoint ini melalui browser.",
      evidence: `Access-Control-Allow-Origin: ${params.corsAudit.allowOrigin}`,
      remediation: "Batasi header Access-Control-Allow-Origin ke domain tepercaya apabila endpoint memuat data non-publik.",
    });
  }

  if (params.corsAudit.missingVaryOrigin) {
    findings.push({
      id: "cors-missing-vary-origin",
      title: "Header Vary: Origin Belum Disetel pada Respons CORS Dinamis",
      category: "cookies_cors",
      severity: "Low",
      summary:
        "Server mengembalikan Access-Control-Allow-Origin spesifik/dinamis tanpa header Vary: Origin.",
      technicalDetail:
        "Tanpa Vary: Origin, proxy atau CDN dapat menyimpan respons CORS untuk satu origin lalu menyajikannya ke origin lain (risiko cache poisoning / CWE-525).",
      evidence: `Access-Control-Allow-Origin: ${params.corsAudit.allowOrigin ?? "-"} | Vary: Origin tidak ditemukan`,
      remediation: "Tambahkan header Vary: Origin setiap kali server mengeluarkan Access-Control-Allow-Origin non-wildcard.",
    });
  }

  // Modern Browser Isolation (COOP/CORP/COEP) & Sensitive Response Caching
  if (params.browserIsolation.sensitiveCacheWarning) {
    findings.push({
      id: "cache-sensitive-cookie-response",
      title: "Halaman Mengirim Cookie Tanpa Cache-Control: private/no-store",
      category: "cookies_cors",
      severity: "Medium",
      summary: params.browserIsolation.note,
      technicalDetail: `Header Cache-Control saat ini: ${params.browserIsolation.cacheControl ?? "(tidak diatur)"}.`,
      evidence: `Set-Cookie aktif | Cache-Control: ${params.browserIsolation.cacheControl ?? "(kosong)"}`,
      remediation:
        "Tambahkan header Cache-Control: private, no-store pada halaman autentikasi atau respons yang menetapkan cookie sesi.",
    });
  }

  if (!params.browserIsolation.coop && !params.browserIsolation.corp) {
    findings.push({
      id: "headers-cross-origin-isolation",
      title: "Header Isolasi Lintas-Origin Modern (COOP / CORP) Belum Aktif",
      category: "headers",
      severity: "Info",
      summary:
        "Menambahkan Cross-Origin-Opener-Policy dan Cross-Origin-Resource-Policy memperkuat isolasi proses browser dari serangan side-channel.",
      technicalDetail:
        "Header Cross-Origin-Opener-Policy dan Cross-Origin-Resource-Policy tidak ditemukan pada respons utama.",
      evidence: "COOP: (tidak ada) | CORP: (tidak ada)",
      remediation:
        "Pertimbangkan menambahkan Cross-Origin-Opener-Policy: same-origin dan Cross-Origin-Resource-Policy: same-origin.",
    });
  }

  // DNS CAA (Certificate Authority Authorization)
  if (params.caaAudit.domainChecked && !params.caaAudit.present) {
    findings.push({
      id: "dns-caa-missing",
      title: "Catatan DNS CAA Pembatas Penerbit Sertifikat Belum Aktif",
      category: "tls",
      severity: "Info",
      summary: params.caaAudit.note,
      technicalDetail: `Tidak ditemukan CAA record pada ${params.caaAudit.domainChecked}.`,
      evidence: `DNS CAA ${params.caaAudit.domainChecked}: kosong`,
      remediation:
        'Tambahkan DNS CAA record (mis. 0 issue "letsencrypt.org") untuk membatasi CA yang boleh menerbitkan sertifikat.',
    });
  }

  // Domain Email Anti-Spoofing (SPF & DMARC) Findings
  if (params.emailAuthPosture.domainChecked) {
    if (params.emailAuthPosture.spf.status === "fail") {
      findings.push({
        id: "email-auth-spf-permissive",
        title: "Catatan DNS SPF Terlalu Permisif (+all)",
        category: "email_auth",
        severity: "High",
        summary: params.emailAuthPosture.spf.note,
        technicalDetail: `Domain ${params.emailAuthPosture.domainChecked} mengizinkan semua host mengirim email.`,
        evidence: params.emailAuthPosture.spf.record ?? "SPF +all",
        remediation: "Ubah mekanisme akhir SPF dari '+all' menjadi '~all' atau '-all'.",
      });
    } else if (!params.emailAuthPosture.spf.present) {
      findings.push({
        id: "email-auth-spf-missing",
        title: "Catatan DNS SPF Domain Belum Terkonfigurasi",
        category: "email_auth",
        severity: "Info",
        summary: params.emailAuthPosture.spf.note,
        technicalDetail: `Tidak ditemukan TXT record v=spf1 pada ${params.emailAuthPosture.domainChecked}.`,
        evidence: `TXT ${params.emailAuthPosture.domainChecked}: tidak ada v=spf1`,
        remediation:
          "Tambahkan TXT record SPF di DNS domain utama (mis. v=spf1 include:_spf.provider.com ~all).",
      });
    }

    if (!params.emailAuthPosture.dmarc.present) {
      findings.push({
        id: "email-auth-dmarc-missing",
        title: "Kebijakan DNS DMARC Domain Belum Aktif",
        category: "email_auth",
        severity: "Info",
        summary: params.emailAuthPosture.dmarc.note,
        technicalDetail: `Tidak ditemukan TXT record v=DMARC1 pada _dmarc.${params.emailAuthPosture.domainChecked}.`,
        evidence: `TXT _dmarc.${params.emailAuthPosture.domainChecked}: tidak ditemukan`,
        remediation:
          "Tambahkan TXT record _dmarc berisi v=DMARC1; p=quarantine; rua=mailto:dmarc@domain-anda.com.",
      });
    } else if (params.emailAuthPosture.dmarc.policy === "none") {
      findings.push({
        id: "email-auth-dmarc-none",
        title: "Kebijakan DMARC Masih Dalam Mode Pemantauan (p=none)",
        category: "email_auth",
        severity: "Low",
        summary: params.emailAuthPosture.dmarc.note,
        technicalDetail: params.emailAuthPosture.dmarc.record ?? "p=none",
        evidence: params.emailAuthPosture.dmarc.record ?? "p=none",
        remediation:
          "Tingkatkan kebijakan DMARC secara bertahap dari p=none ke p=quarantine lalu p=reject.",
      });
    }
  }

  const leakTechs = params.detectedTechnologies.filter((t) => t.exposureRisk === "Low");
  if (leakTechs.length > 0) {
    findings.push({
      id: "exposure-server-fingerprint",
      title: "Informasi Server / Teknologi Terekspos di Header HTTP",
      category: "exposure",
      severity: "Low",
      summary: "Header respons menampilkan nama atau versi software server yang mempermudah pemetaan celah.",
      technicalDetail: leakTechs
        .map((t) => `${t.sourceHeader}: ${t.rawValue}`)
        .join(" | "),
      evidence: leakTechs.map((t) => `${t.sourceHeader}=${t.rawValue}`).join(", "),
      remediation: "Nonaktifkan server_tokens (Nginx), ServerSignature (Apache), atau poweredByHeader: false (Next.js).",
    });
  }

  if (params.publicFiles.robotsTxt.found) {
    const hasSensitivePath = /\/(admin|backup|config|private|internal|staging)/i.test(
      params.publicFiles.robotsTxt.preview ?? "",
    );
    findings.push({
      id: "exposure-robots-txt",
      title: hasSensitivePath
        ? "File robots.txt Mencantumkan Path Sensitif"
        : "File robots.txt Terdeteksi",
      category: "exposure",
      severity: hasSensitivePath ? "Low" : "Info",
      summary: hasSensitivePath
        ? "Direktif Disallow di robots.txt terlihat merujuk direktori sensitif (mis. /admin atau /backup) yang dapat dibaca publik."
        : params.publicFiles.robotsTxt.summary,
      technicalDetail: params.publicFiles.robotsTxt.preview ?? params.publicFiles.robotsTxt.summary,
      evidence: `GET ${params.publicFiles.robotsTxt.checkedUrl} -> HTTP ${params.publicFiles.robotsTxt.httpStatus ?? "-"}`,
      remediation: hasSensitivePath
        ? "Pastikan direktori sensitif dilindungi autentikasi sisi server, bukan hanya disembunyikan lewat robots.txt."
        : "Tinjau berkala isi robots.txt agar tidak mengungkap jalur internal.",
    });
  }

  if (!params.publicFiles.securityTxt.found) {
    findings.push({
      id: "exposure-security-txt-missing",
      title: "File /.well-known/security.txt Belum Tersedia",
      category: "exposure",
      severity: "Info",
      summary: "Peneliti keamanan tidak memiliki kontak standar RFC 9116 untuk melaporkan celah secara bertanggung jawab.",
      technicalDetail: "Pemeriksaan pasif pada /.well-known/security.txt dan /security.txt tidak menemukan kebijakan pengungkapan kerentanan.",
      evidence: `Status HTTP terakhir: ${params.publicFiles.securityTxt.httpStatus ?? "tidak merespons"}`,
      remediation: "Tambahkan file /.well-known/security.txt berisi Contact dan Expires sesuai standar RFC 9116.",
    });
  } else {
    findings.push({
      id: "exposure-security-txt-found",
      title: "File security.txt Standar RFC 9116 Aktif",
      category: "exposure",
      severity: "Info",
      summary: "Situs menyediakan jalur kontak pelaporan keamanan yang jelas bagi peneliti.",
      technicalDetail: params.publicFiles.securityTxt.preview ?? params.publicFiles.securityTxt.summary,
      evidence: `GET ${params.publicFiles.securityTxt.checkedUrl} -> HTTP ${params.publicFiles.securityTxt.httpStatus ?? 200}`,
      remediation: "Pastikan tanggal Expires di security.txt selalu diperbarui sebelum kedaluwarsa.",
    });
  }

  const enriched = findings.map(enrichFindingWithStandards);
  enriched.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
  return enriched;
}

export async function runWebSecurityScan(
  rawInput: WebSecurityScanInput,
  deps: WebSecurityDependencies = {},
): Promise<WebSecurityScanReport> {
  const input = WebSecurityScanInputSchema.parse(rawInput);
  const fetchImpl = deps.fetchImpl ?? fetch;
  const timeoutMs = clampScanTimeoutMs(deps.timeoutMs);
  const dnsLookupImpl: DnsLookupFn =
    deps.dnsLookupImpl ?? ((h: string) => dns.lookup(h, { all: true }));
  const dnsTxtLookupImpl =
    deps.dnsTxtLookupImpl ?? ((h: string) => dns.resolveTxt(h));
  const dnsCaaLookupImpl =
    deps.dnsCaaLookupImpl ?? ((h: string) => dns.resolveCaa(h));
  const tlsInspectImpl =
    deps.tlsInspectImpl ??
    ((h: string, p: number) =>
      defaultInspectTls(h, p, Math.min(timeoutMs, 6_000), dnsLookupImpl));
  const urlscanApiKey = deps.urlscanApiKey ?? process.env.URLSCAN_API_KEY?.trim();

  const sourcesUsed = [
    "http_security_headers",
    "cookie_cors_auditor",
    "browser_isolation_cache_auditor",
    "passive_html_auditor",
  ];
  const sourcesSkipped: string[] = [];

  const { response: mainRes, finalUrl } = await fetchWithSsrfSafeRedirects(
    input.targetUrl,
    fetchImpl,
    dnsLookupImpl,
    timeoutMs,
  );

  const httpStatus = mainRes.status;
  const finalParsedUrl = new URL(finalUrl);
  const isHttps = finalParsedUrl.protocol === "https:";
  const responseHeaders = new Map<string, string>();
  mainRes.headers.forEach((value, key) => {
    responseHeaders.set(key.toLowerCase(), value);
  });

  // Safely stream up to 128 KB of HTML body for passive Mixed Content / SRI / Form inspection.
  const mainContentType = (responseHeaders.get("content-type") ?? "").toLowerCase();
  const shouldReadHtml =
    !mainContentType ||
    mainContentType.includes("text/html") ||
    mainContentType.includes("application/xhtml");
  let htmlAudit: HtmlSecurityAudit = {
    inspected: false,
    bytesRead: 0,
    mixedContentUrls: [],
    insecureFormActions: [],
    externalScriptsWithoutSri: [],
    unsafeBlankLinks: [],
    metaGenerator: null,
  };
  if (shouldReadHtml) {
    const { text: htmlBody, bytesRead } = await readBoundedResponseText(
      mainRes,
      MAX_HTML_INSPECT_BYTES,
    );
    htmlAudit = auditHtmlSecurity(htmlBody, bytesRead, finalParsedUrl);
  } else {
    void mainRes.body?.cancel?.();
  }

  const cspRawValue = responseHeaders.get("content-security-policy") ?? null;
  const headerOrder = [
    "strict-transport-security",
    "content-security-policy",
    "x-frame-options",
    "x-content-type-options",
    "referrer-policy",
    "permissions-policy",
  ];
  const headers: SecurityHeaderCheck[] = headerOrder.map((name) =>
    evaluateHeaderQuality(name, responseHeaders.get(name) ?? null, cspRawValue),
  );

  const rawSetCookieHeaders = extractSetCookieHeaders(mainRes.headers);
  const cookieAudit = auditCookies(rawSetCookieHeaders);
  const cookiePrefixFindings = evaluateCookiePrefixScope(rawSetCookieHeaders);
  const baseCorsAudit = auditCorsHeaders(responseHeaders);
  const cspDirectiveAudit = evaluateCspDirectives(cspRawValue);
  const deprecatedHeaders = evaluateDeprecatedHeaders(responseHeaders);
  const browserIsolation = auditBrowserIsolationAndCache(
    responseHeaders,
    cookieAudit.length > 0,
  );

  const informationLeakHeaders: string[] = [];
  for (const leakHeader of ["server", "x-powered-by", "x-aspnet-version"]) {
    const val = responseHeaders.get(leakHeader);
    if (val) {
      informationLeakHeaders.push(`${leakHeader}: ${val}`);
    }
  }

  const detectedTechnologies: DetectedTechnology[] = [];
  for (const spec of TECHNOLOGY_HEADERS) {
    const val = responseHeaders.get(spec.header);
    if (val) {
      detectedTechnologies.push({
        name: spec.label,
        sourceHeader: spec.header,
        rawValue: val,
        exposureRisk: spec.exposureRisk,
      });
    }
  }

  const tlsPromise: Promise<TlsInspectionResult> = isHttps
    ? tlsInspectImpl(
        finalParsedUrl.hostname,
        finalParsedUrl.port ? Number(finalParsedUrl.port) : 443,
      )
    : Promise.resolve({
        inspected: false,
        protocol: null,
        subjectCn: null,
        issuer: null,
        validFrom: null,
        validTo: null,
        daysRemaining: null,
        isExpired: false,
        authorized: false,
        validStatus: "no_https",
      });

  const httpToHttpsPromise = checkHttpToHttpsEnforcement(
    finalParsedUrl,
    fetchImpl,
    timeoutMs,
  );

  const robotsPromise = probePublicTextFile(
    finalParsedUrl.origin,
    ["/robots.txt"],
    fetchImpl,
    dnsLookupImpl,
    timeoutMs,
    (text) => /user-agent|disallow|allow|sitemap/i.test(text),
  );

  const securityTxtPromise = probePublicTextFile(
    finalParsedUrl.origin,
    ["/.well-known/security.txt", "/security.txt"],
    fetchImpl,
    dnsLookupImpl,
    timeoutMs,
    (text) => /contact\s*:/i.test(text),
  );

  const emailAuthPromise = auditEmailAuthPosture(
    finalParsedUrl.hostname,
    dnsTxtLookupImpl,
  );

  const caaPromise = auditDnsCaa(finalParsedUrl.hostname, dnsCaaLookupImpl);

  const urlscanPromise = queryUrlscanSearch(
    finalParsedUrl.hostname,
    fetchImpl,
    urlscanApiKey,
    Math.min(timeoutMs, 5_000),
  );

  const reflectedCorsPromise = probePassiveReflectedCors(
    finalUrl,
    fetchImpl,
    timeoutMs,
    baseCorsAudit,
  );

  const [
    tlsResult,
    httpToHttpsCheck,
    robotsTxt,
    securityTxt,
    emailAuthPosture,
    caaAudit,
    urlscan,
    corsAudit,
  ] = await Promise.all([
    tlsPromise,
    httpToHttpsPromise,
    robotsPromise,
    securityTxtPromise,
    emailAuthPromise,
    caaPromise,
    urlscanPromise,
    reflectedCorsPromise,
  ]);

  const tlsCipherAudit = evaluateTlsCipherStrength(
    tlsResult.protocol,
    tlsResult.cipherName,
  );

  if (isHttps) {
    if (!tlsResult.error) {
      sourcesUsed.push("node_tls_certificate_inspector");
    } else {
      sourcesSkipped.push(`tls_inspector (${tlsResult.error})`);
    }
  } else {
    sourcesSkipped.push("tls_inspector (target memakai HTTP tanpa TLS)");
  }

  sourcesUsed.push(
    "public_files_exposure_check",
    "dns_spf_dmarc_caa_audit",
    "owasp_passive_compliance_mapper",
  );

  if (!urlscan.error) {
    sourcesUsed.push("urlscan_io");
  } else {
    sourcesSkipped.push(`urlscan_io (${urlscan.error})`);
  }

  let score = 100;
  for (const check of headers) {
    if (check.status === "fail") score -= 14;
    if (check.status === "warn") score -= 6;
  }
  if (!isHttps) score -= 25;
  if (tlsResult.isExpired) score -= 30;
  if (tlsResult.authorized === false && !tlsResult.error && isHttps && !tlsResult.isExpired) {
    score -= 15;
  }
  if (tlsResult.protocol === "TLSv1" || tlsResult.protocol === "TLSv1.1") {
    score -= 20;
  } else if (tlsCipherAudit.strength === "weak") {
    score -= 8;
  }
  if (informationLeakHeaders.length > 0) score -= 5;
  if (deprecatedHeaders.length > 0) score -= 3;
  if (
    (corsAudit.reflectedArbitraryOrigin || corsAudit.allowsNullOrigin) &&
    corsAudit.allowCredentials
  ) {
    score -= 25;
  } else if (corsAudit.status === "fail") {
    score -= 12;
  }
  const insecureCookies = cookieAudit.filter((c) => c.status !== "pass");
  if (insecureCookies.length > 0) {
    score -= insecureCookies.some((c) => c.status === "fail") ? 8 : 4;
  }
  if (htmlAudit.mixedContentUrls.length > 0) score -= 10;
  if (htmlAudit.insecureFormActions.length > 0) score -= 10;
  if (browserIsolation.sensitiveCacheWarning) score -= 4;
  if (emailAuthPosture.spf.status === "fail") score -= 6;

  const categoryScores = buildCategoryScores({
    isHttps,
    tls: tlsResult,
    tlsCipherAudit,
    httpToHttpsCheck,
    headers,
    cspDirectiveAudit,
    deprecatedHeaders,
    cookieAudit,
    cookiePrefixFindings,
    corsAudit,
    browserIsolation,
    htmlAudit,
    emailAuthPosture,
  });

  const findings = buildFindings({
    isHttps,
    tls: tlsResult,
    tlsCipherAudit,
    headers,
    cspDirectiveAudit,
    deprecatedHeaders,
    detectedTechnologies,
    cookieAudit,
    cookiePrefixFindings,
    corsAudit,
    browserIsolation,
    htmlAudit,
    httpToHttpsCheck,
    emailAuthPosture,
    caaAudit,
    publicFiles: { robotsTxt, securityTxt },
  });

  // OWASP risk-based grade cap: a target with any active Critical finding cannot receive Grade A, B, or C.
  if (findings.some((f) => f.severity === "Critical")) {
    score = Math.min(score, 59);
  }
  score = Math.max(0, Math.min(100, score));

  const grade: WebSecurityScanReport["grade"] =
    score >= 90
      ? "A"
      : score >= 75
        ? "B"
        : score >= 60
          ? "C"
          : score >= 40
            ? "D"
            : "F";

  const owaspCompliance = buildOwaspComplianceSummary({
    isHttps,
    tlsExpired: tlsResult.isExpired,
    tlsAuthorized: tlsResult.authorized,
    tlsError: tlsResult.error,
    tlsProtocol: tlsResult.protocol,
    tlsCipherAudit,
    httpToHttpsCheck,
    headers,
    cspDirectiveAudit,
    deprecatedHeaders,
    corsAudit,
    browserIsolation,
    cookieAudit,
    cookiePrefixFindings,
    htmlAudit,
    emailAuthPosture,
    caaAudit,
    informationLeakHeaders,
  });

  const findingCounts: Record<FindingRiskLevel, number> = {
    Critical: 0,
    High: 0,
    Medium: 0,
    Low: 0,
    Info: 0,
  };
  for (const f of findings) {
    findingCounts[f.severity] += 1;
  }

  const emailAuthMissing: string[] = [];
  if (emailAuthPosture.domainChecked) {
    if (!emailAuthPosture.spf.present) emailAuthMissing.push("SPF");
    if (!emailAuthPosture.dmarc.present) emailAuthMissing.push("DMARC");
  }

  const fixSnippets = generateWebRemediationSnippets({
    hostname: finalParsedUrl.hostname,
    isHttps,
    httpPort80NotEnforced: httpToHttpsCheck.status === "not_enforced",
    headers,
    informationLeakHeaders,
    tlsExpired: tlsResult.isExpired,
    tlsWeakProtocol:
      tlsResult.protocol === "TLSv1" || tlsResult.protocol === "TLSv1.1",
    tlsWeakCipher: tlsCipherAudit.strength === "weak",
    hasDeprecatedXssHeader: deprecatedHeaders.some(
      (item) => item.header === "x-xss-protection",
    ),
    insecureCookieCount: insecureCookies.length,
    corsStatus: corsAudit.status,
    emailAuthMissing,
    hasHtmlMixedContent:
      htmlAudit.mixedContentUrls.length > 0 || htmlAudit.insecureFormActions.length > 0,
    sensitiveCacheWarning: browserIsolation.sensitiveCacheWarning,
    missingCrossOriginIsolation: !browserIsolation.coop && !browserIsolation.corp,
  });

  return {
    targetUrl: input.targetUrl,
    finalUrl,
    isHttps,
    httpStatus,
    securityScore: score,
    grade,
    categoryScores,
    headers,
    informationLeakHeaders,
    detectedTechnologies,
    cookieAudit,
    cookiePrefixFindings,
    corsAudit,
    browserIsolation,
    htmlAudit,
    httpToHttpsCheck,
    emailAuthPosture,
    caaAudit,
    publicFiles: {
      robotsTxt,
      securityTxt,
    },
    findings,
    findingCounts,
    fixSnippets,
    tls: tlsResult,
    tlsCipherAudit,
    cspDirectiveAudit,
    deprecatedHeaders,
    owaspCompliance,
    urlscan,
    sourcesUsed,
    sourcesSkipped,
    scannedAt: new Date().toISOString(),
  };
}
