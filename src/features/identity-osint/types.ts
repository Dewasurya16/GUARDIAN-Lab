export type IdentityKind = "username" | "email" | "phone";
export type EvidenceLevel = "input" | "candidate" | "published" | "metadata";

/** Contact text published by the account itself (profile email field, bio, Mastodon fields). Never inferred. */
export interface PublishedContact {
  kind: "email" | "phone";
  value: string;
  field: string;
  sourceUrl: string;
}

/**
 * A location value observed on one account or platform record, kept raw. Inference (city/country,
 * strength, confidence) happens in location.ts, never in the adapters.
 */
export interface NodeLocationSignal {
  /**
   * profile_location: location the account owner wrote on the profile (X, GitHub, LinkedIn, YouTube country).
   * platform_country: country the platform itself reports for the account (Instagram "Account based in", TikTok region).
   * geotag: place tagged on the account's own public posts or videos; `count` = number of posts.
   * post_country: country where the platform says the account's videos were made (TikTok); `count` = videos.
   * business_address: city of an address a business profile publishes (Instagram business, WhatsApp Business).
   *   Adapters keep the city only: no street, postal code or coordinates, since a home business lists a home.
   * bio: about/bio text that may name a place.
   */
  kind: "profile_location" | "platform_country" | "geotag" | "post_country" | "business_address" | "bio";
  /** The observed text, trimmed. */
  value: string;
  /** Structured parts when the source returns them; country may be a name or an ISO 3166-1 alpha-2 code. */
  city?: string;
  country?: string;
  count?: number;
  /** Who reported it, e.g. "Instagram (About)". */
  source: string;
}

export interface IdentityNode {
  /** Location values this account or platform record published (Apify actors, provider APIs). */
  locationSignals?: NodeLocationSignal[];
  botAssessment?: import("./bot-score").BotAssessment;
  publishedContacts?: PublishedContact[];
  activity?: AccountActivity;
  activityStatus?: { provider: "Apify / Instagram" | "TwitterAPI.io / X"; status: "ok" | "limited" | "missing_key" | "disabled" | "unavailable" | "not_found"; message: string };
  availability?: { status: "available" | "unverified"; reason: string; checkedAt: string };
  contributors?: { engine: "Maigret" | "Sherlock"; site: string; url: string; originalNodeId: string }[];
  /** Account found by user-scanner, with its cross-scan confidence and the profile metadata it returned. */
  userScanner?: UserScannerAccountInfo;
  /** Apify actor automation-lab/instagram-bot-detector (rule-based bot/fake-account risk). */
  instagramBot?: InstagramBotDetection;
  /** place: a public Google Maps business listing that publishes the same phone number or website domain. */
  place?: MapsPlace;
  id: string;
  label: string;
  /** platform: a site that reported an email/phone as registered (holehe/ignorant); no account URL is known. */
  kind: "target" | "profile" | "social" | "email" | "domain" | "phone_info" | "report" | "username" | "platform" | "place";
  evidence: EvidenceLevel;
  source: string;
  detail: string;
  url?: string;
}

export interface IdentityEdge {
  from: string;
  to: string;
  label: string;
  evidence: EvidenceLevel;
  sourceUrl?: string;
  checkedAt?: string;
}

export interface IdentitySource {
  name: string;
  status: "ok" | "empty" | "limited" | "unavailable" | "blocked";
  message: string;
}

export interface IdentityReport {
  /** Case reference and purpose the search was run for (absent on reports saved before it was required). */
  justification?: import("./justification").IdentityJustification;
  /** Tools the analyst selected for this search (absent on reports saved before the tool picker). */
  tools?: { selected: import("./tools").IdentityToolId[]; preset: import("./tools").IdentityToolPreset };
  filtering?: { checkedProfiles: number; removedProfiles: number; unverifiedProfiles: number; uncheckedProfiles: number };
  aggregation?: { inputProfiles: number; uniqueProfiles: number; duplicatesRemoved: number };
  /** Automatic expansion: contacts looked up, depth reached, extra accounts inspected, handles discovered. */
  pivot?: { emails: number; phones: number; skipped: number; depth?: number; inspected?: number; usernames?: number };
  /** Manual "expand from this node" searches merged into this graph. */
  expansions?: { nodeId: string; kind: IdentityKind; target: string; checkedAt: string; addedNodes: number }[];
  /** holehe/ignorant registration checks run in this request (budgeted) and platforms found. */
  registrations?: { emails: number; phones: number; platforms: number; skipped: number };
  /** user-scanner runs (username/email footprint, budgeted). */
  userScanner?: { runs: UserScannerRun[]; skipped: number };
  /** Google Maps business-listing lookup (Apify compass/crawler-google-places). */
  maps?: { searches: { kind: "phone" | "domain"; query: string; nodeId: string; matched: number }[]; places: number; discarded: number; runId?: string };
  /** Extra inputs searched together with the primary target and merged into the same graph. */
  combined?: { inputs: { kind: "email" | "phone"; value: string; nodeId: string }[]; corroborated: string[] };
  abuse?: AbuseCheck;
  trust?: import("./trust-score").TrustAssessment;
  checks?: { engine: "Maigret" | "Sherlock"; site: string; url: string; status: "Claimed" | "Available" | "Unknown" | "Illegal" }[];
  ai?: IdentityAiReport;
  kind: IdentityKind;
  target: string;
  checkedAt: string;
  nodes: IdentityNode[];
  edges: IdentityEdge[];
  sources: IdentitySource[];
  notices: string[];
  searches: { label: string; url: string }[];
}

