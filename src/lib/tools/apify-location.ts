import { z } from "zod";
import type { IdentityNode, IdentityReport, NodeLocationSignal } from "@/features/identity-osint/types";
import { parsePlaceText } from "@/features/identity-osint/location";
import { apifyFailureSource, runApifyActor } from "./apify-runs";
import { addEdge, addNode, isInternalEmailDomain, phoneMetadata, profileNode, shortHash } from "./contact-osint";
import { loadSocialProviderConfig, type SocialProviderConfig } from "./social-provider-activity";

/**
 * Location profiling with Apify actors: from the accounts, emails and phone numbers already in the graph to the
 * places those accounts publish. Every value is a raw observation attached to its node (`locationSignals`);
 * location.ts turns them into a city/country estimate with a confidence.
 *
 * | Input        | Actor                                     | What is kept                                                    |
 * |--------------|-------------------------------------------|-----------------------------------------------------------------|
 * | TikTok       | clockworks/tiktok-profile-scraper         | account region, country each video was made in, video geotags   |
 * | YouTube      | streamers/youtube-channel-scraper         | country stated on the channel                                   |
 * | LinkedIn     | harvestapi/linkedin-profile-scraper       | profile location (no-email mode; nothing else from the profile) |
 * | Email        | oday/mawsool-email-linkedin-lookup        | exactly matched LinkedIn profile and its location               |
 * | Phone        | vero-api/whatsapp-scraper                 | registration, business name/category, city of business address |
 * | Phone        | akula.marketing/Telegram-Get-Phone-Info   | registration, @username (to expand), place named in the bio     |
 *
 * Not used, by design: caller-ID databases (Truecaller and the like), people-search and skip-trace brokers, and
 * breach/leak options. Their data is not published by the person, and the result stops at city level.
 * Raw bios, captions, street addresses, coordinates, photos and last-seen times never leave the adapters.
 * Accounts found from a phone number are candidates: prepaid numbers are recycled in Indonesia.
 */
export const TIKTOK_ACTOR = "clockworks~tiktok-profile-scraper";
export const YOUTUBE_ACTOR = "streamers~youtube-channel-scraper";
export const LINKEDIN_ACTOR = "harvestapi~linkedin-profile-scraper";
export const EMAIL_LINKEDIN_ACTOR = "oday~mawsool-email-linkedin-lookup";
export const WHATSAPP_ACTOR = "vero-api~whatsapp-scraper";
export const TELEGRAM_ACTOR = "akula.marketing~Telegram-Get-Phone-Info";
export const LOCATION_LIMITS = { profiles: 3, videos: 8, emails: 3, phones: 3 } as const;

const SOURCE_KEYS = ["tiktok", "youtube", "linkedin", "email-linkedin", "whatsapp", "telegram"] as const;
export type LocationSourceKey = (typeof SOURCE_KEYS)[number];
type SourceKey = LocationSourceKey;
const RECYCLED = "Nomor prabayar dapat didaur ulang operator; akun bisa milik pengguna nomor sebelumnya.";

export interface ApifyLocationOptions {
  config?: SocialProviderConfig;
  /** Server env (kill switch, enabled sources, charge cap); defaults to process.env. */
  env?: Record<string, string | undefined>;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  now?: number;
  internalDomains?: string[];
  /** Sources to run (selected tools); intersected with APIFY_LOCATION_SOURCES. Undefined: the server's set. */
  sources?: readonly LocationSourceKey[];
  /**
   * Profile node ids an earlier wave already considered: not looked up again, and counted toward
   * LOCATION_LIMITS.profiles, so both waves together stay within the per-source limit.
   */
  skipAccounts?: ReadonlySet<string>;
}
interface Context { report: IdentityReport; token: string; maxChargeUsd: number; checkedAt: string; signal?: AbortSignal; fetchImpl?: typeof fetch }
interface Account { node: IdentityNode; key: string }
interface Contact { value: string; nodes: IdentityNode[] }

// ---------------------------------------------------------------- candidates

