import { describe, expect, it } from "vitest";
import type { AbuseHit, IdentityNode, IdentityReport, InstagramBotDetection, MapsPlace } from "@/features/identity-osint/types";
import { assessIdentityTrust, type TrustAssessment } from "@/features/identity-osint/trust-score";
import { buildIdentityProfile, KIND_LABEL, platformCategory, STRENGTH_LABEL } from "@/features/identity-osint/profile";
import { calculateBotScore } from "@/features/identity-osint/bot-score";

const node = (id: string, kind: IdentityNode["kind"], label: string, extra: Partial<IdentityNode> = {}): IdentityNode => ({ id, label, kind, evidence: "candidate", source: "Test", detail: "", ...extra });
/** A reachable account found by a username sweep: valid, but only a username match until a source corroborates it. */
const account = (id: string, extra: Partial<IdentityNode> = {}): IdentityNode => node(id, "profile", id, { source: "Maigret", url: `https://${id}.example/jane`,
  availability: { status: "available", reason: "", checkedAt: "2026-12-01T00:00:00Z" }, ...extra });
const published = (id: string, extra: Partial<IdentityNode> = {}) => account(id, { evidence: "published", ...extra });
const scanned = (site: string, confidence: "confirmed" | "likely" | "candidate" | "conflicting" | null, metadata: Record<string, string> = {}, username = "jane") =>
  ({ userScanner: { site, username, confidence, pivotSource: null, metadata } });
const instagram = (botScore: number, isLikelyBot: boolean, riskLevel: "low" | "medium" | "high", displayName: string | null = null): { instagramBot: InstagramBotDetection } => ({ instagramBot: { status: "ok", botScore, riskLevel, isLikelyBot,
  confidence: 0.9, reasonTags: [], displayName, metrics: { followers: null, following: null, postsCount: null, engagementRate: null, followerFollowingRatio: null, recentPostsSampled: null, avgLikes: null, avgComments: null,
    isVerified: null, isPrivate: null, hasDefaultProfilePic: null }, sampledAt: "", source: "Apify / automation-lab~instagram-bot-detector" } });
const hit = (subjectNodeId: string, source: AbuseHit["source"], strength: AbuseHit["strength"], subject: AbuseHit["subject"] = "email"): AbuseHit => ({ subjectNodeId, subject, source, strength, detail: "" });
const mapsPlace = (extra: Partial<MapsPlace> = {}): MapsPlace => ({ name: "Toko Contoh", category: "Toko", address: "Jl. Contoh 1, Jakarta", countryCode: "ID", lat: -6.2, lng: 106.8, phone: "+6281234567890", website: null, rating: 4.5,
  reviewsCount: 12, unclaimed: false, closed: null, mapsUrl: "https://maps.google.com/?cid=1", matchedBy: "phone", matchedValue: "+6281234567890", scrapedAt: "2026-12-01T00:00:00Z", source: "Apify / compass~crawler-google-places", ...extra });
const placeNode = (id = "place-1", extra: Partial<MapsPlace> = {}) => node(id, "place", extra.name ?? "Toko Contoh", { evidence: "published", source: "Google Maps (Apify)", place: mapsPlace(extra) });

function report(nodes: IdentityNode[], extra: Partial<IdentityReport> = {}): IdentityReport {
  return { kind: "username", target: "jane", checkedAt: "2026-12-01T00:00:00Z", sources: [], notices: [], searches: [], edges: [], abuse: { checked: 2, hits: [] }, ...extra,
    nodes: [node("target", "target", extra.target ?? "jane", { evidence: "input", source: "Input" }), ...nodes] };
}
/** Same report with the trust assessment attached, as the API returns it. */
const assessed = (input: IdentityReport): IdentityReport => ({ ...input, trust: assessIdentityTrust(input) });
const five = () => ["a", "b", "c", "d", "e"].map(id => published(id));
const tones = (input: IdentityReport) => buildIdentityProfile(input).findings.map(f => f.tone);
const finding = (input: IdentityReport, start: string) => buildIdentityProfile(input).findings.filter(f => f.text.startsWith(start));

