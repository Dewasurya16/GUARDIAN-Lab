import { z } from "zod";
import { isSupportedCountry, parsePhoneNumberFromString } from "libphonenumber-js/max";
import { getDomain } from "tldts";
import type { IdentityNode, IdentityReport, MapsPlace } from "@/features/identity-osint/types";
import { WEBMAIL } from "./abuse-reports";
import { apifyFailureSource, runApifyActor } from "./apify-runs";
import { addEdge, addNode, isInternalEmailDomain, phoneMetadata, shortHash } from "./contact-osint";
import { loadSocialProviderConfig, type SocialProviderConfig } from "./social-provider-activity";
import { publicLink } from "./username-engine";

/**
 * Google Maps business-listing lookup with the Apify actor compass/crawler-google-places.
 *
 * Scope: finds PUBLIC BUSINESS LISTINGS that publish the same phone number, or whose website is on the same
 * domain as an email in the graph. A match is evidence that the number/domain belongs to (or is advertised by)
 * a business, and shows where that business says it is. It does not locate people: no reviews, reviewer
 * profiles, images, contact enrichment or "people also search" data are requested or kept.
 *
 * The number of search terms, returned places and maximum run charge are bounded.
 */
export const GOOGLE_MAPS_ACTOR = "compass~crawler-google-places";
export const MAPS_SEARCH_LIMIT = 3;
export const MAPS_PLACES_PER_SEARCH = 5;
const SOURCE = "Apify / compass~crawler-google-places" as const;
const SOURCE_NAME = "Lokasi bisnis Google Maps (Apify)";

const num = z.number().finite().nullable().optional().catch(null);
const Place = z.object({
  title: z.string().min(1).max(300),
  categoryName: z.string().max(200).nullable().optional().catch(null),
  address: z.string().max(500).nullable().optional().catch(null),
  city: z.string().trim().max(100).nullable().optional().catch(null),
  state: z.string().trim().max(100).nullable().optional().catch(null),
  postalCode: z.string().trim().max(20).nullable().optional().catch(null),
  countryCode: z.string().max(4).nullable().optional().catch(null),
  phone: z.string().max(60).nullable().optional().catch(null),
  phoneUnformatted: z.string().max(40).nullable().optional().catch(null),
  website: z.string().max(2000).nullable().optional().catch(null),
  location: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }),
  totalScore: num, reviewsCount: num,
  claimThisBusiness: z.boolean().nullable().optional().catch(null),
  permanentlyClosed: z.boolean().nullable().optional().catch(null),
  temporarilyClosed: z.boolean().nullable().optional().catch(null),
  placeId: z.string().regex(/^[A-Za-z0-9_-]{10,200}$/),
  scrapedAt: z.string().max(40).optional(),
});
type PlaceRow = z.infer<typeof Place>;

export interface MapsSearch { kind: "phone" | "domain"; query: string; value: string; nodes: IdentityNode[] }
export interface MapsOptions { config?: SocialProviderConfig; signal?: AbortSignal; fetchImpl?: typeof fetch; now?: number; internalDomains?: string[] }

const emailSchema = z.string().email().max(254);