const host = (url: URL) => url.hostname.toLowerCase().replace(/^(?:www|m|mobile)\./, "");
const tiktokHandle = (url: URL) => (host(url) === "tiktok.com" ? /^\/@([A-Za-z0-9_.]{2,24})\/?$/.exec(url.pathname)?.[1] ?? null : null);
const youtubeChannel = (url: URL) =>
  host(url) === "youtube.com" && /^\/(?:@[\w.-]{3,30}|channel\/UC[\w-]{22}|c\/[\w.-]{1,100}|user\/[\w.-]{1,100})\/?$/.test(url.pathname)
    ? `https://www.youtube.com${url.pathname.replace(/\/$/, "")}` : null;
const linkedinProfile = (url: URL) =>
  /(?:^|\.)linkedin\.com$/.test(url.hostname.toLowerCase()) && url.protocol === "https:" && /^\/in\/[\p{L}\p{N}_%-]{3,100}\/?$/u.test(url.pathname)
    ? `https://www.linkedin.com${url.pathname.replace(/\/$/, "")}` : null;
const sameUrl = (a: string | null | undefined, b: string) => !!a && a.replace(/^https?:\/\/(?:www\.)?/i, "").replace(/\/+$/, "").toLowerCase() === b.replace(/^https?:\/\/(?:www\.)?/i, "").replace(/\/+$/, "").toLowerCase();

/** Accounts of one platform, strongest evidence first, one per handle/URL. Contradicting accounts are skipped. */
function accountsOn(report: IdentityReport, key: (url: URL) => string | null): Account[] {
  const rank = (n: IdentityNode) => (n.evidence === "published" ? 0 : n.userScanner?.confidence === "likely" ? 1 : n.availability?.status === "available" ? 2 : 3);
  const seen = new Set<string>();
  return report.nodes.filter(n => n.kind === "profile" && n.url && n.userScanner?.confidence !== "conflicting").sort((a, b) => rank(a) - rank(b)).flatMap(node => {
    let value: string | null = null;
    try { value = key(new URL(node.url!)); } catch { /* not a URL */ }
    if (!value || seen.has(value.toLowerCase())) return [];
    seen.add(value.toLowerCase());
    return [{ node, key: value }];
  });
}

const contactRank = (n: IdentityNode) => (n.kind === "target" ? 0 : n.evidence === "input" ? 1 : 2);
const emailSchema = z.string().email().max(254);

/** The searched email, extra inputs and published emails; internal domains never leave the server. */
function emailContacts(report: IdentityReport, internalDomains: string[]): Contact[] {
  const out = new Map<string, Contact>();
  for (const node of [...report.nodes].sort((a, b) => contactRank(a) - contactRank(b))) {
    if (!((node.kind === "target" && report.kind === "email") || (node.kind === "email" && (node.evidence === "input" || node.evidence === "published")))) continue;
    const email = emailSchema.safeParse(node.label.trim().toLowerCase());
    if (!email.success || isInternalEmailDomain(email.data.split("@")[1]!, internalDomains)) continue;
    const entry = out.get(email.data) ?? { value: email.data, nodes: [] };
    entry.nodes.push(node);
    out.set(email.data, entry);
  }
  return [...out.values()];
}

/** The searched number, extra inputs and published numbers, in E.164. */
function phoneContacts(report: IdentityReport): Contact[] {
  const out = new Map<string, Contact>();
  for (const node of [...report.nodes].sort((a, b) => contactRank(a) - contactRank(b))) {
    const isPhone = (node.kind === "target" && report.kind === "phone") || (node.kind === "phone_info" && (node.evidence === "input" || node.evidence === "published"));
    const meta = isPhone ? phoneMetadata(node.label) : null;
    if (!meta) continue;
    const entry = out.get(meta.e164) ?? { value: meta.e164, nodes: [] };
    entry.nodes.push(node);
    out.set(meta.e164, entry);
  }
  return [...out.values()];
}

