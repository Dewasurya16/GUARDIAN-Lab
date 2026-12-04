import type { z } from "zod";
import type { IdentityReport } from "@/features/identity-osint/types";
import { attachBotAssessments } from "@/features/identity-osint/bot-score";
import { assessIdentityTrust } from "@/features/identity-osint/trust-score";
import { markCombinedCorroboration } from "@/features/identity-osint/graph-evidence";
import { profileIdentityWithAi } from "@/lib/ai/identity-profiler";
import { checkAbuseReports } from "./abuse-reports";
import { detectInstagramBots } from "./instagram-bot-detector";
import { lookupMapsPlaces } from "./google-maps-places";
import { enrichAccountActivity } from "./account-activity";
import { IdentityRequestSchema, lookupIdentity } from "./identity-osint";
import { pivotPublishedContacts } from "./identity-pivot";
import { linkPlatformsToProfiles } from "./registration-check";
import { mergeSources } from "@/features/identity-osint/graph-merge";

/**
 * Full identity OSINT pipeline shared by the web route and the Telegram bot:
 * lookup (username and/or email and/or phone into one graph) → account enrichment →
 * published-contact pivot → bot scores → abuse reports → corroboration → trust score → optional AI.
 */
export async function runIdentityAnalysis(input: z.input<typeof IdentityRequestSchema>, options: { signal?: AbortSignal; userScannerPivot?: boolean } = {}): Promise<IdentityReport> {
  const parsed = IdentityRequestSchema.parse(input);
  const internalDomains = (process.env.INTERNAL_DOMAINS ?? "").split(",");
  const gravatarApiKey = process.env.GRAVATAR_API_KEY?.trim() || undefined;
  const { signal } = options;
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
  // Paid Apify actors (Instagram bot detector, Google Maps business listings) share the paid-provider opt-in.
  const paidProviders = parsed.includeSocialProviders ?? parsed.includeAi;
  await Promise.all([checkAbuseReports(data, { signal }),
    ...(paidProviders ? [detectInstagramBots(data, { signal }), lookupMapsPlaces(data, { signal, internalDomains })] : [])]);
  markCombinedCorroboration(data);
  data.trust = assessIdentityTrust(data);
  if (parsed.includeAi) data.ai = await profileIdentityWithAi(data, { signal });
  return data;
}
