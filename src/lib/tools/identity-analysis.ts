import type { z } from "zod";
import type { IdentityReport } from "@/features/identity-osint/types";
import { attachBotAssessments } from "@/features/identity-osint/bot-score";
import { assessIdentityTrust } from "@/features/identity-osint/trust-score";
import { markCombinedCorroboration } from "@/features/identity-osint/graph-evidence";
import { profileIdentityWithAi } from "@/lib/ai/identity-profiler";
import { checkAbuseReports } from "./abuse-reports";
import { detectInstagramBots } from "./instagram-bot-detector";
import { lookupMapsPlaces } from "./google-maps-places";
import { profileLocationsWithApify, type LocationSourceKey } from "./apify-location";
import { enrichAccountActivity } from "./account-activity";
import { IdentityRequestSchema, lookupIdentity, resolveIdentityTools } from "./identity-osint";
import { attachPublishedContacts, pivotPublishedContacts } from "./identity-pivot";
import { linkPlatformsToProfiles } from "./registration-check";
import { mergeSources } from "@/features/identity-osint/graph-merge";
import { IDENTITY_TOOL_IDS, presetOf, type IdentityToolId } from "@/features/identity-osint/tools";

/** Time kept for the final stages (abuse reports ≤8 s, then AI ≤35 s) after gathering stops. */
export const FINAL_STAGE_RESERVE_MS = 50_000;

const LOCATION_SOURCE_OF: Partial<Record<IdentityToolId, LocationSourceKey>> = {
  loc_tiktok: "tiktok", loc_youtube: "youtube", loc_linkedin: "linkedin",
  loc_email_linkedin: "email-linkedin", loc_whatsapp: "whatsapp", loc_telegram: "telegram",
};
/** Location actors that read accounts (not contacts): they can start before the pivot ends. */
const ACCOUNT_LOCATION_SOURCES: readonly LocationSourceKey[] = ["tiktok", "youtube", "linkedin"];

/**
 * Full identity OSINT pipeline shared by the web route and the Telegram bot:
 * lookup (username and/or email and/or phone into one graph) → account enrichment →
 * published-contact pivot (alongside the account-based Apify actors) → bot scores →
 * abuse reports and contact-based Apify actors → corroboration → trust score → optional AI.
 * Only the selected tools run (`tools`, or the legacy booleans; see resolveIdentityTools).
 *
 * `budgetMs`: the caller's total time. Gathering (scanners, profile checks, pivot) stops
 * FINAL_STAGE_RESERVE_MS before it, so the abuse reports, trust score and AI still run and the
 * response arrives before the caller gives up. Without it, gathering uses only `signal`.
 */
export async function runIdentityAnalysis(input: z.input<typeof IdentityRequestSchema>, options: { signal?: AbortSignal; budgetMs?: number; userScannerPivot?: boolean } = {}): Promise<IdentityReport> {
  const parsed = IdentityRequestSchema.parse(input);
  const tools = resolveIdentityTools(parsed);
  const internalDomains = (process.env.INTERNAL_DOMAINS ?? "").split(",");
  const gravatarApiKey = process.env.GRAVATAR_API_KEY?.trim() || undefined;
  const final = options.signal;
  const signal = options.budgetMs
    ? AbortSignal.any([AbortSignal.timeout(Math.max(0, options.budgetMs - FINAL_STAGE_RESERVE_MS)), ...(final ? [final] : [])])
    : final;
  const registrations = { enabled: tools.has("holehe") || tools.has("ignorant"), email: tools.has("holehe"), phone: tools.has("ignorant"), signal };
  // user-scanner: username/email footprint + published emails/phones.
  const userScanner = { enabled: tools.has("user_scanner"), signal, internalDomains };
  const data = await lookupIdentity(parsed, { internalDomains, signal, gravatarApiKey, registrations, userScanner, tools });
  if (tools.has("profile_check") || tools.has("instagram_x"))
    await enrichAccountActivity(data, { signal, internalDomains, includeSocialProviders: tools.has("instagram_x"), inspectPages: tools.has("profile_check"),
      // Picker requests: an unselected Instagram/X is simply not part of the search. Legacy requests keep their "disabled" rows.
      skipUnselectedProviders: parsed.tools !== undefined });

  // Paid Apify actors run in two waves. Actors that read accounts start now, alongside the pivot; the
  // contact-based ones (and accounts the pivot adds) wait for it. Accounts seen here are not looked up twice.
  const locationSources = IDENTITY_TOOL_IDS.flatMap(id => tools.has(id) && LOCATION_SOURCE_OF[id] ? [LOCATION_SOURCE_OF[id]!] : []);
  const accountSources = locationSources.filter(key => ACCOUNT_LOCATION_SOURCES.includes(key));
  const skipAccounts = new Set(data.nodes.filter(n => n.kind === "profile").map(n => n.id));
  const accountWave = Promise.all([
    tools.has("instagram_bot") ? detectInstagramBots(data, { signal: final }) : undefined,
    accountSources.length ? profileLocationsWithApify(data, { signal: final, internalDomains, sources: accountSources }) : undefined,
  ]);
  accountWave.catch(() => {}); // awaited below; a failure while the pivot runs must not surface as an unhandled rejection
  try {
    // Accounts linked to any input can publish contacts that lead to further evidence.
    if (tools.has("pivot")) await pivotPublishedContacts(data, { signal, internalDomains, gravatarApiKey, registrations, lookupContacts: tools.has("contact_lookup"), userScanner: options.userScannerPivot === false ? false : userScanner });
    else attachPublishedContacts(data, { internalDomains });
  } catch (error) {
    await accountWave;
    throw error;
  }
  // Accounts found by username/email join the platform nodes from the registration checks.
  linkPlatformsToProfiles(data);
  data.sources = mergeSources(data.sources);
  if (data.registrations?.skipped) data.notices.push(`${data.registrations.skipped} email/nomor tambahan tidak dicek registrasinya karena batas per pencarian; gunakan "Perluas dari node ini".`);
  attachBotAssessments(data);
  // The contact wave and the abuse check start when the pivot ends; the account wave may still be running.
  await Promise.all([accountWave, checkAbuseReports(data, { signal: final }),
    tools.has("instagram_bot") ? detectInstagramBots(data, { signal: final, skipAccounts }) : undefined,
    tools.has("google_maps") ? lookupMapsPlaces(data, { signal: final, internalDomains }) : undefined,
    locationSources.length ? profileLocationsWithApify(data, { signal: final, internalDomains, sources: locationSources, skipAccounts }) : undefined]);
  // Both waves can report the same actor (accounts before and after the pivot): one row per source.
  data.sources = mergeSources(data.sources);
  markCombinedCorroboration(data);
  data.trust = assessIdentityTrust(data);
  data.tools = { selected: IDENTITY_TOOL_IDS.filter(id => tools.has(id)), preset: presetOf(tools) };
  if (tools.has("ai")) data.ai = await profileIdentityWithAi(data, { signal: final });
  return data;
}