function parseWebsite(value: string | null | undefined, internalDomains?: string[]): URL | null {
  const website = value?.trim();
  if (!website) return null;
  const link = publicLink(/^[a-z][a-z\d+.-]*:\/\//i.test(website) ? website : `https://${website}`);
  if (!link) return null;
  const url = new URL(link);
  return isInternalEmailDomain(url.hostname.replace(/\.$/, ""), internalDomains) ? null : url;
}
const sameDomain = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/** Search each phone or email domain once, retaining every input or published origin in the graph. */
export function mapsSearches(report: IdentityReport, internalDomains: string[] = []): MapsSearch[] {
  const rank = (n: IdentityNode) => (n.kind === "target" ? 0 : n.evidence === "input" ? 1 : 2);
  const nodes = [...report.nodes].sort((a, b) => rank(a) - rank(b));
  const searches = new Map<string, MapsSearch>();
  for (const node of nodes) {
    if (node.evidence !== "input" && node.evidence !== "published") continue;
    const isPhone = node.kind === "phone_info" || (node.kind === "target" && report.kind === "phone");
    const isEmail = node.kind === "email" || (node.kind === "target" && report.kind === "email");
    let search: Omit<MapsSearch, "nodes">;
    if (isPhone) {
      const meta = phoneMetadata(node.label);
      if (!meta) continue;
      search = { kind: "phone", query: meta.international, value: meta.e164 };
    } else if (isEmail) {
      const email = emailSchema.safeParse(node.label.trim().replace(/\.$/, ""));
      if (!email.success) continue;
      const domain = email.data.toLowerCase().split("@")[1]!;
      if (WEBMAIL.has(domain) || WEBMAIL.has(getDomain(domain) ?? "") || isInternalEmailDomain(domain, internalDomains)) continue;
      search = { kind: "domain", query: domain, value: domain };
    } else continue;
    const key = `${search.kind}:${search.value}`;
    const existing = searches.get(key);
    if (existing) existing.nodes.push(node);
    else searches.set(key, { ...search, nodes: [node] });
  }
  return [...searches.values()];
}

function toPlace(row: PlaceRow, search: MapsSearch, website: URL | null, now: number): MapsPlace {
  return {
    name: row.title, category: row.categoryName ?? null, address: row.address ?? null, countryCode: row.countryCode ?? null,
    city: row.city || null, region: row.state || null, postalCode: row.postalCode || null,
    lat: row.location.lat, lng: row.location.lng, phone: row.phone ?? row.phoneUnformatted ?? null,
    website: website?.href ?? null, rating: row.totalScore ?? null, reviewsCount: row.reviewsCount ?? null,
    unclaimed: row.claimThisBusiness ?? null, closed: row.permanentlyClosed ? "permanent" : row.temporarilyClosed ? "temporary" : null,
    // Link built from the place id, never from scraped URLs.
    mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(row.title)}&query_place_id=${encodeURIComponent(row.placeId)}`,
    matchedBy: search.kind, matchedValue: search.value,
    scrapedAt: row.scrapedAt && !Number.isNaN(Date.parse(row.scrapedAt)) ? new Date(row.scrapedAt).toISOString() : new Date(now).toISOString(), source: SOURCE,
  };
}

/** A national-format listing number needs a listing country before it can be compared. */
function listingPhone(row: PlaceRow): string | null {
  const country = row.countryCode?.toUpperCase();
  const defaultCountry = country && isSupportedCountry(country) ? country : undefined;
  // Prefer the displayed number; some rows strip the plus sign from phoneUnformatted.
  for (const raw of [row.phone, row.phoneUnformatted]) {
    const value = raw?.trim();
    if (!value) continue;
    const parsed = parsePhoneNumberFromString(value, { defaultCountry, extract: false });
    if (parsed?.isValid()) return parsed.number;
  }
  return null;
}

export async function lookupMapsPlaces(report: IdentityReport, options: MapsOptions = {}): Promise<void> {
  if (process.env.GOOGLE_MAPS_LOOKUP === "false") return;
  const all = mapsSearches(report, options.internalDomains);
  if (!all.length) {
    report.sources.push({ name: SOURCE_NAME, status: "blocked", message: "Pencarian Maps tidak dijalankan: tidak ada nomor atau domain email non-webmail yang memenuhi syarat." });
    return;
  }
  const searches = all.slice(0, MAPS_SEARCH_LIMIT);
  const config = options.config ?? loadSocialProviderConfig();
  if (!config.apifyToken) {
    report.sources.push({ name: SOURCE_NAME, status: "blocked", message: "APIFY_API_TOKEN belum dikonfigurasi di server; pencarian lokasi bisnis Google Maps tidak dijalankan." });
    return;
  }
  const now = options.now ?? Date.now();
  const cap = Number(process.env.GOOGLE_MAPS_MAX_CHARGE_USD ?? "0.5");
  try {
    const { runId, items } = await runApifyActor(config.apifyToken, GOOGLE_MAPS_ACTOR, {
      searchStringsArray: searches.map(s => s.query), maxCrawledPlacesPerSearch: MAPS_PLACES_PER_SEARCH, language: "id",
      // Business listing data only: every paid add-on and every people-related field is switched off.
      scrapePlaceDetailPage: false, scrapeContacts: false, maxReviews: 0, maxImages: 0, maxQuestions: 0, scrapeReviewsPersonalData: false,
      scrapeImageAuthors: false, includeWebResults: false, maximumLeadsEnrichmentRecords: 0, enableCompetitorAnalysis: false, skipClosedPlaces: false,
    }, { maxItems: searches.length * MAPS_PLACES_PER_SEARCH, maxChargeUsd: Number.isFinite(cap) && cap >= 0.5 && cap <= 5 ? cap : 0.5, timeoutSecs: 120, deadlineMs: 150_000,
      signal: options.signal, fetchImpl: options.fetchImpl });
    const rows = items.map(r => Place.safeParse(r)).flatMap(r => (r.success ? [r.data] : []));
    const stats = searches.map(s => ({ kind: s.kind, query: s.query, nodeId: s.nodes[0]!.id, matched: 0 }));
    const listings = new Map<string, { place: MapsPlace; matches: Set<number> }>();
    for (const row of rows) {
      const website = parseWebsite(row.website, options.internalDomains);
      const host = website?.hostname.replace(/\.$/, "");
      const phone = listingPhone(row);
      const matchingIndexes = searches.flatMap((search, index) => {
        const matches = search.kind === "phone" ? phone === search.value : host && sameDomain(host, search.value);
        return matches ? [index] : [];
      });
      if (!matchingIndexes.length) continue;
      const primary = searches[matchingIndexes[0]!]!;
      const place = toPlace(row, primary, website, now);
      const id = `place-${shortHash(row.placeId)}`;
      let listing = listings.get(row.placeId);
      if (listing) {
        listing.place.phone ??= place.phone;
        listing.place.website ??= place.website;
        listing.place.city ??= place.city;
        listing.place.region ??= place.region;
        listing.place.postalCode ??= place.postalCode;
      } else {
        listing = { place, matches: new Set() };
        listings.set(row.placeId, listing);
        addNode(report, { id, label: place.name, kind: "place", evidence: "published", source: "Google Maps (Apify)", url: place.mapsUrl, place,
          detail: `${place.category ?? "Tempat"} · ${place.address ?? "alamat tidak tersedia"}. Listing publik Google Maps, bukan konfirmasi kepemilikan akun atau lokasi pribadi.${place.unclaimed ? " Listing belum diklaim pemiliknya (tidak terverifikasi)." : ""}` });
      }
      for (const index of matchingIndexes) {
        if (listing.matches.has(index)) continue;
        listing.matches.add(index);
        const search = searches[index]!;
        const label = search.kind === "phone" ? "nomor dicantumkan listing Google Maps" : "kecocokan domain website listing Google Maps";
        for (const node of search.nodes) addEdge(report, node.id, id, label, "published", listing.place.mapsUrl, place.scrapedAt);
        stats[index]!.matched++;
      }
    }
    const placed = listings.size;
    const discarded = items.length - placed;
    report.maps = { searches: stats, places: placed, discarded, runId };
    report.sources.push({ name: SOURCE_NAME, status: placed ? (all.length > searches.length ? "limited" : "ok") : "empty",
      message: `${placed} listing bisnis cocok dari ${searches.length} pencarian (run ${runId}); ${discarded} hasil tidak cocok, duplikat, atau tidak valid.${all.length > searches.length ? ` ${all.length - searches.length} nomor/domain lain tidak dicari (batas ${MAPS_SEARCH_LIMIT}).` : ""}` });
  } catch (error) {
    report.sources.push(apifyFailureSource(SOURCE_NAME, "Pencarian lokasi bisnis Google Maps", error));
  }
}