export interface AccountActivity {
  duplicatePercent?: number | null;
  duplicateSampleSize?: number;
  source: string;
  sourceUrl: string;
  checkedAt: string;
  createdAt: string | null;
  createdAtPrecision?: "instant" | "month";
  accountAgeDays: number | null;
  totalPosts: number | null;
  sampleKind: "posts" | "activity_events";
  sampleSize: number;
  windowHours: number;
  postsPerDay: number | null;
  medianIntervalMinutes: number | null;
  intervalVariation: number | null;
  sampledTimestamps: string[];
  limitations: string[];
}

export interface AccountAiAnalysis {
  nodeId: string;
  verdict: "bot" | "real" | "insufficient_data";
  botScore: number | null;
  confidence: "low" | "medium";
  reason: string;
  evidenceIds: string[];
  factors: { factor: "posting_count" | "account_age" | "frequency" | "regularity"; score: number | null; explanation: string }[];
}

export interface IdentityAiReport {
  status: "completed" | "unavailable" | "skipped";
  provider?: "groq" | "ollama";
  model?: string;
  message: string;
  evidence: { id: string; nodeId: string; sourceUrl: string; observation: string; engine?: string; status?: string; activity?: AccountActivity }[];
  profile?: {
    summary: string;
    evidenceIds: string[];
    confidence: "low" | "medium";
    observations: { text: string; evidenceIds: string[] }[];
    reviews: { nodeId: string; verdict: "profile_supported" | "needs_review" | "insufficient_evidence"; reason: string; evidenceIds: string[] }[];
    limitations: string[];
    consolidations?: { nodeId: string; decision: "same_account" | "needs_review"; reason: string; evidenceIds: string[] }[];
    accountAnalyses?: AccountAiAnalysis[];
  };
}

/** A match in an abuse/spam/threat report database. Not a criminal record. */
export interface AbuseHit {
  subjectNodeId: string;
  subject: "username" | "email" | "domain";
  source: "StopForumSpam" | "URLhaus" | "ThreatFox" | "Domain sekali pakai";
  /** strong: tied to this exact email/domain; weak: a username others may share. */
  strength: "strong" | "weak";
  frequency?: number;
  confidence?: number;
  lastSeen?: string | null;
  detail: string;
  url?: string;
}

export interface AbuseCheck {
  /** Number of subjects (username/email/domain) a source could actually check. */
  checked: number;
  hits: AbuseHit[];
  /** True when the username/email check itself (StopForumSpam) failed; only domain sources answered. */
  incomplete?: boolean;
}

/** user-scanner cross-scan rating: confirmed = the target's own profile pointed here (verified link/handle). */
export type UserScannerConfidence = "confirmed" | "likely" | "candidate" | "conflicting";
export interface UserScannerAccountInfo {
  site: string;
  username: string;
  confidence: UserScannerConfidence | null;
  pivotSource: string | null;
  metadata: Record<string, string>;
}
export interface UserScannerRun {
  kind: "username" | "email";
  target: string;
  nodeId: string;
  status: "ok" | "failed" | "missing";
  checked: number;
  found: number;
  registered: number;
  errors: number;
  emails: number;
  phones: number;
}

/** Result of automation-lab/instagram-bot-detector for one Instagram profile (botScore scaled to 0–100). */
export interface InstagramBotDetection {
  status: "ok" | "not_found" | "private" | "error";
  botScore: number | null;
  riskLevel: "low" | "medium" | "high" | null;
  isLikelyBot: boolean | null;
  /** 0–1 evidence coverage reported by the actor. */
  confidence: number | null;
  /** reasonTags plus the actor's postFrequencySignals. */
  reasonTags: string[];
  displayName: string | null;
  metrics: { followers: number | null; following: number | null; postsCount: number | null; engagementRate: number | null; followerFollowingRatio: number | null;
    recentPostsSampled: number | null; avgLikes: number | null; avgComments: number | null; isVerified: boolean | null; isPrivate: boolean | null; hasDefaultProfilePic: boolean | null };
  sampledAt: string;
  source: "Apify / automation-lab~instagram-bot-detector";
}

/** Google Maps business listing matched to a phone number or email domain in the graph. Business data only. */
export interface MapsPlace {
  name: string;
  category: string | null;
  address: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  countryCode: string | null;
  lat: number;
  lng: number;
  phone: string | null;
  website: string | null;
  rating: number | null;
  reviewsCount: number | null;
  /** The listing has not been claimed by its owner on Google (unverified business profile). */
  unclaimed: boolean | null;
  closed: "permanent" | "temporary" | null;
  mapsUrl: string;
  matchedBy: "phone" | "domain";
  /** Phone (E.164) or domain that matched. */
  matchedValue: string;
  scrapedAt: string;
  source: "Apify / compass~crawler-google-places";
}