// ---------------------------------------------------------------- shared helpers

function attach(node: IdentityNode, signals: NodeLocationSignal[]) {
  if (!signals.length) return;
  const seen = new Set((node.locationSignals ?? []).map(s => JSON.stringify(s)));
  node.locationSignals = [...(node.locationSignals ?? []), ...signals.filter(s => !seen.has(JSON.stringify(s)))];
}
function markAvailable(node: IdentityNode, reason: string, checkedAt: string) {
  if (node.availability?.status !== "available") node.availability = { status: "available", reason, checkedAt };
}
function countBy<T>(values: T[], key: (v: T) => string): [T, number][] {
  const map = new Map<string, [T, number]>();
  for (const v of values) { const k = key(v); const item = map.get(k); if (item) item[1]++; else map.set(k, [v, 1]); }
  return [...map.values()].sort((a, b) => b[1] - a[1]);
}
const clean = (value: string | null | undefined, max = 120) => value?.replace(/\s+/g, " ").trim().slice(0, max) || undefined;

/** City/country named in free text (bio, about). Only the place is kept, never the text itself. */
function placeFromText(text: string | null | undefined, kind: "bio" | "business_address", source: string): NodeLocationSignal[] {
  if (!text?.trim()) return [];
  const { city, country } = parsePlaceText(text, kind === "bio");
  if (!city && !country) return [];
  return [{ kind, value: [city, country].filter(Boolean).join(", "), ...(city ? { city } : {}), ...(country ? { country } : {}), source }];
}

async function runActor(ctx: Context, name: string, label: string, actor: string, input: object, maxItems: number, read: (items: unknown[], runId: string) => void) {
  try {
    const { runId, items } = await runApifyActor(ctx.token, actor, input, { maxItems, maxChargeUsd: ctx.maxChargeUsd, timeoutSecs: 90, deadlineMs: 120_000, signal: ctx.signal, fetchImpl: ctx.fetchImpl });
    read(items, runId);
  } catch (error) {
    ctx.report.sources.push(apifyFailureSource(name, label, error));
  }
}
const parseRows = <T extends z.ZodTypeAny>(schema: T, items: unknown[]): z.output<T>[] => items.flatMap(item => { const p = schema.safeParse(item); return p.success ? [p.data] : []; });
const str = (max: number) => z.string().max(max).nullable().optional().catch(null);

// ---------------------------------------------------------------- TikTok

const TikTokRow = z.object({
  authorMeta: z.object({ name: z.string().max(60), region: str(8) }).passthrough(),
  locationCreated: str(8),
  locationMeta: z.object({ city: str(100), countryCode: str(8), locationName: str(200) }).passthrough().nullable().optional().catch(null),
});