describe("platformCategory", () => {
  it.each([
    ["Instagram", "Media sosial"], ["TikTok", "Media sosial"], ["Mastodon", "Media sosial"],
    ["Telegram", "Pesan & komunitas"], ["Reddit", "Pesan & komunitas"], ["Discord", "Pesan & komunitas"],
    ["GitHub", "Developer & teknologi"], ["GitLab", "Developer & teknologi"], ["Kaggle", "Developer & teknologi"],
    ["LinkedIn", "Profesional & bisnis"], ["Gravatar", "Profesional & bisnis"], ["Medium", "Profesional & bisnis"],
    ["YouTube", "Video, musik & streaming"], ["Spotify", "Video, musik & streaming"], ["Twitch", "Video, musik & streaming"],
    ["Steam", "Game"], ["Roblox", "Game"], ["Lichess", "Game"],
    ["Tokopedia", "Belanja & keuangan"], ["Shopee", "Belanja & keuangan"], ["PayPal", "Belanja & keuangan"],
  ])("puts %s under %s", (site, category) => {
    expect(platformCategory(site)).toBe(category);
  });
  it("matches case-insensitively", () => {
    expect(platformCategory("GITHUB")).toBe("Developer & teknologi");
    expect(platformCategory("instagram")).toBe("Media sosial");
  });
  it("falls back to the URL when the site name says nothing", () => {
    expect(platformCategory("Maigret", "https://github.com/")).toBe("Developer & teknologi");
    expect(platformCategory("X", "https://x.com/")).toBe("Media sosial");
    expect(platformCategory("Telegram channel", "https://t.me/")).toBe("Pesan & komunitas");
    expect(platformCategory("Chess", "https://www.chess.com/")).toBe("Game");
  });
  it("returns Lainnya for an unknown platform, with or without a URL", () => {
    expect(platformCategory("Contoh")).toBe("Lainnya");
    expect(platformCategory("Contoh", null)).toBe("Lainnya");
    expect(platformCategory("Contoh", "https://contoh.example/")).toBe("Lainnya");
    expect(platformCategory("", "")).toBe("Lainnya");
  });
  it("does not mistake look-alike hosts for another platform", () => {
    // about.me contains "t.me" and netflix.com ends in "x.com".
    expect(platformCategory("About.me", "https://about.me/")).toBe("Media sosial");
    expect(platformCategory("Netflix", "https://www.netflix.com/")).toBe("Lainnya");
  });
});

describe("buildIdentityProfile — accounts", () => {
  const mixed = () => report([
    account("unverified", { availability: { status: "unverified", reason: "", checkedAt: "" }, url: "https://steamcommunity.com/id/jane" }),
    account("username-only-2", { url: "https://www.youtube.com/@jane" }),
    account("username-only-1", { url: "https://t.me/jane", contributors: [{ engine: "Maigret", site: "Telegram", url: "https://t.me/jane", originalNodeId: "maigret-3" }] }),
    account("likely", { url: "https://gitlab.com/jane", ...scanned("GitLab", "likely") }),
    account("published", { evidence: "published", url: "https://www.instagram.com/jane/", availability: { status: "unverified", reason: "", checkedAt: "" } }),
    account("confirmed", { url: "https://github.com/jane", ...scanned("GitHub", "confirmed") }),
  ]);

  it("classifies each account as corroborated, username-only or unverified", () => {
    const strengths = Object.fromEntries(buildIdentityProfile(mixed()).accounts.map(a => [a.id, a.strength]));
    expect(strengths).toEqual({ confirmed: "corroborated", likely: "corroborated", published: "corroborated", "username-only-1": "username_only", "username-only-2": "username_only", unverified: "unverified" });
  });
  it("treats a candidate or conflicting user-scanner rating as a username-only match", () => {
    const profile = buildIdentityProfile(report([account("cand", scanned("Reddit", "candidate")), account("conf", scanned("Quora", "conflicting")), account("none", scanned("Disqus", null))]));
    expect(profile.accounts.map(a => a.strength)).toEqual(["username_only", "username_only", "username_only"]);
    // A page that could not be reached stays unverified even when user-scanner rated it.
    const unreachable = account("x", { availability: { status: "unverified", reason: "", checkedAt: "" }, ...scanned("Reddit", "likely") });
    expect(buildIdentityProfile(report([unreachable])).accounts[0]!.strength).toBe("unverified");
  });
  it("sorts corroborated accounts first, then username-only, then unverified, each by site name", () => {
    const profile = buildIdentityProfile(mixed());
    expect(profile.accounts.map(a => a.site)).toEqual(["GitHub", "GitLab", "instagram.com", "Telegram", "youtube.com", "steamcommunity.com"]);
    expect(profile.accounts.map(a => a.strength)).toEqual(["corroborated", "corroborated", "corroborated", "username_only", "username_only", "unverified"]);
  });
  it("counts accounts per strength", () => {
    expect(buildIdentityProfile(mixed()).accountStats).toEqual({ total: 6, corroborated: 3, username_only: 2, unverified: 1 });
    expect(buildIdentityProfile(report([])).accountStats).toEqual({ total: 0, corroborated: 0, username_only: 0, unverified: 0 });
  });
  it("takes the site from user-scanner, then the engine contributor, then the URL host, then the source", () => {
    const profile = buildIdentityProfile(report([
      account("a", { url: "https://example.org/jane", contributors: [{ engine: "Sherlock", site: "Contributor", url: "https://example.org/jane", originalNodeId: "s-1" }], ...scanned("Scanner", "confirmed") }),
      account("b", { url: "https://example.org/jane", contributors: [{ engine: "Sherlock", site: "Contributor", url: "https://example.org/jane", originalNodeId: "s-1" }] }),
      account("c", { url: "https://www.example.org/jane" }),
      account("d", { url: undefined, source: "Sherlock" }),
    ]));
    expect(Object.fromEntries(profile.accounts.map(a => [a.id, a.site]))).toEqual({ a: "Scanner", b: "Contributor", c: "example.org", d: "Sherlock" });
  });
  it("carries handle, confidence, name, automation score and Instagram result of each account", () => {
    const automation = { ...calculateBotScore({ ageDays: 400, postsPerDay: 10, intervalCv: 0.5, duplicatePercent: 0, sampleSize: 30, windowHours: 48 }), score: 42 };
    const ig = instagram(20, false, "low", "Jane on IG");
    const profile = buildIdentityProfile(report([
      account("gh", { label: "GitHub", url: "https://github.com/jane", botAssessment: automation, ...scanned("GitHub", "confirmed", { fullname: "Jane Doe" }, "jane-dev") }),
      published("ig", { label: "Instagram", url: "https://www.instagram.com/jane/", ...ig }),
      account("plain", { label: "Contoh" }),
    ]));
    const byId = Object.fromEntries(profile.accounts.map(a => [a.id, a]));
    expect(byId.gh).toMatchObject({ site: "GitHub", handle: "jane-dev", url: "https://github.com/jane", confidence: "confirmed", name: "Jane Doe", automation: 42, instagram: null, source: "Maigret", category: "Developer & teknologi" });
    expect(byId.ig).toMatchObject({ site: "instagram.com", handle: "Instagram", confidence: null, name: "Jane on IG", automation: null, instagram: ig.instagramBot, category: "Media sosial" });
    expect(byId.plain).toMatchObject({ handle: "Contoh", confidence: null, name: null, automation: null, instagram: null, category: "Lainnya" });
  });
  it("only exposes http(s) account URLs", () => {
    const profile = buildIdentityProfile(report([account("a", { url: "javascript:alert(1)" }), account("b", { url: undefined }), account("c", { url: "HTTPS://Example.org/jane" })]));
    expect(Object.fromEntries(profile.accounts.map(a => [a.id, a.url]))).toEqual({ a: null, b: null, c: "HTTPS://Example.org/jane" });
  });
  it("tallies platform categories of reachable accounts only", () => {
    const profile = buildIdentityProfile(mixed());
    // GitHub + GitLab; Instagram; Telegram; YouTube. The unverified Steam account is left out.
    expect(profile.categories).toEqual([
      { value: "Developer & teknologi", count: 2, sources: ["GitHub", "GitLab"] },
      { value: "Media sosial", count: 1, sources: ["instagram.com"] },
      { value: "Pesan & komunitas", count: 1, sources: ["Telegram"] },
      { value: "Video, musik & streaming", count: 1, sources: ["youtube.com"] },
    ]);
    expect(profile.accounts.find(a => a.id === "unverified")!.category).toBe("Game");
  });
  it("labels kinds and strengths in Indonesian", () => {
    expect(KIND_LABEL).toEqual({ username: "Username", email: "Email", phone: "Nomor telepon" });
    expect(STRENGTH_LABEL).toEqual({ corroborated: "Dikuatkan sumber", username_only: "Hanya kecocokan username", unverified: "Belum terverifikasi" });
  });
});

