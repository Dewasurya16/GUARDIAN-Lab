import crypto from "node:crypto";
import dns from "node:dns/promises";
import { z } from "zod";
import { findPhoneNumbersInText, parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/max";
import type { EvidenceLevel, IdentityNode, IdentityReport, IdentitySource, PublishedContact } from "@/features/identity-osint/types";
import { addObservation } from "@/features/identity-osint/graph-evidence";
import { getDomain } from "tldts";
import { canonicalAccountUrl } from "./identity-merge";
import { publicLink } from "./username-engine";
import { fetchWithRetry } from "@/lib/http/network-retry";

type MxRecord = { exchange: string; priority: number };
/** DNS failures that mean the resolver could not be asked, not that the domain has no MX record. */
const DNS_UNREACHABLE = new Set(["ECONNREFUSED", "ECONNRESET", "ETIMEOUT", "ETIMEDOUT", "ESERVFAIL", "EREFUSED", "EAI_AGAIN"]);

/** Public resolvers (`DNS_FALLBACK_SERVERS`, default Cloudflare and Google) for when the system resolver is unreachable. */
async function publicResolveMx(domain: string): Promise<MxRecord[]> {
  const resolver = new dns.Resolver({ timeout: 2000, tries: 2 });
  resolver.setServers((process.env.DNS_FALLBACK_SERVERS ?? "1.1.1.1,8.8.8.8").split(",").map(s => s.trim()).filter(Boolean));
  return resolver.resolveMx(domain);
}

/**
 * MX lookup through the system resolver, then public resolvers when the system resolver cannot be reached.
 * Measured on a Windows development machine (2026-12-06): Node's resolver used 127.0.0.1, where nothing listened,
 * so every MX check failed with ECONNREFUSED although the OS resolver worked. Only the email domain is sent.
 */
export async function resolveMxWithFallback(domain: string, resolvers: { system?: (domain: string) => Promise<MxRecord[]>; fallback?: (domain: string) => Promise<MxRecord[]> } = {}): Promise<MxRecord[]> {
  try {
    return await (resolvers.system ?? dns.resolveMx)(domain);
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    if (!DNS_UNREACHABLE.has(code)) throw error;
    return (resolvers.fallback ?? publicResolveMx)(domain);
  }
}

export interface ContactLookupOptions {
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  resolveMx?: (domain: string) => Promise<{ exchange: string; priority: number }[]>;
  gravatarApiKey?: string;
  internalDomains?: string[];
  defaultCountry?: CountryCode;
  now?: number;
}

/** Raw self-published profile text from a provider, e.g. a public email field or a bio. */
export interface ContactText { field: string; text: string | null | undefined }
export interface Expansion { sources: IdentitySource[]; searches: { label: string; url: string }[] }

/** Contacts kept per profile; expansion budgets live in identity-pivot.ts (EXPANSION_LIMITS). */
export const PIVOT_LIMITS = { contactsPerProfile: 5 } as const;
const DEFAULT_COUNTRY: CountryCode = "ID";
export const shortHash = (value: string) => crypto.createHash("sha256").update(value).digest("hex").slice(0, 12);
const emailSchema = z.string().email().max(254);

export function isInternalEmailDomain(domain: string, internalDomains: string[] = []): boolean {
  const internal = ["localhost", "local", "internal", "corp", "lan", ...internalDomains].map(v => v.trim().toLowerCase()).filter(Boolean);
  return !domain.includes(".") || internal.some(v => domain === v || domain.endsWith("." + v));
}

const typeLabels: Record<string, string> = {
  MOBILE: "Seluler", FIXED_LINE: "Telepon tetap", FIXED_LINE_OR_MOBILE: "Tetap atau seluler", VOIP: "VoIP", TOLL_FREE: "Bebas pulsa",
  PREMIUM_RATE: "Tarif premium", SHARED_COST: "Biaya bersama", PERSONAL_NUMBER: "Nomor personal", PAGER: "Pager", UAN: "Nomor korporat (UAN)", VOICEMAIL: "Voicemail",
};

export interface PhoneMetadata { e164: string; international: string; national: string; country?: string; countryName?: string; type?: string; typeLabel: string }

export function phoneMetadata(raw: string, defaultCountry: CountryCode = DEFAULT_COUNTRY): PhoneMetadata | null {
  const parsed = parsePhoneNumberFromString(raw, defaultCountry);
  if (!parsed?.isValid()) return null;
  const country = parsed.country;
  let countryName: string | undefined;
  try { countryName = country ? new Intl.DisplayNames(["id"], { type: "region" }).of(country) : undefined; } catch { countryName = country; }
  const type = parsed.getType();
  return { e164: parsed.number, international: parsed.formatInternational(), national: parsed.formatNational(), country, countryName, type, typeLabel: type ? typeLabels[type] ?? type : "Jenis tidak diketahui" };
}

export function phoneDetail(meta: PhoneMetadata): string {
  return `${meta.international} · ${meta.countryName ?? "Negara tidak diketahui"}${meta.country ? ` (${meta.country})` : ""} · ${meta.typeLabel}. Metadata dihitung offline dari rencana penomoran (libphonenumber); operator, pemilik dan status aktif tidak dapat dipastikan karena nomor dapat dipindah operator.`;
}

const htmlText = (value: string) => value.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&#64;|&commat;/gi, "@").replace(/&(?:nbsp|#160);/gi, " ").replace(/&[a-z#0-9]+;/gi, " ");

/**
 * Extract contacts that an account published about itself. Only literal emails and
 * numbers that pass the numbering plan are kept; nothing is guessed from the handle.
 */
export function extractPublishedContacts(entries: ContactText[], sourceUrl: string, options: { internalDomains?: string[]; defaultCountry?: CountryCode; limit?: number } = {}): PublishedContact[] {
  const contacts = new Map<string, PublishedContact>();
  for (const entry of entries) {
    if (!entry.text) continue;
    const text = htmlText(entry.text.slice(0, 5000));
    for (const match of text.match(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu) ?? []) {
      const email = match.toLowerCase().replace(/\.+$/, "");
      const domain = email.split("@")[1]!;
      if (!emailSchema.safeParse(email).success || isInternalEmailDomain(domain, options.internalDomains) || /(?:^|\.)noreply\.github\.com$/.test(domain) || /^(?:no-?reply|donotreply)@/.test(email)) continue;
      contacts.set(`email:${email}`, { kind: "email", value: email, field: entry.field, sourceUrl });
    }
    for (const found of findPhoneNumbersInText(text, options.defaultCountry ?? DEFAULT_COUNTRY)) {
      if (!found.number.isValid() || found.number.nationalNumber.length < 7) continue;
      contacts.set(`phone:${found.number.number}`, { kind: "phone", value: found.number.number, field: entry.field, sourceUrl });
    }
  }
  return [...contacts.values()].slice(0, options.limit ?? PIVOT_LIMITS.contactsPerProfile);
}

const safeDecode = (value: string) => { try { return decodeURIComponent(value); } catch { return value; } };

/**
 * Contacts on an arbitrary profile page: mailto/tel links, emails in visible text, and
 * numbers only next to a contact keyword. Emails of the site itself (support@site) are
 * dropped, and a page listing many contacts is treated as a directory, not one profile.
 */
export function extractContactsFromHtml(html: string, pageUrl: string, options: { internalDomains?: string[]; defaultCountry?: CountryCode } = {}): PublishedContact[] {
  const body = html.slice(0, 1_000_000);
  const host = new URL(pageUrl).hostname;
  const site = getDomain(host) ?? host;
  const entries: ContactText[] = [];
  // Site chrome (head, footer, nav…) carries the site's own contacts, e.g. a company phone in every page footer:
  // drop it before reading links as well as text, so only the profile content counts.
  const content = body.replace(/<(head|script|style|noscript|svg|footer|nav)\b[^>]*>[\s\S]*?<\/\1>/gi, " ");
  for (const m of content.matchAll(/href\s*=\s*["']mailto:([^"'?#]{3,254})/gi)) entries.push({ field: "tautan email di halaman profil", text: safeDecode(m[1]!) });
  for (const m of content.matchAll(/href\s*=\s*["']tel:([^"']{5,40})/gi)) entries.push({ field: "tautan telepon di halaman profil", text: safeDecode(m[1]!) });
  const visible = htmlText(content);
  for (const m of visible.match(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu) ?? []) entries.push({ field: "teks halaman profil", text: m });
  for (const m of visible.matchAll(/\b(?:whats\s?app|wa|hp|telp|telepon|phone|tel|call|contact|kontak|hubungi)\b\s*[:.]?\s*(\+?\d[\d\s().-]{6,18}\d)/gi)) entries.push({ field: "teks halaman profil", text: m[1]! });
  const contacts = extractPublishedContacts(entries, pageUrl, { ...options, limit: 50 })
    .filter(c => c.kind !== "email" || (getDomain(c.value.split("@")[1]!) ?? c.value.split("@")[1]) !== site);
  if (contacts.filter(c => c.kind === "email").length > 3 || contacts.filter(c => c.kind === "phone").length > 3) return [];
  return contacts.slice(0, PIVOT_LIMITS.contactsPerProfile);
}

/** The account handle in a profile URL, e.g. github.com/jane, mastodon.social/@jane, site/user/jane. */
export function handleFromProfileUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.search) return null;
    const parts = url.pathname.split("/").filter(Boolean).map(safeDecode);
    const first = parts[0] ?? "";
    const handle = first.startsWith("@") ? first.slice(1)
      : parts.length === 1 ? first
      : ["u", "user", "users", "profile", "profiles", "people", "member", "members", "author", "channel", "c"].includes(first.toLowerCase()) && parts.length === 2 ? parts[1]! : null;
    return handle && /^[\p{L}\p{N}_.-]{2,60}$/u.test(handle) ? handle : null;
  } catch { return null; }
}

export function addNode(report: IdentityReport, node: IdentityNode): string {
  if (!report.nodes.some(n => n.id === node.id)) report.nodes.push(node);
  return node.id;
}
export function addEdge(report: IdentityReport, from: string, to: string, label: string, evidence: EvidenceLevel, sourceUrl?: string, checkedAt?: string) {
  addObservation(report.edges, { from, to, label, evidence, sourceUrl, checkedAt });
}
/** Reuse an existing profile node for the same account URL so the three pivots meet in one graph. */
export function profileNode(report: IdentityReport, url: string, node: Omit<IdentityNode, "id" | "kind" | "url">): string {
  const key = canonicalAccountUrl(url);
  const existing = report.nodes.find(n => n.kind === "profile" && n.url && canonicalAccountUrl(n.url) === key);
  if (existing) return existing.id;
  return addNode(report, { ...node, id: `linked-${shortHash(key)}`, kind: "profile", url });
}

async function getJson(fetchImpl: typeof fetch, url: string, signal: AbortSignal, headers: Record<string, string> = {}): Promise<{ status: number; json?: unknown }> {
  // A reset connection is tried again within the same 8 s budget; an HTTP answer never is.
  const response = await fetchWithRetry(fetchImpl, url, { headers: { Accept: "application/json", "User-Agent": "GUARDIAN-Lab contact-review", ...headers }, redirect: "error", cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]) }, { attempts: 3, baseDelayMs: 200 });
  if (!response.ok) { await response.body?.cancel(); return { status: response.status }; }
  const text = await response.text();
  if (text.length > 500_000) throw new Error("Response too large");
  return { status: response.status, json: JSON.parse(text) };
}

const gravatarSchema = z.object({
  profile_url: z.string().url(), display_name: z.string().max(200).nullable().optional(),
  verified_accounts: z.array(z.object({ service_label: z.string().max(80).optional(), url: z.string().max(2048), is_hidden: z.boolean().optional() })).max(50).optional(),
});
const githubSearchSchema = z.object({ total_count: z.number().int().nonnegative(), items: z.array(z.object({ login: z.string().max(39), html_url: z.string().url() })).max(10) });

/** Look up public accounts linked to an email. `emailNodeId` is the node that represents the email. */
export async function expandEmail(report: IdentityReport, emailNodeId: string, email: string, options: ContactLookupOptions = {}): Promise<Expansion> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const signal = options.signal ?? AbortSignal.timeout(20000);
  const checkedAt = new Date(options.now ?? Date.now()).toISOString();
  const domain = email.split("@")[1]!;
  const sources: IdentitySource[] = [];

  const mx = (async () => {
    const domainId = addNode(report, { id: `domain-${shortHash(domain)}`, label: domain, kind: "domain", evidence: "metadata", source: "DNS MX", detail: `Domain email ${domain}.` });
    addEdge(report, emailNodeId, domainId, "domain email", "metadata");
    try {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const records = await Promise.race([(options.resolveMx ?? resolveMxWithFallback)(domain), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), 5000); })]).finally(() => clearTimeout(timer));
      const node = report.nodes.find(n => n.id === domainId)!;
      // RFC 7505 Null MX: a single record with an empty/"." exchange says the domain accepts no email at all.
      const nullMx = records.length === 1 && ["", "."].includes(records[0]!.exchange.trim());
      const hosts = [...records].sort((a, b) => a.priority - b.priority).slice(0, 3).map(r => r.exchange);
      node.detail = nullMx ? `Domain ${domain} tidak memiliki record MX yang dapat menerima email: domain memasang Null MX (RFC 7505), artinya menolak semua email.`
        : records.length ? `Domain ${domain} memiliki ${records.length} record MX (${hosts.join(", ")}), sehingga dapat menerima email. Ini tidak membuktikan mailbox tertentu ada.`
        : `Domain ${domain} tidak memiliki record MX.`;
      sources.push({ name: "DNS MX", status: records.length && !nullMx ? "ok" : "empty", message: nullMx ? "Domain email memasang Null MX (RFC 7505) dan tidak menerima email." : "Record MX domain email diperiksa; keberadaan mailbox tidak diuji." });
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
      const missing = ["ENOTFOUND", "ENODATA"].includes(code);
      // Node throws (ENODATA / ENOTFOUND) instead of returning []: record the answer on the node, which the trust score reads.
      if (missing) report.nodes.find(n => n.id === domainId)!.detail = code === "ENOTFOUND"
        ? `Domain ${domain} tidak ditemukan di DNS, sehingga tidak memiliki record MX.` : `Domain ${domain} tidak memiliki record MX.`;
      sources.push({ name: "DNS MX", status: missing ? "empty" : "unavailable", message: missing ? "Domain email tidak memiliki record MX." : "Record MX belum dapat diperiksa (DNS atau waktu habis)." });
    }
  })();

  const gravatar = (async () => {
    const hash = crypto.createHash("sha256").update(email).digest("hex");
    try {
      const result = await getJson(fetchImpl, `https://api.gravatar.com/v3/profiles/${hash}`, signal, options.gravatarApiKey ? { Authorization: `Bearer ${options.gravatarApiKey}` } : {});
      if (result.status === 404) { sources.push({ name: "Gravatar", status: "empty", message: "Tidak ada profil Gravatar publik untuk hash email ini." }); return; }
      if (result.status !== 200) { sources.push({ name: "Gravatar", status: "limited", message: "Gravatar membatasi permintaan; hasil belum lengkap." }); return; }
      const profile = gravatarSchema.parse(result.json);
      const profileUrl = publicLink(profile.profile_url);
      if (!profileUrl || new URL(profileUrl).hostname.replace(/^www\./, "") !== "gravatar.com") throw new Error("Unexpected profile URL");
      const gravatarId = profileNode(report, profileUrl, { label: profile.display_name?.trim().slice(0, 60) || "Gravatar", evidence: "published", source: "Gravatar", detail: "Profil Gravatar yang terdaftar untuk hash email ini. Pemilik email mendaftarkan profil ini, tetapi identitas orang di baliknya belum diverifikasi." });
      addEdge(report, emailNodeId, gravatarId, "hash email cocok dengan profil Gravatar", "published", profileUrl, checkedAt);
      let linked = 0;
      for (const account of profile.verified_accounts ?? []) {
        const url = account.is_hidden ? undefined : publicLink(account.url);
        if (!url || linked >= 10) continue;
        linked++;
        const id = profileNode(report, url, { label: account.service_label?.trim() || new URL(url).hostname, evidence: "published", source: "Gravatar (akun terverifikasi)", detail: "Akun yang ditautkan dan diverifikasi pemilik profil Gravatar. Ini klaim pemilik profil, bukan verifikasi identitas oleh analis." });
        addEdge(report, gravatarId, id, "akun ditautkan di Gravatar", "published", profileUrl, checkedAt);
      }
      sources.push({ name: "Gravatar", status: "ok", message: `Profil Gravatar ditemukan dengan ${linked} akun tertaut yang ditampilkan.` });
    } catch {
      sources.push({ name: "Gravatar", status: "unavailable", message: "Gravatar tidak dapat diperiksa (koneksi, waktu, atau format respons). Ini bukan hasil nihil." });
    }
  })();

  const github = (async () => {
    try {
      const result = await getJson(fetchImpl, `https://api.github.com/search/users?${new URLSearchParams({ q: `${email} in:email`, per_page: "3" })}`, signal);
      if ([403, 429].includes(result.status)) { sources.push({ name: "GitHub (email publik)", status: "limited", message: "Batas pencarian GitHub tanpa token tercapai; coba lagi beberapa menit lagi." }); return; }
      if (result.status !== 200) throw new Error("GitHub search failed");
      const found = githubSearchSchema.parse(result.json).items.filter(item => new URL(item.html_url).hostname === "github.com");
      for (const item of found) {
        const id = profileNode(report, item.html_url, { label: `GitHub · ${item.login}`, evidence: "published", source: "GitHub (email publik)", detail: "Akun GitHub yang mencantumkan email ini sebagai email publik profil." });
        addEdge(report, emailNodeId, id, "email publik profil GitHub", "published", item.html_url, checkedAt);
      }
      sources.push({ name: "GitHub (email publik)", status: found.length ? "ok" : "empty", message: `${found.length} akun GitHub mencantumkan email ini secara publik. Email privat/tersembunyi tidak dapat ditemukan.` });
    } catch {
      sources.push({ name: "GitHub (email publik)", status: "unavailable", message: "Pencarian GitHub tidak dapat diselesaikan (koneksi, waktu, atau format respons)." });
    }
  })();

  await Promise.all([mx, gravatar, github]);
  return { sources, searches: [
    { label: `Web publik: ${email}`, url: "https://www.google.com/search?q=" + encodeURIComponent(JSON.stringify(email)) },
    { label: `Kebocoran data: ${email}`, url: "https://haveibeenpwned.com/account/" + encodeURIComponent(email) },
  ] };
}