function lookupTikTok(ctx: Context, all: Account[]) {
  const accounts = all.slice(0, LOCATION_LIMITS.profiles);
  const name = "Lokasi TikTok (Apify)";
  return runActor(ctx, name, "Profiling lokasi TikTok", TIKTOK_ACTOR, {
    profiles: accounts.map(a => a.key), resultsPerPage: LOCATION_LIMITS.videos, profileScrapeSections: ["videos"], profileSorting: "latest", excludePinnedPosts: true,
    // Metadata only: no media, subtitles, comments or follower lists.
    shouldDownloadVideos: false, shouldDownloadCovers: false, shouldDownloadSlideshowImages: false, shouldDownloadAvatars: false, downloadSubtitlesOptions: "NEVER_DOWNLOAD_SUBTITLES",
    commentsPerPost: 0, topLevelCommentsPerPost: 0, maxRepliesPerComment: 0, maxFollowersPerProfile: 0, maxFollowingPerProfile: 0,
  }, accounts.length * LOCATION_LIMITS.videos, (items, runId) => {
    const rows = parseRows(TikTokRow, items);
    let read = 0, located = 0;
    for (const { node, key } of accounts) {
      const own = rows.filter(r => r.authorMeta.name.toLowerCase() === key.toLowerCase());
      if (!own.length) continue;
      read++;
      markAvailable(node, "Profil publik dibaca oleh actor TikTok di Apify.", ctx.checkedAt);
      const signals: NodeLocationSignal[] = [];
      const region = own.map(r => clean(r.authorMeta.region, 8)?.toUpperCase()).find(Boolean);
      if (region) signals.push({ kind: "platform_country", value: region, country: region, source: "TikTok (region akun)" });
      const made = own.map(r => clean(r.locationCreated, 8)?.toUpperCase()).filter((c): c is string => !!c);
      for (const [code, count] of countBy(made, c => c)) signals.push({ kind: "post_country", value: code, country: code, count, source: "TikTok (negara pembuatan video)" });
      const places = own.flatMap(r => {
        const value = clean(r.locationMeta?.locationName) ?? clean(r.locationMeta?.city);
        return value ? [{ value, city: clean(r.locationMeta?.city, 100), country: clean(r.locationMeta?.countryCode, 8)?.toUpperCase() }] : [];
      });
      for (const [place, count] of countBy(places, p => `${p.value}|${p.city}|${p.country}`).slice(0, 10))
        signals.push({ kind: "geotag", value: place.value, ...(place.city ? { city: place.city } : {}), ...(place.country ? { country: place.country } : {}), count, source: "TikTok (geotag video)" });
      if (signals.length) located++;
      attach(node, signals);
    }
    ctx.report.sources.push({ name, status: read ? (all.length > accounts.length ? "limited" : "ok") : "empty",
      message: `${read} dari ${accounts.length} akun TikTok dibaca oleh actor ${TIKTOK_ACTOR} (run ${runId}); ${located} memuat sinyal lokasi (region akun, negara pembuatan video, geotag). Maks. ${LOCATION_LIMITS.videos} video terbaru per akun; teks, media dan komentar tidak diambil.${all.length > accounts.length ? ` ${all.length - accounts.length} akun lain tidak diperiksa (batas ${LOCATION_LIMITS.profiles}).` : ""}` });
  });
}

// ---------------------------------------------------------------- YouTube

const YouTubeRow = z.object({ input: str(500), aboutChannelInfo: z.object({ channelLocation: str(100), inputChannelUrl: str(500) }).passthrough() });

function lookupYouTube(ctx: Context, all: Account[]) {
  const accounts = all.slice(0, LOCATION_LIMITS.profiles);
  const name = "Lokasi YouTube (Apify)";
  return runActor(ctx, name, "Profiling lokasi YouTube", YOUTUBE_ACTOR, { startUrls: accounts.map(a => ({ url: a.key })), maxResults: 1, maxResultsShorts: 0, maxResultStreams: 0 },
    accounts.length * 2, (items, runId) => {
      const rows = parseRows(YouTubeRow, items);
      let read = 0, located = 0;
      for (const { node, key } of accounts) {
        const row = rows.find(r => sameUrl(r.aboutChannelInfo.inputChannelUrl, key) || sameUrl(r.input, key));
        if (!row) continue;
        read++;
        markAvailable(node, "Channel publik dibaca oleh actor YouTube di Apify.", ctx.checkedAt);
        const country = clean(row.aboutChannelInfo.channelLocation, 100);
        if (country) { located++; attach(node, [{ kind: "profile_location", value: country, country, source: "YouTube (negara channel)" }]); }
      }
      ctx.report.sources.push({ name, status: read ? (all.length > accounts.length ? "limited" : "ok") : "empty",
        message: `${read} dari ${accounts.length} channel YouTube dibaca oleh actor ${YOUTUBE_ACTOR} (run ${runId}); ${located} mencantumkan negara di bagian About.` });
    });
}

// ---------------------------------------------------------------- LinkedIn profile

const LinkedInRow = z.object({
  linkedinUrl: str(500), publicIdentifier: str(200),
  location: z.object({ linkedinText: str(200), countryCode: str(8), parsed: z.object({ city: str(100), countryCode: str(8) }).passthrough().nullable().optional().catch(null) }).passthrough().nullable().optional().catch(null),
});