describe("buildIdentityProfile — names, usernames, locations and organizations", () => {
  it("merges names case-insensitively, keeps the first spelling and counts each profile", () => {
    const profile = buildIdentityProfile(report([
      account("gh", scanned("GitHub", "confirmed", { name: "Jane Doe" })),
      account("gl", scanned("GitLab", "likely", { fullname: "jane   doe " })),
      account("rd", scanned("Reddit", null, { display_name: "Janet" })),
      published("ig", instagram(10, false, "low", "JANE DOE")),
    ]));
    expect(profile.names).toEqual([{ value: "Jane Doe", count: 3, sources: ["GitHub", "GitLab", "Instagram"] }, { value: "Janet", count: 1, sources: ["Reddit"] }]);
  });
  it("sorts tallies by count, then alphabetically, and lists each source once", () => {
    const profile = buildIdentityProfile(report([
      account("a", scanned("SiteA", null, { name: "Zed" })), account("b", scanned("SiteB", null, { name: "Amy" })),
      account("c", scanned("SiteC", null, { name: "Bob" })), account("d", scanned("SiteC", null, { name: "bob" })),
    ]));
    expect(profile.names).toEqual([{ value: "Bob", count: 2, sources: ["SiteC"] }, { value: "Amy", count: 1, sources: ["SiteB"] }, { value: "Zed", count: 1, sources: ["SiteA"] }]);
  });
  it("ignores empty names and returns no names without metadata", () => {
    expect(buildIdentityProfile(report([account("a", scanned("SiteA", null, { name: "   " })), account("b"), published("ig", instagram(10, false, "low"))])).names).toEqual([]);
  });
  it("tallies usernames from the input, user-scanner accounts and username nodes", () => {
    const profile = buildIdentityProfile(report([
      account("gh", scanned("GitHub", "confirmed", {}, "jane")), account("gl", scanned("GitLab", "likely", {}, "Jane")), account("rd", scanned("Reddit", null, {}, "jane_doe")),
      node("username-1", "username", "jdoe", { evidence: "published", source: "Profil publik" }), node("username-2", "username", "JANE_DOE", { evidence: "published", source: "Gravatar" }),
    ]));
    expect(profile.usernames).toEqual([
      { value: "jane", count: 3, sources: ["Input analis", "GitHub", "GitLab"] },
      { value: "jane_doe", count: 2, sources: ["Reddit", "Gravatar"] },
      { value: "jdoe", count: 1, sources: ["Profil publik"] },
    ]);
  });
  it("lists locations stated by accounts or platforms (Apify/providers), but not places visited in geotags", () => {
    const profile = buildIdentityProfile(report([
      published("li", { locationSignals: [{ kind: "profile_location", value: "Bandung, Jawa Barat", source: "LinkedIn (lokasi profil)" }] }),
      published("ig", { locationSignals: [{ kind: "platform_country", value: "Indonesia", source: "Instagram (About)" }, { kind: "geotag", value: "Pantai Kuta, Bali", count: 3, source: "Instagram (geotag posting)" }] }),
      node("wa", "platform", "WhatsApp Business", { evidence: "candidate", source: "Apify / WhatsApp",
        locationSignals: [{ kind: "business_address", value: "Malang, Indonesia", city: "Malang", country: "Indonesia", source: "WhatsApp Business (alamat)" }] }),
    ]));
    const values = profile.locations.map(l => l.value);
    expect(values).toEqual(expect.arrayContaining(["Bandung, Jawa Barat", "Indonesia", "Malang, Indonesia"]));
    expect(values).not.toContain("Pantai Kuta, Bali");
    expect(profile.locations.find(l => l.value === "Indonesia")?.sources).toEqual(["Instagram (About)"]);
  });
  it("does not list an email or phone target as a username", () => {
    const email = buildIdentityProfile(report([account("gh", scanned("GitHub", "confirmed", {}, "jane"))], { kind: "email", target: "jane@example.org" }));
    expect(email.usernames).toEqual([{ value: "jane", count: 1, sources: ["GitHub"] }]);
    expect(buildIdentityProfile(report([], { kind: "phone", target: "+6281234567890" })).usernames).toEqual([]);
  });
  it("tallies locations and organizations from profile metadata and Google Maps listings", () => {
    const profile = buildIdentityProfile(report([
      account("gh", scanned("GitHub", "confirmed", { location: "Jakarta", company: "Acme" })),
      account("gl", scanned("GitLab", "likely", { city: "jakarta", organization: "ACME" })),
      account("rd", scanned("Reddit", null, { country: "Indonesia" })),
      placeNode("place-1", { name: "Toko Contoh", address: "Jl. Contoh 1, Jakarta" }),
    ]));
    expect(profile.locations).toEqual([
      { value: "Jakarta", count: 2, sources: ["GitHub", "GitLab"] },
      { value: "Indonesia", count: 1, sources: ["Reddit"] },
      { value: "Jl. Contoh 1, Jakarta", count: 1, sources: ["Google Maps"] },
    ]);
    expect(profile.organizations).toEqual([{ value: "Acme", count: 2, sources: ["GitHub", "GitLab"] }, { value: "Toko Contoh", count: 1, sources: ["Google Maps"] }]);
  });
  it("shortens very long values to 120 characters", () => {
    const profile = buildIdentityProfile(report([account("a", scanned("SiteA", null, { location: "x".repeat(200) }))]));
    expect(profile.locations[0]!.value).toHaveLength(120);
  });
  it("collects up to 8 bios, each cut to 280 characters, with the account that published it", () => {
    const withBio = (i: number, bio: string) => account(`bio-${i}`, scanned(`Site${i}`, null, { bio }));
    const profile = buildIdentityProfile(report([withBio(0, "b".repeat(300)), ...Array.from({ length: 9 }, (_, i) => withBio(i + 1, `Bio ${i + 1}`)), account("none")]));
    expect(profile.bios).toHaveLength(8);
    expect(profile.bios[0]).toEqual({ text: "b".repeat(280), account: "Site0" });
    expect(profile.bios[1]).toEqual({ text: "Bio 1", account: "Site1" });
  });
});