/** Offline numbering-plan metadata. No phone lookup service is called. */
export function expandPhone(report: IdentityReport, phoneNodeId: string, meta: PhoneMetadata, attachMetadataNode: boolean): Expansion {
  if (attachMetadataNode) {
    const id = addNode(report, { id: `phoneinfo-${shortHash(meta.e164)}`, label: `${meta.countryName ?? meta.country ?? "?"} · ${meta.typeLabel}`, kind: "phone_info", evidence: "metadata", source: "libphonenumber", detail: phoneDetail(meta) });
    addEdge(report, phoneNodeId, id, "metadata rencana penomoran (offline)", "metadata");
  }
  const digits = meta.e164.slice(1);
  return { sources: [{ name: "Metadata nomor", status: "ok", message: "Negara dan jenis nomor dihitung offline (libphonenumber). Tidak ada layanan pencarian nomor yang dipanggil; pemilik nomor tidak dapat ditentukan." }], searches: [
    { label: `Web publik: ${meta.e164}`, url: "https://www.google.com/search?q=" + encodeURIComponent(`"${meta.e164}" OR "${meta.national}"`) },
    { label: `WhatsApp: ${meta.e164}`, url: `https://wa.me/${digits}` },
  ] };
}

export { mergeSources } from "@/features/identity-osint/graph-merge";