function lookupLinkedIn(ctx: Context, all: Account[]) {
  const accounts = all.slice(0, LOCATION_LIMITS.profiles);
  const name = "Lokasi LinkedIn (Apify)";
  // The no-email mode is requested explicitly: the email-search mode costs more and looks up more personal data.
  return runActor(ctx, name, "Profiling lokasi LinkedIn", LINKEDIN_ACTOR, { profileScraperMode: "Profile details no email ($4 per 1k)", urls: accounts.map(a => a.key) },
    accounts.length, (items, runId) => {
      const rows = parseRows(LinkedInRow, items);
      let read = 0, located = 0;
      for (const { node, key } of accounts) {
        const slug = key.split("/").pop()!.toLowerCase();
        const row = rows.find(r => sameUrl(r.linkedinUrl, key) || r.publicIdentifier?.toLowerCase() === slug);
        if (!row) continue;
        read++;
        markAvailable(node, "Profil publik dibaca oleh actor LinkedIn di Apify.", ctx.checkedAt);
        const text = clean(row.location?.linkedinText);
        if (!text) continue;
        const city = clean(row.location?.parsed?.city, 100);
        const country = clean(row.location?.parsed?.countryCode ?? row.location?.countryCode, 8)?.toUpperCase();
        located++;
        attach(node, [{ kind: "profile_location", value: text, ...(city ? { city } : {}), ...(country ? { country } : {}), source: "LinkedIn (lokasi profil)" }]);
      }
      ctx.report.sources.push({ name, status: read ? (all.length > accounts.length ? "limited" : "ok") : "empty",
        message: `${read} dari ${accounts.length} profil LinkedIn dibaca oleh actor ${LINKEDIN_ACTOR} (run ${runId}, mode tanpa pencarian email); ${located} mencantumkan lokasi. Riwayat kerja, pendidikan dan kontak tidak disimpan.` });
    });
}

// ---------------------------------------------------------------- email → LinkedIn

const EmailRow = z.object({ email: z.string().max(254), hasLinkedIn: z.boolean().optional().catch(false), matchType: z.string().max(20).optional().catch(""),
  fullName: str(200), headline: str(300), linkedinUrl: str(500), location: str(200) });

function lookupEmailLinkedIn(ctx: Context, all: Contact[]) {
  const emails = all.slice(0, LOCATION_LIMITS.emails);
  const name = "Email → LinkedIn (Apify)";
  return runActor(ctx, name, "Pencocokan email ke LinkedIn", EMAIL_LINKEDIN_ACTOR, { emails: emails.map(e => e.value), maxEmails: emails.length, concurrency: emails.length, freshStart: true },
    emails.length, (items, runId) => {
      const rows = parseRows(EmailRow, items);
      let matched = 0;
      for (const email of emails) {
        const row = rows.find(r => r.email.trim().toLowerCase() === email.value);
        // Only exact matches: the actor returns uncertain matches as partial/none, and those are never guessed into the graph.
        if (!row?.hasLinkedIn || row.matchType !== "exact" || !row.linkedinUrl) continue;
        let url: string | null = null;
        try { url = linkedinProfile(new URL(row.linkedinUrl)); } catch { /* malformed URL */ }
        if (!url) continue;
        matched++;
        const fullName = clean(row.fullName, 120), headline = clean(row.headline, 160);
        const id = profileNode(ctx.report, url, { label: `LinkedIn · ${url.split("/").pop()}`, evidence: "published", source: "Apify / email → LinkedIn",
          detail: `Profil LinkedIn yang dicocokkan persis dengan email ini oleh actor ${EMAIL_LINKEDIN_ACTOR}${fullName ? `; nama tampilan "${fullName}"` : ""}${headline ? `; headline "${headline}"` : ""}. Kecocokan email tidak membuktikan akun lain dimiliki orang yang sama.` });
        const node = ctx.report.nodes.find(n => n.id === id)!;
        markAvailable(node, "Profil LinkedIn dikonfirmasi lewat pencocokan email (Apify).", ctx.checkedAt);
        const place = clean(row.location);
        if (place) attach(node, [{ kind: "profile_location", value: place, source: "LinkedIn (lookup email)" }]);
        for (const from of email.nodes) addEdge(ctx.report, from.id, id, "email cocok persis dengan profil LinkedIn (lookup Apify)", "published", url, ctx.checkedAt);
      }
      ctx.report.sources.push({ name, status: matched ? (all.length > emails.length ? "limited" : "ok") : "empty",
        message: `${matched} dari ${emails.length} email cocok persis dengan profil LinkedIn (actor ${EMAIL_LINKEDIN_ACTOR}, run ${runId}). Kecocokan tidak pasti dibiarkan kosong; tidak ada nama yang ditebak.${all.length > emails.length ? ` ${all.length - emails.length} email lain tidak dicek (batas ${LOCATION_LIMITS.emails}).` : ""}` });
    });
}