describe("buildIdentityProfile — emails and phones", () => {
  const MX_MISSING = "Domain mailinator.com tidak memiliki record MX.";
  const MX_PRESENT = "Domain example.org memiliki 1 record MX (mx.example.org), sehingga dapat menerima email. Ini tidak membuktikan mailbox tertentu ada.";

  it("flags a reported, disposable email on a domain without MX, and leaves a clean email unflagged", () => {
    const profile = buildIdentityProfile(report([
      node("email-1", "email", "Jane@Mailinator.com", { evidence: "published", source: "Profil publik" }),
      node("domain-1", "domain", "mailinator.com", { evidence: "metadata", source: "DNS MX", detail: MX_MISSING }),
      node("email-2", "email", "jane@example.org", { evidence: "input", source: "Input gabungan" }),
      node("domain-2", "domain", "example.org", { evidence: "metadata", source: "DNS MX", detail: MX_PRESENT }),
    ], { abuse: { checked: 3, hits: [hit("email-1", "StopForumSpam", "strong"), hit("domain-1", "Domain sekali pakai", "weak", "domain")] } }));
    expect(profile.emails).toEqual([
      { value: "Jane@Mailinator.com", domain: "mailinator.com", origin: "Dipublikasikan sumber", source: "Profil publik", flags: ["Dilaporkan di StopForumSpam", "Email sekali pakai", "Domain tanpa MX"] },
      { value: "jane@example.org", domain: "example.org", origin: "Input analis", source: "Input gabungan", flags: [] },
    ]);
  });
  it("flags each reporting source once and applies a domain report to the email on that domain", () => {
    const profile = buildIdentityProfile(report([
      node("email-1", "email", "jane@bad.example", { evidence: "published" }), node("domain-1", "domain", "bad.example", { evidence: "metadata" }),
      node("email-2", "email", "jane@good.example", { evidence: "published" }), node("domain-2", "domain", "good.example", { evidence: "metadata" }),
    ], { abuse: { checked: 4, hits: [hit("email-1", "StopForumSpam", "strong"), hit("email-1", "StopForumSpam", "strong"), hit("domain-1", "URLhaus", "strong", "domain"), hit("domain-1", "ThreatFox", "weak", "domain")] } }));
    expect(profile.emails.map(e => e.flags)).toEqual([["Dilaporkan di StopForumSpam", "Dilaporkan di URLhaus", "Dilaporkan di ThreatFox"], []]);
    expect(profile.reports).toHaveLength(4);
  });
  it("lists the target first for an email target, with its own flags", () => {
    const input = report([node("domain-1", "domain", "mailinator.com", { evidence: "metadata", detail: MX_MISSING }), node("email-1", "email", "other@example.org", { evidence: "published", source: "Gravatar" })],
      { kind: "email", target: "jane@mailinator.com", abuse: { checked: 2, hits: [hit("target", "StopForumSpam", "strong")] } });
    expect(buildIdentityProfile(input).emails).toEqual([
      { value: "jane@mailinator.com", domain: "mailinator.com", origin: "Input analis", source: "Input", flags: ["Dilaporkan di StopForumSpam", "Domain tanpa MX"] },
      { value: "other@example.org", domain: "example.org", origin: "Dipublikasikan sumber", source: "Gravatar", flags: [] },
    ]);
  });
  it("does not treat a username or phone target as an email", () => {
    expect(buildIdentityProfile(report([])).emails).toEqual([]);
    expect(buildIdentityProfile(report([], { kind: "phone", target: "+6281234567890" })).emails).toEqual([]);
  });
  it("lists the phone target with its numbering-plan metadata, and other phones without it", () => {
    const profile = buildIdentityProfile(report([
      node("phoneinfo-1", "phone_info", "Indonesia · Seluler", { evidence: "metadata", source: "libphonenumber" }),
      node("phone-1", "phone_info", "+6289876543210", { evidence: "published", source: "Profil publik" }),
      node("phone-2", "phone_info", "+6285551234567", { evidence: "input", source: "Input gabungan" }),
    ], { kind: "phone", target: "+6281234567890" }));
    expect(profile.phones).toEqual([
      { value: "+6281234567890", origin: "Input analis", source: "Input", info: "Indonesia · Seluler" },
      { value: "+6289876543210", origin: "Dipublikasikan sumber", source: "Profil publik", info: null },
      { value: "+6285551234567", origin: "Input analis", source: "Input gabungan", info: null },
    ]);
  });
  it("leaves the metadata empty when the phone target has no metadata node, and lists no phone for a username target", () => {
    expect(buildIdentityProfile(report([], { kind: "phone", target: "+6281234567890" })).phones).toEqual([{ value: "+6281234567890", origin: "Input analis", source: "Input", info: null }]);
    expect(buildIdentityProfile(report([node("phoneinfo-1", "phone_info", "Indonesia · Seluler", { evidence: "metadata" })])).phones).toEqual([]);
  });
});

