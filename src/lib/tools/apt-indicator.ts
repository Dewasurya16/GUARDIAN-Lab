import { isIP } from "node:net";
import { domainToASCII } from "node:url";
import type { IndicatorKind } from "@/features/apt-hunting/types";

export interface NormalizedIndicator {
  kind: IndicatorKind; value: string; host: string; withoutScheme?: string;
  schemeKnown?: boolean; sensitiveUrl?: boolean;
}
export function refang(value: string): string {
  return value.trim().replace(/\[\.\]|\(\.\)/g, ".").replace(/^hxxps:/i, "https:").replace(/^hxxp:/i, "http:");
}
export function normalizeIndicator(raw: string): NormalizedIndicator | null {
  const value = refang(raw);
  if (!value || value.length > 2048 || /[\s\\\x00-\x1f\x7f]/.test(value)) return null;
  if (/^[a-f\d]{32}$|^[a-f\d]{40}$|^[a-f\d]{64}$/i.test(value)) {
    return { kind: "hash", value: value.toLowerCase(), host: "" };
  }
  const ip = value.replace(/^\[|\]$/g, "");
  if (isIP(ip)) {
    const canonical = isIP(ip) === 6 ? new URL(`http://[${ip}]/`).hostname.slice(1, -1) : ip;
    return { kind: "ip", value: canonical, host: canonical };
  }
  const schemeKnown = /^https?:\/\//i.test(value);
  const isUrl = schemeKnown || value.includes("/") || value.includes("?");
  try {
    const url = new URL(schemeKnown ? value : `https://${value}`);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    const rawHost = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
    const host = (isIP(rawHost) ? rawHost : domainToASCII(rawHost)).toLowerCase();
    if (!isIP(host) && (host.length > 253 || !/^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/.test(host))) return null;
    // Reject lossy parser rewrites instead of turning distinct paths into an exact match.
    const suffix = value.replace(/^https?:\/\//i, "").replace(/^[^/?#]*/, "");
    if (/(?:^|\/)(?:\.|%2e){1,2}(?:\/|$|[?#])/i.test(suffix)) return null;
    if (!isUrl && (url.port || url.hash)) return null;
    const authority = (isIP(host) === 6 ? `[${host}]` : host) + (url.port ? `:${url.port}` : "");
    const unknownPort = !schemeKnown ? value.split(/[/?#]/)[0]?.match(/:(\d+)$/)?.[1] : undefined;
    const schemeFreeAuthority = !schemeKnown && unknownPort ? (isIP(host) === 6 ? `[${host}]` : host) + `:${Number(unknownPort)}` : authority;
    const withoutScheme = schemeFreeAuthority + (suffix.startsWith("/") ? suffix.split("#")[0] : "/" + suffix.split("#")[0]);
    return isUrl
      ? { kind: "url", host, withoutScheme, schemeKnown,
          value: schemeKnown ? `${url.protocol}//${withoutScheme}` : withoutScheme,
          sensitiveUrl: !!url.search || !!url.hash }
      : { kind: isIP(host) ? "ip" : "domain", host, value: host };
  } catch { return null; }
}

/** Conservative outbound policy; includes mapped IPv4, multicast and documentation ranges. */
export function isReservedHost(host: string): boolean {
  if (isIP(host) === 4) {
    const [a = 0, b = 0, c = 0] = host.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && (b === 168 || b === 0 || (b === 2)))
      || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100)))
      || (a === 203 && b === 0 && c === 113);
  }
  if (isIP(host) === 6) {
    // Only global unicast; disallow IPv4 embedding, documentation and transition ranges.
    return !/^[23][\da-f]{3}:/i.test(host) || /^2002:|^2001:db8:|^2001:0:|^2001::/i.test(host);
  }
  return host === "localhost" || /(?:^|\.)(?:local|internal|corp|lan|intranet|home\.arpa)$/.test(host);
}
