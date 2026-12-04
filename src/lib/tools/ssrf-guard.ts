import dns from "node:dns/promises";
import net from "node:net";
import {
  isPrivateOrReservedIpv4,
  isPrivateOrReservedIpv6,
} from "@/lib/ai/hybrid-router";

export const MAX_WEB_SCAN_TIMEOUT_MS = 8_000;
const MIN_WEB_SCAN_TIMEOUT_MS = 1_000;
const DNS_LOOKUP_TIMEOUT_MS = 4_000;

export type DnsLookupFn = (hostname: string) => Promise<Array<{ address: string }>>;

const RESERVED_HOST_SUFFIXES = [
  "localhost",
  "local",
  "internal",
  "corp",
  "lan",
  "intranet",
  "home.arpa",
] as const;

const BLOCKED_NON_WEB_PORTS = new Set([
  21, 22, 23, 25, 53, 110, 143, 445, 1433, 1521, 3306, 3389, 5432, 5900, 6379,
  9200, 11211, 27017,
]);

export function clampScanTimeoutMs(requestedMs?: number): number {
  if (typeof requestedMs !== "number" || !Number.isFinite(requestedMs)) {
    return MAX_WEB_SCAN_TIMEOUT_MS;
  }
  return Math.max(
    MIN_WEB_SCAN_TIMEOUT_MS,
    Math.min(MAX_WEB_SCAN_TIMEOUT_MS, Math.floor(requestedMs)),
  );
}