describe("buildIdentityProfile — platforms, places, reports and sources", () => {
  it("lists registered platforms alphabetically", () => {
    const profile = buildIdentityProfile(report(["Spotify", "adobe", "Zoom", "Discord"].map((label, i) => node(`platform-${i}`, "platform", label)), { kind: "email", target: "jane@example.org" }));
    expect(profile.registeredPlatforms).toEqual(["adobe", "Discord", "Spotify", "Zoom"]);
    expect(buildIdentityProfile(report([])).registeredPlatforms).toEqual([]);
  });
  it("returns the Google Maps listings in the graph and skips place nodes without listing data", () => {
    const profile = buildIdentityProfile(report([placeNode("place-1", { name: "Toko A" }), node("place-broken", "place", "Tanpa data"), placeNode("place-2", { name: "Toko B", unclaimed: true })]));
    expect(profile.places).toEqual([mapsPlace({ name: "Toko A" }), mapsPlace({ name: "Toko B", unclaimed: true })]);
  });
  it("passes the abuse hits through as reports", () => {
    const hits = [hit("target", "StopForumSpam", "weak", "username")];
    expect(buildIdentityProfile(report([], { abuse: { checked: 1, hits } })).reports).toEqual(hits);
    expect(buildIdentityProfile(report([], { abuse: undefined })).reports).toEqual([]);
  });
  it("counts the sources that answered", () => {
    const sources = [{ name: "Maigret", status: "ok" as const, message: "" }, { name: "Sherlock", status: "empty" as const, message: "" }, { name: "DNS MX", status: "ok" as const, message: "" }, { name: "Apify", status: "blocked" as const, message: "" }];
    expect(buildIdentityProfile(report([], { sources })).sources).toEqual({ ok: 2, total: 4 });
  });
  it("copies kind, target and check time from the report", () => {
    expect(buildIdentityProfile(report([], { kind: "email", target: "jane@example.org" }))).toMatchObject({ kind: "email", target: "jane@example.org", checkedAt: "2026-12-01T00:00:00Z" });
  });
  it("exposes the trust assessment and its risk indices", () => {
    const input = assessed(report(five()));
    const profile = buildIdentityProfile(input);
    expect(profile.trust).toBe(input.trust);
    expect(profile.risks).toEqual({ scam: { score: 0, level: "rendah", signals: [] }, bot: { score: 0, level: "rendah", signals: [] } });
  });
});

