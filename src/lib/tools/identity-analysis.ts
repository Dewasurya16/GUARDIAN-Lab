import type { z } from "zod";
import type { IdentityReport } from "@/features/identity-osint/types";
import { attachBotAssessments } from "@/features/identity-osint/bot-score";
import { assessIdentityTrust } from "@/features/identity-osint/trust-score";
import { markCombinedCorroboration } from "@/features/identity-osint/graph-evidence";
import { profileIdentityWithAi } from "@/lib/ai/identity-profiler";
import { checkAbuseReports } from "./abuse-reports";
import { detectInstagramBots } from "./instagram-bot-detector";
import { lookupMapsPlaces } from "./google-maps-places";
import { profileLocationsWithApify } from "./apify-location";
import { enrichAccountActivity } from "./account-activity";
import { IdentityRequestSchema, lookupIdentity } from "./identity-osint";
import { pivotPublishedContacts } from "./identity-pivot";
import { linkPlatformsToProfiles } from "./registration-check";
import { mergeSources } from "@/features/identity-osint/graph-merge";

/** Time kept for the final stages (abuse reports ≤8 s, then AI ≤35 s) after gathering stops. */
export const FINAL_STAGE_RESERVE_MS = 50_000;

/**
 * Full identity OSINT pipeline shared by the web route and the Telegram bot:
 * lookup (username and/or email and/or phone into one graph) → account enrichment →
 * published-contact pivot → bot scores → abuse reports → corroboration → trust score → optional AI.
 *
 * `budgetMs`: the caller's total time. Gathering (scanners, profile checks, pivot) stops
 * FINAL_STAGE_RESERVE_MS before it, so the abuse reports, trust score and AI still run and the
 * response arrives before the caller gives up. Without it, gathering uses only `signal`.
 */
export async function runIdentityAnalysis(input: z.input<typeof IdentityRequestSchema>, options: { signal?: AbortSignal; budgetMs?: number; userScannerPivot?: boolean } = {}): Promise<IdentityReport> {
  const parsed = IdentityRequestSchema.parse(input);
  const internalDomains = (process.env.INTERNAL_DOMAINS ?? "").split(",");
  const gravatarApiKey = process.env.GRAVATAR_API_KEY?.trim() || undefined;
  const final = options.signal;
  const signal = options.budgetMs
    ? AbortSignal.any([AbortSignal.timeout(Math.max(0, options.budgetMs - FINAL_STAGE_RESERVE_MS)), ...(final ? [final] : [])])
    : final;
  const registrations = { enabled: parsed.includeRegistrations, signal };
  // user-scanner (username/email footprint + published emails/phones) shares the registration toggle.
  const userScanner = { enabled: parsed.includeRegistrations, signal, internalDomains };
  const data = await lookupIdentity(parsed, { internalDomains, signal, gravatarApiKey, registrations, userScanner });
  await enrichAccountActivity(data, { signal, internalDomains, includeSocialProviders: parsed.includeSocialProviders ?? parsed.includeAi });
  // Accounts linked to any input can publish contacts that lead to further evidence.
  await pivotPublishedContacts(data, { signal, internalDomains, gravatarApiKey, registrations, userScanner: options.userScannerPivot === false ? false : userScanner });
  // Accounts found by username/email join the platform nodes from the registration checks.
  linkPlatformsToProfiles(data);
  data.sources = mergeSources(data.sources);
  if (data.registrations?.skipped) data.notices.push(`${data.registrations.skipped} email/nomor tambahan tidak dicek registrasinya karena batas per pencarian; gunakan "Perluas dari node ini".`);
  attachBotAssessments(data);
  // Paid Apify actors (Instagram bot detector, Google Maps business listings, location profiling of TikTok/YouTube/
  // LinkedIn accounts and of the emails/phones via LinkedIn, WhatsApp and Telegram) share the paid-provider opt-in.
  const paidProviders = parsed.includeSocialProviders ?? parsed.includeAi;
  await Promise.all([checkAbuseReports(data, { signal: final }),
    ...(paidProviders ? [detectInstagramBots(data, { signal: final }), lookupMapsPlaces(data, { signal: final, internalDomains }),
      profileLocationsWithApify(data, { signal: final, internalDomains })] : [])]);
  markCombinedCorroboration(data);
  data.trust = assessIdentityTrust(data);
  if (parsed.includeAi) data.ai = await profileIdentityWithAi(data, { signal: final });
  return data;
}
