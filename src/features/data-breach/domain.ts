import { domainToASCII } from "node:url";
import { parse } from "tldts";

/**
 * A SOC Analyst searches only the institution's own domains (`BREACH_DOMAINS`) and their subdomains. An
 * Admin SOC may search any organisation's domain without editing the environment; the audit log marks
 * those searches as unlisted.
 */

const HOSTNAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

const bare = (value: string) => value.trim().toLowerCase().replace(/\.+$/, "");

/** The comma-separated `BREACH_DOMAINS` value as a clean, unique list. */
export function parseAllowedDomains(raw: string | undefined): string[] {
  return [...new Set((raw ?? "").split(",").map(bare).filter(Boolean))];
}

/** A typed domain or URL reduced to its lowercase ASCII hostname, or null when it is not a public hostname. */
export function normalizeDomainInput(input: string): string | null {
  const value = input.trim();
  if (!value || value.includes("*")) return null;
  let url: URL;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`); } catch { return null; }
  if (url.username || url.password) return null;
  const host = bare(url.hostname);
  if (!host || host.startsWith("[") || host.includes(":") || IPV4.test(host) || !host.includes(".")) return null;
  const ascii = domainToASCII(host);
  return ascii && HOSTNAME.test(ascii) ? ascii : null;
}

/** An organisation's domain (or a subdomain of one), not a bare public suffix such as go.id or co.id. */
export function isOrganisationDomain(domain: string): boolean {
  return !!parse(domain).domain;
}

/** True when the domain is an allowed domain or one of its subdomains. */
export function isAllowedDomain(domain: string, allowed: string[]): boolean {
  return allowed.some(entry => domain === entry || domain.endsWith(`.${entry}`));
}