describe("buildIdentityProfile — findings", () => {
  it("marks a high scam signal critical and a lower one a warning, before any other finding", () => {
    const input = assessed(report(five(), { abuse: { checked: 2, hits: [hit("target", "StopForumSpam", "strong"), hit("target", "StopForumSpam", "weak", "username")] } }));
    const profile = buildIdentityProfile(input);
    expect(profile.findings.slice(0, 2)).toEqual([
      { tone: "critical", text: expect.stringMatching(/^Email\/domain dilaporkan: /) },
      { tone: "warning", text: expect.stringMatching(/^Kecocokan laporan lemah: /) },
    ]);
  });
  it("marks a flagged Instagram account critical, once, and medium Instagram risk a warning", () => {
    const flagged = assessed(report([...five(), published("ig", instagram(85, true, "high"))]));
    expect(finding(flagged, "Bot Instagram terdeteksi (Apify)")).toEqual([{ tone: "critical", text: expect.stringContaining("85/100") }]);
    const medium = assessed(report([...five(), published("ig", instagram(60, false, "medium"))]));
    expect(finding(medium, "Instagram risiko sedang")).toEqual([{ tone: "warning", text: expect.stringContaining("60/100") }]);
    // The Instagram deduction repeats the bot signal, so it is not listed a second time.
    expect(medium.trust!.adjustments.map(a => a.key)).toEqual(["instagram_bot"]);
    expect(finding(medium, "Bot Instagram terdeteksi (Apify)")).toEqual([]);
  });
  it("lists the user-scanner deduction as a warning", () => {
    const run = { kind: "username" as const, target: "jane", nodeId: "target", status: "ok" as const, checked: 120, found: 0, registered: 0, errors: 0, emails: 0, phones: 0 };
    const input = assessed(report(five(), { userScanner: { runs: [run], skipped: 0 } }));
    expect(finding(input, "Tidak terdeteksi user-scanner")).toEqual([{ tone: "warning", text: expect.stringContaining("120 situs") }]);
  });
  it("leaves the Google Maps mitigation out of the findings", () => {
    const input = assessed(report([...five(), placeNode()], { abuse: { checked: 2, hits: [hit("target", "StopForumSpam", "weak", "username")] } }));
    expect(input.trust!.risks.scam.signals.map(s => s.points)).toEqual([15, -10]);
    expect(finding(input, "Listing bisnis terverifikasi")).toEqual([]);
    expect(finding(input, "Kecocokan laporan lemah")).toHaveLength(1);
  });
  it("reports corroborated accounts as good and username-only accounts as neutral", () => {
    const input = assessed(report([published("a"), published("b"), account("c"), account("d"), account("e")]));
    expect(finding(input, "2 akun dikuatkan sumber")).toEqual([{ tone: "good", text: expect.any(String) }]);
    expect(finding(input, "3 akun hanya cocok pada username")).toEqual([{ tone: "neutral", text: expect.any(String) }]);
    const none = buildIdentityProfile(assessed(report([])));
    expect(none.findings.some(f => /akun dikuatkan sumber|hanya cocok pada username/.test(f.text))).toBe(false);
  });
  it("reports one consistent name as good and several different names as neutral", () => {
    const consistent = report([account("gh", scanned("GitHub", "confirmed", { name: "Jane Doe" })), account("gl", scanned("GitLab", "likely", { name: "jane doe" }))]);
    expect(finding(consistent, "Nama \"Jane Doe\" konsisten pada 2 profil")).toEqual([{ tone: "good", text: "Nama \"Jane Doe\" konsisten pada 2 profil." }]);
    const different = report([account("gh", scanned("GitHub", "confirmed", { name: "Jane Doe" })), account("gl", scanned("GitLab", "likely", { name: "jane doe" })), account("rd", scanned("Reddit", null, { name: "Ken" }))]);
    expect(finding(different, "2 nama berbeda")).toEqual([{ tone: "neutral", text: "2 nama berbeda muncul pada profil; yang paling sering: Jane Doe (2 profil)." }]);
    // A single name seen once is not a finding.
    const single = buildIdentityProfile(report([account("gh", scanned("GitHub", "confirmed", { name: "Jane Doe" }))]));
    expect(single.findings.some(f => /Nama|nama/.test(f.text))).toBe(false);
  });
  it("reports registered platforms (first six named) and Google Maps listings as neutral", () => {
    const names = ["Adobe", "Discord", "Ebay", "Imgur", "Pinterest", "Spotify", "Zoom"];
    const input = report([...names.map((label, i) => node(`platform-${i}`, "platform", label)), placeNode()], { kind: "email", target: "jane@example.org" });
    expect(finding(input, "Email/nomor terdaftar")).toEqual([{ tone: "neutral", text: "Email/nomor terdaftar di 7 platform (Adobe, Discord, Ebay, Imgur, Pinterest, Spotify, …)." }]);
    expect(finding(input, "1 listing bisnis Google Maps")).toEqual([{ tone: "neutral", text: expect.stringContaining("bukan posisi seseorang") }]);
    const few = report(names.slice(0, 2).map((label, i) => node(`platform-${i}`, "platform", label)), { kind: "email", target: "jane@example.org" });
    expect(finding(few, "Email/nomor terdaftar")[0]!.text).toBe("Email/nomor terdaftar di 2 platform (Adobe, Discord).");
  });
  it("reports a clean abuse check as good only when a check ran and found nothing", () => {
    const clean = "Tidak ada laporan penyalahgunaan pada 2 pemeriksaan";
    expect(finding(assessed(report(five())), clean)).toEqual([{ tone: "good", text: expect.stringContaining("bukan pemeriksaan catatan kriminal") }]);
    const noLaporan = (input: IdentityReport) => buildIdentityProfile(input).findings.filter(f => f.text.startsWith("Tidak ada laporan"));
    expect(noLaporan(assessed(report(five(), { abuse: { checked: 2, hits: [hit("target", "StopForumSpam", "weak", "username")] } })))).toEqual([]);
    expect(noLaporan(assessed(report(five(), { abuse: { checked: 0, hits: [] } })))).toEqual([]);
    expect(noLaporan(assessed(report(five(), { abuse: undefined })))).toEqual([]);
    // Without a trust assessment the profile makes no statement about reports.
    expect(noLaporan(report(five()))).toEqual([]);
  });
  it("gives a clean, corroborated identity only good findings", () => {
    expect(tones(assessed(report(five())))).toEqual(["good", "good"]);
  });
  it("orders findings from risk signals down to the clean abuse check", () => {
    const input = assessed(report([published("a"), account("b"), published("ig", instagram(85, true, "high")), node("platform-1", "platform", "Spotify"), placeNode()],
      { abuse: { checked: 2, hits: [hit("target", "StopForumSpam", "weak", "username")] }, registrations: { emails: 1, phones: 0, platforms: 1, skipped: 0 } }));
    // weak hit, bot signal, corroborated, username-only, platforms, places.
    expect(tones(input)).toEqual(["warning", "critical", "good", "neutral", "neutral", "neutral"]);
  });
});

