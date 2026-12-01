import dns from "node:dns/promises";
import tls from "node:tls";
import { z } from "zod";
import {
  isPrivateOrReservedIpv4,
  isPrivateOrReservedIpv6,
} from "@/lib/ai/hybrid-router";

export const WebSecurityScanInputSchema = z.object({
  targetUrl: z
    .string()
    .trim()
    .url("URL target harus valid (http:// atau https://).")
    .refine(
      (url) => url.startsWith("http://") || url.startsWith("https://"),
      "Hanya protokol http:// atau https:// yang diizinkan.",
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
}

export interface TlsInspectionResult {
  inspected: boolean;
  protocol: string | null;
  subjectCn: string | null;
  issuer: string | null;
  validTo: string | null;
  daysRemaining: number | null;
  isExpired: boolean;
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
  httpStatus: number | null;
  securityScore: number;
  grade: "A" | "B" | "C" | "D" | "F";
  headers: SecurityHeaderCheck[];
  informationLeakHeaders: string[];
  tls: TlsInspectionResult;
  urlscan: UrlscanIntel;
  sourcesUsed: string[];
  sourcesSkipped: string[];
}

export interface WebSecurityDependencies {
  fetchImpl?: typeof fetch;
  dnsLookupImpl?: (hostname: string) => Promise<Array<{ address: string }>>;
  tlsInspectImpl?: (host: string, port: number) => Promise<TlsInspectionResult>;
  urlscanApiKey?: string;
  timeoutMs?: number;
}

const REQUIRED_HEADERS: Array<{
  name: string;
  severity: "fail" | "warn";
  recommendation: string;
}> = [
  {
    name: "strict-transport-security",
    severity: "fail",
    recommendation:
      "Aktifkan HSTS (Strict-Transport-Security: max-age=31536000; includeSubDomains).",
  },
  {
    name: "content-security-policy",
    severity: "fail",
    recommendation:
      "Terapkan Content-Security-Policy (CSP) ketat untuk memitigasi XSS dan script injection.",
  },
  {
    name: "x-frame-options",
    severity: "fail",
    recommendation:
      "Tambahkan X-Frame-Options: DENY atau frame-ancestors pada CSP untuk mencegah clickjacking.",
  },
  {
    name: "x-content-type-options",
    severity: "fail",
    recommendation: "Tambahkan X-Content-Type-Options: nosniff.",
  },
  {
    name: "referrer-policy",
    severity: "warn",
    recommendation:
      "Atur Referrer-Policy: strict-origin-when-cross-origin untuk mencegah kebocoran URL sensitif.",
  },
  {
    name: "permissions-policy",
    severity: "warn",
    recommendation:
      "Batasi API browser (camera, microphone, geolocation) menggunakan Permissions-Policy.",
  },
];

async function assertPublicHost(
  hostname: string,
  dnsLookupImpl: (h: string) => Promise<Array<{ address: string }>>,
): Promise<void> {
  const lower = hostname.toLowerCase();
  if (
    lower === "localhost" ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal") ||
    isPrivateOrReservedIpv4(lower) ||
    isPrivateOrReservedIpv6(lower)
  ) {
    throw new Error(
      `SSRF Guard: target host '${hostname}' diblokir karena termasuk jaringan privat/internal.`,
    );
  }

  const records = await dnsLookupImpl(hostname);
  for (const record of records) {
    if (
      isPrivateOrReservedIpv4(record.address) ||
      isPrivateOrReservedIpv6(record.address)
    ) {
      throw new Error(
        `SSRF Guard: host '${hostname}' meresolve ke IP privat/reserved (${record.address}).`,
      );
    }
  }
}

async function defaultInspectTls(
  host: string,
  port: number,
  timeoutMs = 8_000,
): Promise<TlsInspectionResult> {
  return new Promise((resolve) => {
    const socket = tls.connect(
      {
        host,
        port,
        servername: host,
        rejectUnauthorized: false,
      },
      () => {
        try {
          const cert = socket.getPeerCertificate();
          const protocol = socket.getProtocol();
          socket.end();

          if (!cert || Object.keys(cert).length === 0) {
            resolve({
              inspected: true,
              protocol,
              subjectCn: null,
              issuer: null,
              validTo: null,
              daysRemaining: null,
              isExpired: false,
              error: "Sertifikat TLS tidak ditemukan.",
            });
            return;
          }

          const validToDate = cert.valid_to ? new Date(cert.valid_to) : null;
          const daysRemaining = validToDate
            ? Math.floor((validToDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
            : null;

          resolve({
            inspected: true,
            protocol,
            subjectCn:
              typeof cert.subject?.CN === "string" ? cert.subject.CN : null,
            issuer:
              typeof cert.issuer?.O === "string"
                ? cert.issuer.O
                : typeof cert.issuer?.CN === "string"
                  ? cert.issuer.CN
                  : null,
            validTo: validToDate ? validToDate.toISOString() : null,
            daysRemaining,
            isExpired: daysRemaining !== null ? daysRemaining < 0 : false,
          });
        } catch (err) {
          socket.destroy();
          resolve({
            inspected: true,
            protocol: null,
            subjectCn: null,
            issuer: null,
            validTo: null,
            daysRemaining: null,
            isExpired: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      },
    );

    socket.setTimeout(timeoutMs, () => {
      socket.destroy();
      resolve({
        inspected: true,
        protocol: null,
        subjectCn: null,
        issuer: null,
        validTo: null,
        daysRemaining: null,
        isExpired: false,
        error: "TLS handshake timeout.",
      });
    });

    socket.on("error", (err) => {
      resolve({
        inspected: true,
        protocol: null,
        subjectCn: null,
        issuer: null,
        validTo: null,
        daysRemaining: null,
        isExpired: false,
        error: err.message,
      });
    });
  });
}

async function queryUrlscanSearch(
  hostname: string,
  fetchImpl: typeof fetch,
  apiKey: string | undefined,
  timeoutMs: number,
): Promise<UrlscanIntel> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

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

export async function runWebSecurityScan(
  rawInput: WebSecurityScanInput,
  deps: WebSecurityDependencies = {},
): Promise<WebSecurityScanReport> {
  const input = WebSecurityScanInputSchema.parse(rawInput);
  const parsedUrl = new URL(input.targetUrl);
  const fetchImpl = deps.fetchImpl ?? fetch;
  const timeoutMs = deps.timeoutMs ?? 12_000;
  const dnsLookupImpl =
    deps.dnsLookupImpl ?? ((h: string) => dns.lookup(h, { all: true }));
  const tlsInspectImpl =
    deps.tlsInspectImpl ??
    ((h: string, p: number) => defaultInspectTls(h, p, Math.min(timeoutMs, 8_000)));
  const urlscanApiKey = deps.urlscanApiKey ?? process.env.URLSCAN_API_KEY?.trim();

  await assertPublicHost(parsedUrl.hostname, dnsLookupImpl);

  const sourcesUsed = ["http_security_headers"];
  const sourcesSkipped: string[] = [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let httpStatus: number | null = null;
  let finalUrl = input.targetUrl;
  const responseHeaders = new Map<string, string>();

  try {
    const res = await fetchImpl(input.targetUrl, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
    });
    httpStatus = res.status;
    finalUrl = res.url || input.targetUrl;
    res.headers.forEach((value, key) => {
      responseHeaders.set(key.toLowerCase(), value);
    });
  } finally {
    clearTimeout(timer);
  }

  const headers: SecurityHeaderCheck[] = REQUIRED_HEADERS.map((item) => {
    const value = responseHeaders.get(item.name) ?? null;
    return {
      header: item.name,
      present: Boolean(value),
      value,
      status: value ? "pass" : item.severity,
      recommendation: item.recommendation,
    };
  });

  const informationLeakHeaders: string[] = [];
  for (const leakHeader of ["server", "x-powered-by", "x-aspnet-version"]) {
    const val = responseHeaders.get(leakHeader);
    if (val) {
      informationLeakHeaders.push(`${leakHeader}: ${val}`);
    }
  }

  let tlsResult: TlsInspectionResult = {
    inspected: false,
    protocol: null,
    subjectCn: null,
    issuer: null,
    validTo: null,
    daysRemaining: null,
    isExpired: false,
  };

  if (parsedUrl.protocol === "https:") {
    const port = parsedUrl.port ? Number(parsedUrl.port) : 443;
    tlsResult = await tlsInspectImpl(parsedUrl.hostname, port);
    if (!tlsResult.error) {
      sourcesUsed.push("node_tls_certificate_inspector");
    } else {
      sourcesSkipped.push(`tls_inspector (${tlsResult.error})`);
    }
  } else {
    sourcesSkipped.push("tls_inspector (target memakai HTTP tanpa TLS)");
  }

  const urlscan = await queryUrlscanSearch(
    parsedUrl.hostname,
    fetchImpl,
    urlscanApiKey,
    timeoutMs,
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
  if (parsedUrl.protocol !== "https:") score -= 25;
  if (tlsResult.isExpired) score -= 30;
  if (tlsResult.protocol === "TLSv1" || tlsResult.protocol === "TLSv1.1") {
    score -= 20;
  }
  if (informationLeakHeaders.length > 0) score -= 5;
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

  return {
    targetUrl: input.targetUrl,
    finalUrl,
    httpStatus,
    securityScore: score,
    grade,
    headers,
    informationLeakHeaders,
    tls: tlsResult,
    urlscan,
    sourcesUsed,
    sourcesSkipped,
  };
}