// ---------------------------------------------------------------- WhatsApp

const WhatsAppRow = z.object({
  number: z.string().max(24), hasWhatsApp: z.boolean().nullable().optional().catch(null), accountType: str(30),
  profile: z.object({ about: str(1000), aboutRestricted: z.boolean().nullable().optional().catch(null) }).passthrough().nullable().optional().catch(null),
  business: z.object({ displayName: str(200), description: str(1000), address: str(500), categories: z.array(z.string().max(100)).max(10).nullable().optional().catch(null) }).passthrough().nullable().optional().catch(null),
});

function lookupWhatsApp(ctx: Context, all: Contact[]) {
  const phones = all.slice(0, LOCATION_LIMITS.phones);
  const name = "WhatsApp (Apify)";
  // Profile pictures/usernames and carrier data are paid add-ons that are not needed for a location: both stay off.
  return runActor(ctx, name, "Pemeriksaan WhatsApp", WHATSAPP_ACTOR, { numbers: phones.map(p => p.value), pictures: false, carrierInfo: false }, phones.length, (items, runId) => {
    const rows = parseRows(WhatsAppRow, items);
    let checked = 0, registered = 0, business = 0;
    for (const phone of phones) {
      const row = rows.find(r => r.number.replace(/\D/g, "") === phone.value.replace(/\D/g, ""));
      if (!row) continue;
      checked++;
      if (row.hasWhatsApp !== true) continue;
      registered++;
      const displayName = clean(row.business?.displayName, 120);
      const isBusiness = row.accountType === "business" || !!displayName;
      if (isBusiness) business++;
      const categories = (row.business?.categories ?? []).map(c => clean(c, 60)).filter(Boolean).slice(0, 3);
      const id = `whatsapp-${shortHash(phone.value)}`;
      addNode(ctx.report, { id, label: isBusiness ? "WhatsApp Business" : "WhatsApp", kind: "platform", evidence: "candidate", source: "Apify / WhatsApp", url: "https://www.whatsapp.com/",
        detail: `Nomor terdaftar di WhatsApp${isBusiness ? ` sebagai akun bisnis${displayName ? ` "${displayName}"` : ""}${categories.length ? ` (${categories.join(", ")})` : ""}` : ""} (actor ${WHATSAPP_ACTOR}). Foto profil tidak diambil. ${RECYCLED}` });
      const node = ctx.report.nodes.find(n => n.id === id)!;
      attach(node, [
        ...placeFromText(row.business?.address, "business_address", "WhatsApp Business (alamat)"),
        ...(row.profile?.aboutRestricted ? [] : placeFromText(row.profile?.about, "bio", "WhatsApp (about)")),
        ...placeFromText(row.business?.description, "bio", "WhatsApp Business (deskripsi)"),
      ]);
      for (const from of phone.nodes) addEdge(ctx.report, from.id, id, "nomor terdaftar (Apify WhatsApp)", "candidate", undefined, ctx.checkedAt);
    }
    ctx.report.sources.push({ name, status: registered ? (all.length > phones.length ? "limited" : "ok") : checked ? "empty" : "unavailable",
      message: checked
        ? `${registered} dari ${checked} nomor terdaftar di WhatsApp (${business} akun bisnis; actor ${WHATSAPP_ACTOR}, run ${runId}). Dari akun bisnis hanya nama, kategori dan kota alamat yang disimpan. ${RECYCLED}`
        : `Actor ${WHATSAPP_ACTOR} (run ${runId}) tidak mengembalikan hasil untuk nomor ini. Ini bukan hasil nihil.` });
  });
}