describe("buildIdentityProfile — recommendations", () => {
  const recommend = (input: IdentityReport) => buildIdentityProfile(input).recommendations;

  it("advises ordinary caution for a valid identity", () => {
    const input = assessed(report(five()));
    expect(input.trust!.verdict).toBe("valid");
    expect(recommend(input)).toEqual([expect.stringContaining("Risiko bot belum dapat dinilai")]);
  });
  it("warns against sending money or data on a scam indication", () => {
    const input = assessed(report(five(), { abuse: { checked: 2, hits: [hit("target", "StopForumSpam", "strong")] } }));
    expect(input.trust!.verdict).toBe("scam_indication");
    expect(recommend(input)).toEqual([expect.stringContaining("Jangan mengirim uang, data pribadi, atau kode OTP"), expect.stringContaining("laporkan ke kanal resmi")]);
  });
  it("tells the analyst to treat the account as not valid on a bot indication", () => {
    const input = assessed(report([...five(), published("ig", instagram(85, true, "high"))]));
    expect(input.trust!.verdict).toBe("bot_indication");
    expect(recommend(input)).toEqual([expect.stringContaining("Perlakukan akun sebagai tidak valid"), expect.stringContaining("Periksa manual akun Instagram yang ditandai")]);
  });
  it("asks for a manual review, and for ownership confirmation when most accounts are username-only", () => {
    const input = assessed(report([account("a"), account("b")]));
    expect(input.trust!.verdict).toBe("needs_review");
    expect(recommend(input)).toEqual([expect.stringContaining("Tinjau manual sinyal risiko"), expect.stringContaining("Sebagian besar akun belum dikuatkan sumber")]);
    // As many corroborated as username-only accounts: no ownership note.
    const balanced = assessed(report([published("a"), account("b")]));
    expect(recommend(balanced).some(r => r.includes("belum dikuatkan sumber"))).toBe(false);
  });
  it("asks for more input when data is insufficient", () => {
    const input = assessed(report([]));
    expect(input.trust!.verdict).toBe("insufficient_data");
    expect(recommend(input)).toEqual([expect.stringContaining("Tambahkan input lain")]);
  });
  it("points to the manual phone-report check whenever the profile has a phone number", () => {
    const phone = assessed(report([], { kind: "phone", target: "+6281234567890", abuse: { checked: 0, hits: [] } }));
    expect(recommend(phone).at(-1)).toContain("cekrekening.id");
    const withPhone = assessed(report([...five(), node("phone-1", "phone_info", "+6289876543210", { evidence: "published" })]));
    expect(recommend(withPhone)).toEqual([expect.stringContaining("Risiko bot belum dapat dinilai"), expect.stringContaining("Laporan penipuan nomor telepon tidak dapat diperiksa otomatis")]);
    expect(recommend(assessed(report(five()))).some(r => r.includes("cekrekening.id"))).toBe(false);
  });
  it("gives no verdict-based recommendation without a trust assessment", () => {
    expect(recommend(report([]))).toEqual([]);
    expect(recommend(report(five()))).toEqual([]);
  });
});