function parseHexPairToIpv4(hiHex: string, loHex: string): string | null {
  const hi = Number.parseInt(hiHex, 16);
  const lo = Number.parseInt(loHex, 16);
  if (Number.isNaN(hi) || Number.isNaN(lo)) return null;
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

function extractEmbeddedIpv4FromIpv6(ip: string): string | null {
  const lower = ip.toLowerCase();

  // Dotted IPv4-mapped / IPv4-compatible / NAT64 IPv6:
  // e.g. ::ffff:127.0.0.1, 0000:0000:0000:0000:0000:ffff:169.254.169.254, ::127.0.0.1, 64:ff9b::127.0.0.1
  const dottedMatch = lower.match(
    /^(?:::ffff:|(?:0{1,4}:){5}ffff:|::|64:ff9b::)(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/,
  );
  if (dottedMatch?.[1]) {
    return dottedMatch[1];
  }

  // Hex IPv4-mapped / NAT64 IPv6 normalized by WHATWG URL parser:
  // e.g. ::ffff:7f00:1, 0:0:0:0:0:ffff:a9fe:a9fe, 64:ff9b::7f00:1
  const hexMatch = lower.match(
    /^(?:::ffff:|(?:0{1,4}:){5}ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/,
  );
  if (hexMatch?.[1] && hexMatch[2]) {
    return parseHexPairToIpv4(hexMatch[1], hexMatch[2]);
  }

  return null;
}

export function stripHostBrackets(hostname: string): string {
  const trimmed = hostname.trim().toLowerCase().replace(/\.+$/, "");
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function isExtraReservedIpv4(ip: string): boolean {
  if (!net.isIPv4(ip)) return false;
  const parts = ip.split(".").map(Number);
  const a = parts[0] ?? -1;
  const b = parts[1] ?? -1;

  // 198.18.0.0/15 (Benchmarking), 224.0.0.0/4 (Multicast), 240.0.0.0/4 & 255.255.255.255
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

export function isBlockedIpAddress(rawIp: string): boolean {
  const ip = stripHostBrackets(rawIp);
  if (!ip) return true;

  if (
    isPrivateOrReservedIpv4(ip) ||
    isPrivateOrReservedIpv6(ip) ||
    isExtraReservedIpv4(ip)
  ) {
    return true;
  }

  const embeddedIpv4 = extractEmbeddedIpv4FromIpv6(ip);
  if (
    embeddedIpv4 &&
    (isPrivateOrReservedIpv4(embeddedIpv4) || isExtraReservedIpv4(embeddedIpv4))
  ) {
    return true;
  }

  // Multicast IPv6 (ff00::/8)
  if (net.isIPv6(ip) && ip.startsWith("ff")) {
    return true;
  }

  return false;
}

function getConfiguredInternalDomains(): string[] {
  return (process.env.INTERNAL_DOMAINS ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase().replace(/^\.+|\.+$/g, ""))
    .filter(Boolean);
}

export function isReservedHostname(
  rawHostname: string,
  extraInternalDomains: string[] = [],
): boolean {
  const host = stripHostBrackets(rawHostname);
  if (!host) return true;

  if (host === "localhost" || host === "metadata.google.internal") {
    return true;
  }

  for (const suffix of RESERVED_HOST_SUFFIXES) {
    if (host === suffix || host.endsWith(`.${suffix}`)) {
      return true;
    }
  }

  for (const domain of extraInternalDomains) {
    const clean = domain.trim().toLowerCase().replace(/^\.+|\.+$/g, "");
    if (!clean) continue;
    if (host === clean || host.endsWith(`.${clean}`)) {
      return true;
    }
  }

  return false;
}

export function sanitizeControlChars(input: string, maxLength = 8_000): string {
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLength);
}

async function lookupWithTimeout(
  host: string,
  lookup: DnsLookupFn,
): Promise<Array<{ address: string }>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      lookup(host),
      new Promise<Array<{ address: string }>>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`Timeout resolusi DNS (> ${DNS_LOOKUP_TIMEOUT_MS}ms).`)),
          DNS_LOOKUP_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function assertSafePublicHost(
  rawHostname: string,
  dnsLookupImpl?: DnsLookupFn,
  extraInternalDomains: string[] = getConfiguredInternalDomains(),
): Promise<string[]> {
  const host = stripHostBrackets(rawHostname);
  if (!host) {
    throw new Error("SSRF Guard: hostname target kosong atau tidak valid.");
  }

  if (isReservedHostname(host, extraInternalDomains)) {
    throw new Error(
      `SSRF Guard: target host '${host}' diblokir karena termasuk jaringan privat atau internal.`,
    );
  }

  const ipVersion = net.isIP(host);
  if (ipVersion !== 0) {
    if (isBlockedIpAddress(host)) {
      throw new Error(
        `SSRF Guard: alamat IP '${host}' diblokir karena termasuk IP privat, loopback, atau metadata cloud.`,
      );
    }
    return [host];
  }

  const lookup =
    dnsLookupImpl ?? ((h: string) => dns.lookup(h, { all: true }));

  let records: Array<{ address: string }>;
  try {
    records = await lookupWithTimeout(host, lookup);
  } catch (err) {
    throw new Error(
      `Gagal meresolve DNS untuk '${host}': ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (!records || records.length === 0) {
    throw new Error(`DNS untuk host '${host}' tidak mengembalikan alamat IP publik.`);
  }

  const resolvedIps: string[] = [];
  for (const record of records) {
    if (isBlockedIpAddress(record.address)) {
      throw new Error(
        `SSRF Guard: host '${host}' meresolve ke alamat IP privat/metadata (${record.address}).`,
      );
    }
    resolvedIps.push(record.address);
  }

  return Array.from(new Set(resolvedIps));
}

export function assertSafePublicPort(rawPort: string): void {
  if (!rawPort) return;
  const portNum = Number(rawPort);
  if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
    throw new Error(`SSRF Guard: nomor port '${rawPort}' tidak valid.`);
  }
  if (BLOCKED_NON_WEB_PORTS.has(portNum)) {
    throw new Error(
      `SSRF Guard: port non-web (${portNum}) diblokir dari pemindaian HTTP pasif.`,
    );
  }
}

export function normalizeWebTargetUrl(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  const cleaned = sanitizeControlChars(raw, 2048);
  if (!cleaned || cleaned.includes(" ")) return cleaned;

  // Preserve explicit URI schemes such as http://, https://, ftp://, javascript:, data:, file:
  if (
    /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(cleaned) ||
    /^(?:javascript|data|file|vbscript|blob|about|mailto):/i.test(cleaned)
  ) {
    return cleaned;
  }

  // Bare domain or host:port (e.g., "example.com" or "example.com:8443/app")
  return `https://${cleaned}`;
}

export async function assertSafePublicUrl(
  rawUrl: string,
  dnsLookupImpl?: DnsLookupFn,
  extraInternalDomains?: string[],
): Promise<URL> {
  const sanitized = sanitizeControlChars(rawUrl, 2048);
  let parsed: URL;
  try {
    parsed = new URL(sanitized);
  } catch {
    throw new Error("Format URL tidak valid. Gunakan protokol http:// atau https://.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("SSRF Guard: hanya protokol http:// dan https:// yang diizinkan.");
  }

  if (parsed.username || parsed.password) {
    throw new Error(
      "SSRF Guard: kredensial tertanam (user:pass@) pada URL ditolak demi keamanan.",
    );
  }

  assertSafePublicPort(parsed.port);
  await assertSafePublicHost(parsed.hostname, dnsLookupImpl, extraInternalDomains);
  return parsed;
}