// ---------------------------------------------------------------- Telegram

const TelegramRow = z.object({ registered: z.boolean().nullable().optional().catch(null), username: str(64), firstName: str(100), lastName: str(100), about: str(1000),
  bot: z.boolean().nullable().optional().catch(null), status: str(20), error: str(500) });

function lookupTelegram(ctx: Context, all: Contact[]) {
  const phone = all[0]!;
  const name = "Telegram (Apify)";
  return runActor(ctx, name, "Pemeriksaan Telegram", TELEGRAM_ACTOR, { phone: phone.value }, 1, (items, runId) => {
    const row = parseRows(TelegramRow, items)[0];
    if (!row || row.status === "failed" || row.registered == null) {
      ctx.report.sources.push({ name, status: "unavailable", message: `Lookup Telegram (actor ${TELEGRAM_ACTOR}, run ${runId}) tidak memberi jawaban yang dapat dipakai. Ini bukan hasil nihil.` });
      return;
    }
    if (!row.registered) {
      ctx.report.sources.push({ name, status: "empty", message: `Nomor tidak ditemukan di Telegram (run ${runId}). Pemilik dapat menyembunyikan nomornya lewat pengaturan privasi, jadi ini bukan bukti nomor tidak dipakai.` });
      return;
    }
    const displayName = clean([row.firstName, row.lastName].filter(Boolean).join(" "), 120);
    const detail = `Nomor terhubung ke akun Telegram${displayName ? ` dengan nama tampilan "${displayName}"` : ""}${row.bot ? " (akun bot)" : ""} (actor ${TELEGRAM_ACTOR}). Foto profil dan status terakhir online tidak diambil. ${RECYCLED}`;
    const signals = placeFromText(row.about, "bio", "Telegram (bio)");
    const username = row.username?.trim();
    let id: string;
    if (username && /^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(username)) {
      const url = `https://t.me/${username}`;
      id = profileNode(ctx.report, url, { label: `Telegram · ${username}`, evidence: "candidate", source: "Apify / Telegram (lookup nomor)", detail });
      const node = ctx.report.nodes.find(n => n.id === id)!;
      markAvailable(node, "Akun Telegram dikonfirmasi lookup nomor (Apify).", ctx.checkedAt);
      attach(node, signals);
      const handleId = `username-${shortHash(username.toLowerCase())}`;
      addNode(ctx.report, { id: handleId, label: username, kind: "username", evidence: "candidate", source: "Handle akun",
        detail: `Username akun Telegram yang terhubung ke nomor. Dapat ditelusuri lebih lanjut dengan "Perluas dari node ini". Username yang sama bukan bukti pemilik yang sama.` });
      addEdge(ctx.report, id, handleId, "handle akun", "candidate", url, ctx.checkedAt);
    } else {
      id = `telegram-${shortHash(phone.value)}`;
      addNode(ctx.report, { id, label: "Telegram", kind: "platform", evidence: "candidate", source: "Apify / Telegram (lookup nomor)", url: "https://telegram.org/", detail });
      attach(ctx.report.nodes.find(n => n.id === id)!, signals);
    }
    for (const from of phone.nodes) addEdge(ctx.report, from.id, id, "nomor terhubung ke akun Telegram (lookup Apify)", "candidate", undefined, ctx.checkedAt);
    ctx.report.sources.push({ name, status: all.length > 1 ? "limited" : "ok",
      message: `Nomor terhubung ke akun Telegram${username ? ` @${username}` : " tanpa username"} (actor ${TELEGRAM_ACTOR}, run ${runId}).${all.length > 1 ? ` Hanya nomor pertama yang dicek (biaya per lookup); ${all.length - 1} nomor lain tidak.` : ""}` });
  });
}