describe("buildIdentityProfile — headline", () => {
  const headline = (input: IdentityReport) => buildIdentityProfile(input).headline;

  it("states the target, the counts, the score, the classification and both risks", () => {
    expect(headline(assessed(report(five())))).toBe(
      "Username jane terhubung ke 5 akun (5 dikuatkan sumber), 0 email, dan 0 nomor telepon; skor verifikasi 100/100 dengan klasifikasi \"Aman — indikasi akun valid\"; risiko scam rendah (0/100) dan risiko bot belum dapat dinilai.");
  });
  it("names the most frequent name when profiles returned one", () => {
    const input = assessed(report([account("gh", scanned("GitHub", "confirmed", { name: "Jane Doe" })), account("gl", scanned("GitLab", "likely", { name: "Jane Doe" })), account("rd", scanned("Reddit", null, { name: "Ken" }))]));
    expect(headline(input)).toContain("terhubung ke 3 akun (2 dikuatkan sumber)");
    expect(headline(input)).toContain("; nama yang paling sering muncul adalah Jane Doe; ");
  });
  it("counts the email target and the emails and phones in the graph", () => {
    const input = report([node("email-1", "email", "other@example.org", { evidence: "published" }), node("phone-1", "phone_info", "+6289876543210", { evidence: "published" }),
      node("phoneinfo-1", "phone_info", "Indonesia · Seluler", { evidence: "metadata" })], { kind: "email", target: "jane@example.org" });
    expect(headline(input)).toBe("Email jane@example.org terhubung ke 0 akun (0 dikuatkan sumber), 2 email, dan 1 nomor telepon; lokasi estimasi Indonesia (rendah).");
  });
  it("uses the phone label for a phone target", () => {
    expect(headline(report([], { kind: "phone", target: "+6281234567890" }))).toBe("Nomor telepon +6281234567890 terhubung ke 0 akun (0 dikuatkan sumber), 0 email, dan 1 nomor telepon.");
  });
  it("states the classification instead of a score when no score could be computed", () => {
    expect(headline(assessed(report([])))).toBe("Username jane terhubung ke 0 akun (0 dikuatkan sumber), 0 email, dan 0 nomor telepon; penilaian: data belum cukup; risiko scam rendah (0/100) dan risiko bot belum dapat dinilai.");
  });
  it("carries the scam and bot verdicts with their risk levels", () => {
    const scam = headline(assessed(report(five(), { abuse: { checked: 2, hits: [hit("target", "StopForumSpam", "strong")] } })));
    expect(scam).toContain("skor verifikasi 20/100 dengan klasifikasi \"Indikasi scam / penyalahgunaan\"");
    expect(scam).toContain("risiko scam tinggi (70/100) dan risiko bot belum dapat dinilai");
    const bot = headline(assessed(report([...five(), published("ig", instagram(85, true, "high"))])));
    expect(bot).toContain("skor verifikasi 40/100 dengan klasifikasi \"Akun tidak valid — indikasi bot\"");
    expect(bot).toContain("risiko scam rendah (0/100) dan risiko bot tinggi (85/100)");
  });
});

describe("buildIdentityProfile — incomplete reports", () => {
  it("does not throw on a minimal report without trust", () => {
    const minimal: IdentityReport = { kind: "username", target: "jane", checkedAt: "2026-12-01T00:00:00Z", nodes: [], edges: [], sources: [], notices: [], searches: [] };
    const profile = buildIdentityProfile(minimal);
    expect(profile).toMatchObject({ kind: "username", target: "jane", trust: null, risks: null, names: [], locations: [], organizations: [], emails: [], phones: [], bios: [], accounts: [], categories: [], registeredPlatforms: [],
      places: [], reports: [], findings: [], recommendations: [], accountStats: { total: 0, corroborated: 0, username_only: 0, unverified: 0 }, sources: { ok: 0, total: 0 } });
    expect(profile.usernames).toEqual([{ value: "jane", count: 1, sources: ["Input analis"] }]);
    expect(profile.headline).toBe("Username jane terhubung ke 0 akun (0 dikuatkan sumber), 0 email, dan 0 nomor telepon.");
  });
  it("does not throw on a minimal email or phone report without a target node", () => {
    for (const kind of ["email", "phone"] as const) {
      const profile = buildIdentityProfile({ kind, target: "x", checkedAt: "", nodes: [], edges: [], sources: [], notices: [], searches: [] });
      expect(profile).toMatchObject({ kind, emails: [], phones: [], usernames: [], trust: null, risks: null });
    }
  });
  it("does not throw on a stored report whose trust assessment predates the risk indices", () => {
    const input = report(five());
    const legacy = { ...assessIdentityTrust(input), risks: undefined } as unknown as TrustAssessment;
    const profile = buildIdentityProfile({ ...input, trust: legacy });
    expect(profile.risks).toBeNull();
    expect(profile.headline).toContain("skor verifikasi 100/100");
    expect(profile.headline).not.toContain("risiko scam");
    expect(profile.recommendations).toHaveLength(1);
  });
  it("does not change the report it reads", () => {
    const input = assessed(report([account("b"), published("a"), node("platform-1", "platform", "Zoom"), node("platform-0", "platform", "Adobe")]));
    const before = JSON.stringify(input);
    buildIdentityProfile(input);
    expect(JSON.stringify(input)).toBe(before);
  });
});