// ---------------------------------------------------------------- entry point

function enabledSources(env: Record<string, string | undefined>): Set<SourceKey> {
  const raw = env.APIFY_LOCATION_SOURCES?.trim();
  if (!raw) return new Set(SOURCE_KEYS);
  return new Set(raw.split(",").map(s => s.trim().toLowerCase()).filter((s): s is SourceKey => (SOURCE_KEYS as readonly string[]).includes(s)));
}
function chargeCap(env: Record<string, string | undefined>): number {
  const value = Number(env.APIFY_LOCATION_MAX_CHARGE_USD ?? "0.1");
  return Number.isFinite(value) && value > 0 && value <= 1 ? value : 0.1;
}

/**
 * Run the location actors for what the graph already holds. All runs start together and each reports its own
 * source entry; one failing never stops the others, and a failure is never reported as "nothing found".
 */
export async function profileLocationsWithApify(report: IdentityReport, options: ApifyLocationOptions = {}): Promise<void> {
  const env = options.env ?? process.env;
  if (env.APIFY_LOCATION_PROFILING === "false") return;
  const enabled = new Set([...enabledSources(env)].filter(key => !options.sources || options.sources.includes(key)));
  const internalDomains = options.internalDomains ?? [];
  const phones = enabled.has("whatsapp") || enabled.has("telegram") ? phoneContacts(report) : [];
  const jobs: ((ctx: Context) => Promise<void>)[] = [];
  const add = (key: SourceKey, items: unknown[], job: (ctx: Context) => Promise<void>) => { if (enabled.has(key) && items.length) jobs.push(job); };
  const skip = options.skipAccounts;
  const fresh = (list: Account[]) => {
    if (!skip) return list;
    const done = Math.min(LOCATION_LIMITS.profiles, list.filter(a => skip.has(a.node.id)).length);
    return list.filter(a => !skip.has(a.node.id)).slice(0, LOCATION_LIMITS.profiles - done);
  };
  const tiktok = fresh(accountsOn(report, tiktokHandle)), youtube = fresh(accountsOn(report, youtubeChannel));
  const linkedin = fresh(accountsOn(report, linkedinProfile)).filter(a => !a.node.locationSignals?.length);
  const emails = enabled.has("email-linkedin") ? emailContacts(report, internalDomains) : [];
  add("tiktok", tiktok, ctx => lookupTikTok(ctx, tiktok));
  add("youtube", youtube, ctx => lookupYouTube(ctx, youtube));
  add("linkedin", linkedin, ctx => lookupLinkedIn(ctx, linkedin));
  add("email-linkedin", emails, ctx => lookupEmailLinkedIn(ctx, emails));
  add("whatsapp", phones, ctx => lookupWhatsApp(ctx, phones));
  add("telegram", phones, ctx => lookupTelegram(ctx, phones));
  if (!jobs.length) return;
  const config = options.config ?? loadSocialProviderConfig();
  if (!config.apifyToken) {
    report.sources.push({ name: "Profiling lokasi (Apify)", status: "blocked", message: "APIFY_API_TOKEN belum dikonfigurasi di server; profiling lokasi lewat actor Apify (TikTok, YouTube, LinkedIn, email → LinkedIn, WhatsApp, Telegram) tidak dijalankan." });
    return;
  }
  const ctx: Context = { report, token: config.apifyToken, maxChargeUsd: chargeCap(env), checkedAt: new Date(options.now ?? Date.now()).toISOString(), signal: options.signal, fetchImpl: options.fetchImpl };
  await Promise.all(jobs.map(job => job(ctx)));
}
