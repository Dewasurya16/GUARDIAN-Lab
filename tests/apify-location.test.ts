import { describe, expect, it, vi } from "vitest";
import type { IdentityNode, IdentityReport } from "@/features/identity-osint/types";
import { inferLocation } from "@/features/identity-osint/location";
import {
  EMAIL_LINKEDIN_ACTOR, LINKEDIN_ACTOR, TELEGRAM_ACTOR, TIKTOK_ACTOR, WHATSAPP_ACTOR, YOUTUBE_ACTOR, profileLocationsWithApify,
} from "@/lib/tools/apify-location";

const config = { apifyToken: "apify_test_token", apifyMaxChargeUsd: 0.05 };
const env = {};
const now = Date.parse("2026-12-06T00:00:00Z");
const report = (kind: IdentityReport["kind"], target: string, nodes: IdentityNode[] = []): IdentityReport => ({ kind, target, checkedAt: "", sources: [], notices: [], searches: [], edges: [],
  nodes: [{ id: "target", label: target, kind: "target", evidence: "input", source: "Input", detail: "" }, ...nodes] });
const profile = (id: string, url: string, evidence: IdentityNode["evidence"] = "candidate"): IdentityNode => ({ id, label: id, kind: "profile", evidence, source: "Maigret", detail: "", url });

/** Each actor gets its own run and dataset; rows are what a real run returns (trimmed). */
const RUNS: Record<string, { run: string; data: string }> = {
  [TIKTOK_ACTOR]: { run: "RunTikTok0001", data: "DataTikTok001" }, [YOUTUBE_ACTOR]: { run: "RunYouTube001", data: "DataYouTube01" },
  [LINKEDIN_ACTOR]: { run: "RunLinkedIn01", data: "DataLinkedIn1" }, [EMAIL_LINKEDIN_ACTOR]: { run: "RunEmailLi001", data: "DataEmailLi01" },
  [WHATSAPP_ACTOR]: { run: "RunWhatsApp01", data: "DataWhatsApp1" }, [TELEGRAM_ACTOR]: { run: "RunTelegram01", data: "DataTelegram1" },
};
function apify(rows: Partial<Record<string, unknown[]>>, failures: Partial<Record<string, number>> = {}) {
  return vi.fn<typeof fetch>(async input => {
    const url = new URL(String(input));
    const actor = Object.keys(RUNS).find(a => url.pathname === `/v2/acts/${a}/runs`);
    if (actor) {
      if (failures[actor]) return new Response("{}", { status: failures[actor] });
      return new Response(JSON.stringify({ data: { id: RUNS[actor]!.run, status: "SUCCEEDED", defaultDatasetId: RUNS[actor]!.data } }), { status: 201 });
    }
    const owner = Object.keys(RUNS).find(a => url.pathname === `/v2/datasets/${RUNS[a]!.data}/items`);
    if (owner) return new Response(JSON.stringify(rows[owner] ?? []), { status: 200 });
    return new Response("{}", { status: 404 });
  });
}
const started = (fetchImpl: ReturnType<typeof apify>) => fetchImpl.mock.calls
  .filter(([url]) => /\/v2\/acts\/[^/]+\/runs/.test(new URL(String(url)).pathname))
  .map(([url, init]) => ({ actor: decodeURIComponent(new URL(String(url)).pathname.split("/")[3]!), params: new URL(String(url)).searchParams, input: JSON.parse(String(init!.body)) }));

describe("TikTok (clockworks/tiktok-profile-scraper)", () => {
  const video = (handle: string, extra: object) => ({ id: "7353646097262202145", text: "private caption", webVideoUrl: `https://www.tiktok.com/@${handle}/video/1`,
    authorMeta: { id: "1", name: handle, nickName: "Jane", privateAccount: false, region: "ID", fans: 10 }, ...extra });

  it("reads account region, video creation country and geotags of the TikTok accounts in the graph, without downloads", async () => {
    const r = report("username", "jane", [profile("t1", "https://www.tiktok.com/@jane"), profile("t2", "https://www.tiktok.com/@jane.alt", "published"), profile("ig", "https://www.instagram.com/jane/")]);
    const fetchImpl = apify({ [TIKTOK_ACTOR]: [
      video("jane", { locationCreated: "ID", locationMeta: { city: "Bandung", countryCode: "ID", locationName: "Bandung", address: "Jl. Rahasia 9" } }),
      video("jane", { locationCreated: "ID", locationMeta: { city: "Bandung", countryCode: "ID", locationName: "Bandung" } }),
      video("jane", { locationCreated: "ID" }),
      { error: "Profile not found", input: "jane.alt" },
    ] });
    await profileLocationsWithApify(r, { config, env, fetchImpl, now });

    const [run] = started(fetchImpl);
    expect(run).toMatchObject({ actor: TIKTOK_ACTOR, input: { profiles: ["jane.alt", "jane"], resultsPerPage: 8, excludePinnedPosts: true,
      shouldDownloadVideos: false, shouldDownloadCovers: false, shouldDownloadAvatars: false, shouldDownloadSlideshowImages: false, commentsPerPost: 0, maxFollowersPerProfile: 0, maxFollowingPerProfile: 0 } });
    expect(run!.params.get("maxItems")).toBe("16");
    const jane = r.nodes.find(n => n.id === "t1")!;
    expect(jane.locationSignals).toEqual(expect.arrayContaining([
      { kind: "platform_country", value: "ID", country: "ID", source: "TikTok (region akun)" },
      { kind: "post_country", value: "ID", country: "ID", count: 3, source: "TikTok (negara pembuatan video)" },
      { kind: "geotag", value: "Bandung", city: "Bandung", country: "ID", count: 2, source: "TikTok (geotag video)" },
    ]));
    expect(jane.availability?.status).toBe("available");
    expect(r.nodes.find(n => n.id === "t2")!.locationSignals).toBeUndefined();
    expect(inferLocation(r)).toMatchObject({ city: "Bandung", country: "Indonesia" });
    expect(r.sources.find(s => s.name === "Lokasi TikTok (Apify)")).toMatchObject({ status: "ok" });
    expect(JSON.stringify(r)).not.toMatch(/private caption|Rahasia|tiktok\.com\/@jane\/video/);
  });
});

describe("YouTube (streamers/youtube-channel-scraper)", () => {
  it("reads the country a channel states in its About section", async () => {
    const r = report("username", "jane", [profile("y1", "https://www.youtube.com/@janechannel")]);
    const fetchImpl = apify({ [YOUTUBE_ACTOR]: [{ title: "private video title", input: "https://www.youtube.com/@janechannel",
      aboutChannelInfo: { channelLocation: "Indonesia", inputChannelUrl: "https://www.youtube.com/@janechannel", channelDescription: "private description" } }] });
    await profileLocationsWithApify(r, { config, env, fetchImpl, now });
    expect(started(fetchImpl)[0]).toMatchObject({ actor: YOUTUBE_ACTOR, input: { startUrls: [{ url: "https://www.youtube.com/@janechannel" }], maxResults: 1, maxResultsShorts: 0, maxResultStreams: 0 } });
    expect(r.nodes[1]!.locationSignals).toEqual([{ kind: "profile_location", value: "Indonesia", country: "Indonesia", source: "YouTube (negara channel)" }]);
    expect(JSON.stringify(r)).not.toMatch(/private video title|private description/);
  });
});

describe("LinkedIn (harvestapi/linkedin-profile-scraper)", () => {
  it("keeps only the profile location and never asks for the email-search mode", async () => {
    const r = report("username", "jane", [profile("l1", "https://www.linkedin.com/in/jane-doe")]);
    const fetchImpl = apify({ [LINKEDIN_ACTOR]: [{ linkedinUrl: "https://www.linkedin.com/in/jane-doe", publicIdentifier: "jane-doe", firstName: "Jane",
      location: { linkedinText: "Jakarta, Indonesia", countryCode: "ID", parsed: { city: "Jakarta", country: "Indonesia", countryCode: "ID", state: null } },
      experience: [{ companyName: "Secret Corp" }], email: "jane@secret.example" }] });
    await profileLocationsWithApify(r, { config, env, fetchImpl, now });
    expect(started(fetchImpl)[0]).toMatchObject({ actor: LINKEDIN_ACTOR, input: { profileScraperMode: "Profile details no email ($4 per 1k)", urls: ["https://www.linkedin.com/in/jane-doe"] } });
    expect(r.nodes[1]!.locationSignals).toEqual([{ kind: "profile_location", value: "Jakarta, Indonesia", city: "Jakarta", country: "ID", source: "LinkedIn (lokasi profil)" }]);
    expect(JSON.stringify(r)).not.toMatch(/Secret Corp|secret\.example/);
  });
});

describe("email → LinkedIn (oday/mawsool-email-linkedin-lookup)", () => {
  it("adds the exactly matched LinkedIn account with its location and ignores uncertain or internal matches", async () => {
    const r = report("email", "jane@example.org", [
      { id: "e2", label: "jane.b@example.org", kind: "email", evidence: "published", source: "GitHub", detail: "" },
      { id: "e3", label: "ops@corp.internal", kind: "email", evidence: "published", source: "GitHub", detail: "" },
    ]);
    const fetchImpl = apify({ [EMAIL_LINKEDIN_ACTOR]: [
      { email: "jane@example.org", hasLinkedIn: true, matchType: "exact", fullName: "Jane Doe", headline: "Analyst", linkedinUrl: "https://www.linkedin.com/in/jane-doe",
        location: "Surabaya, East Java, Indonesia", success: true, profileRawJson: "{\"secret\":\"raw\"}" },
      { email: "jane.b@example.org", hasLinkedIn: true, matchType: "partial", linkedinUrl: "https://www.linkedin.com/in/someone-else", success: true },
    ] });
    await profileLocationsWithApify(r, { config, env, fetchImpl, now, internalDomains: ["corp.internal"] });

    expect(started(fetchImpl)[0]).toMatchObject({ actor: EMAIL_LINKEDIN_ACTOR, input: { emails: ["jane@example.org", "jane.b@example.org"], freshStart: true } });
    const linked = r.nodes.filter(n => n.kind === "profile");
    expect(linked).toHaveLength(1);
    expect(linked[0]).toMatchObject({ url: "https://www.linkedin.com/in/jane-doe", evidence: "published", availability: { status: "available" },
      locationSignals: [{ kind: "profile_location", value: "Surabaya, East Java, Indonesia", source: "LinkedIn (lookup email)" }] });
    expect(r.edges).toContainEqual(expect.objectContaining({ from: "target", to: linked[0]!.id, evidence: "published" }));
    expect(inferLocation(r)).toMatchObject({ city: "Surabaya", country: "Indonesia" });
    expect(JSON.stringify(r)).not.toMatch(/secret|someone-else/);
  });
});

describe("WhatsApp (vero-api/whatsapp-scraper)", () => {
  it("records the registration as a candidate and keeps only the business city, never the street, coordinates or picture", async () => {
    const r = report("phone", "+62 812-3456-7890");
    const fetchImpl = apify({ [WHATSAPP_ACTOR]: [{ number: "6281234567890", hasWhatsApp: true, accountType: "business",
      profile: { about: "Toko kue rumahan di Malang", picUrl: "https://cdn.example/pic.jpg" },
      business: { displayName: "Kue Bu Rina", categories: ["Bakery"], address: "Jl. Mawar No. 7, Kota Malang, Jawa Timur 65111", latitude: -7.98, longitude: 112.63, email: "rina@example.org" } }] });
    await profileLocationsWithApify(r, { config, env, fetchImpl, now });

    expect(started(fetchImpl).find(s => s.actor === WHATSAPP_ACTOR)).toMatchObject({ input: { numbers: ["+6281234567890"], pictures: false, carrierInfo: false } });
    const wa = r.nodes.find(n => n.kind === "platform")!;
    expect(wa).toMatchObject({ label: "WhatsApp Business", evidence: "candidate" });
    expect(wa.detail).toContain("Kue Bu Rina");
    expect(wa.detail).toMatch(/didaur ulang/);
    expect(r.edges).toContainEqual(expect.objectContaining({ from: "target", to: wa.id, evidence: "candidate" }));
    expect(wa.locationSignals).toEqual(expect.arrayContaining([
      { kind: "business_address", value: "Malang, Indonesia", city: "Malang", country: "Indonesia", source: "WhatsApp Business (alamat)" },
      { kind: "bio", value: "Malang", city: "Malang", source: "WhatsApp (about)" },
    ]));
    expect(inferLocation(r)).toMatchObject({ city: "Malang", country: "Indonesia", confidence: "sedang" });
    expect(JSON.stringify(r)).not.toMatch(/Mawar|65111|-7\.98|112\.63|pic\.jpg|Toko kue rumahan/);
  });

  it("adds nothing for a number that is not on WhatsApp", async () => {
    const r = report("phone", "+62 812-3456-7890");
    await profileLocationsWithApify(r, { config, env: { APIFY_LOCATION_SOURCES: "whatsapp" }, fetchImpl: apify({ [WHATSAPP_ACTOR]: [{ number: "6281234567890", hasWhatsApp: false }] }), now });
    expect(r.nodes).toHaveLength(1);
    expect(r.sources).toEqual([expect.objectContaining({ name: "WhatsApp (Apify)", status: "empty" })]);
  });
});

describe("Telegram (akula.marketing/Telegram-Get-Phone-Info)", () => {
  const phones = () => report("phone", "+62 812-3456-7890", [{ id: "p2", label: "+62 813-1111-2222", kind: "phone_info", evidence: "published", source: "Instagram", detail: "" }]);

  it("checks one number and turns an account with a username into a candidate profile plus a username to expand", async () => {
    const r = phones();
    const fetchImpl = apify({ [TELEGRAM_ACTOR]: [{ phone: "6281234567890", registered: true, id: "123456789", username: "jane_tg", firstName: "Jane", lastName: "D",
      about: "Freelance designer, Yogyakarta", photo: "https://cdn.example/photo.jpg", state: "recently", wasOnline: "2026-12-05T10:00:00Z", langCode: "id", premium: false, bot: false, status: "success", error: null }] });
    await profileLocationsWithApify(r, { config, env: { APIFY_LOCATION_SOURCES: "telegram" }, fetchImpl, now });

    const runs = started(fetchImpl);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ actor: TELEGRAM_ACTOR, input: { phone: "+6281234567890" } });
    const tg = r.nodes.find(n => n.url === "https://t.me/jane_tg")!;
    expect(tg).toMatchObject({ kind: "profile", evidence: "candidate", availability: { status: "available" },
      locationSignals: [{ kind: "bio", value: "Yogyakarta", city: "Yogyakarta", source: "Telegram (bio)" }] });
    expect(tg.detail).toMatch(/didaur ulang/);
    expect(r.edges).toContainEqual(expect.objectContaining({ from: "target", to: tg.id, evidence: "candidate" }));
    expect(r.nodes.find(n => n.kind === "username")).toMatchObject({ label: "jane_tg", evidence: "candidate" });
    expect(JSON.stringify(r)).not.toMatch(/photo\.jpg|2026-12-05T10|recently|Freelance designer/);
  });

  it("does not call an unregistered number nonexistent: the owner may hide it", async () => {
    const r = phones();
    await profileLocationsWithApify(r, { config, env: { APIFY_LOCATION_SOURCES: "telegram" }, fetchImpl: apify({ [TELEGRAM_ACTOR]: [{ phone: "6281234567890", registered: false, status: "success" }] }), now });
    expect(r.nodes.filter(n => n.kind === "profile" || n.kind === "platform")).toHaveLength(0);
    expect(r.sources[0]).toMatchObject({ name: "Telegram (Apify)", status: "empty" });
    expect(r.sources[0]!.message).toMatch(/privasi/);
  });
});

describe("gating, budget and failures", () => {
  const mixed = () => report("username", "jane", [profile("t1", "https://www.tiktok.com/@jane"), profile("y1", "https://www.youtube.com/@jane")]);

  it("reports a missing token once and sends nothing", async () => {
    const r = mixed();
    const fetchImpl = vi.fn<typeof fetch>();
    await profileLocationsWithApify(r, { config: {}, env, fetchImpl, now });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(r.sources).toEqual([expect.objectContaining({ name: "Profiling lokasi (Apify)", status: "blocked" })]);
  });

  it("honours the kill switch and the list of enabled sources", async () => {
    const off = vi.fn<typeof fetch>();
    await profileLocationsWithApify(mixed(), { config, env: { APIFY_LOCATION_PROFILING: "false" }, fetchImpl: off, now });
    expect(off).not.toHaveBeenCalled();
    const only = apify({});
    await profileLocationsWithApify(mixed(), { config, env: { APIFY_LOCATION_SOURCES: "youtube" }, fetchImpl: only, now });
    expect(started(only).map(s => s.actor)).toEqual([YOUTUBE_ACTOR]);
  });

  it("keeps a failed actor's error apart from empty results and still runs the others", async () => {
    const r = mixed();
    const fetchImpl = apify({ [YOUTUBE_ACTOR]: [{ input: "https://www.youtube.com/@jane", aboutChannelInfo: { channelLocation: "Malaysia", inputChannelUrl: "https://www.youtube.com/@jane" } }] }, { [TIKTOK_ACTOR]: 402 });
    await profileLocationsWithApify(r, { config, env, fetchImpl, now });
    expect(r.sources.find(s => s.name === "Lokasi TikTok (Apify)")).toMatchObject({ status: "limited" });
    expect(r.sources.find(s => s.name === "Lokasi TikTok (Apify)")!.message).toMatch(/bukan hasil nihil/);
    expect(r.nodes.find(n => n.id === "y1")!.locationSignals).toHaveLength(1);
  });

  it("caps each run's charge with APIFY_LOCATION_MAX_CHARGE_USD (default 0.1, at most 1)", async () => {
    const fetchImpl = apify({});
    await profileLocationsWithApify(mixed(), { config, env: { APIFY_LOCATION_MAX_CHARGE_USD: "0.25" }, fetchImpl, now });
    expect(started(fetchImpl).map(s => s.params.get("maxTotalChargeUsd"))).toEqual(["0.25", "0.25"]);
    const fallback = apify({});
    await profileLocationsWithApify(mixed(), { config, env: { APIFY_LOCATION_MAX_CHARGE_USD: "9" }, fetchImpl: fallback, now });
    expect(started(fallback).map(s => s.params.get("maxTotalChargeUsd"))).toEqual(["0.1", "0.1"]);
  });
});

describe("waves: source subset and accounts an earlier wave handled", () => {
  const tk = (n: number) => profile(`tk${n}`, `https://www.tiktok.com/@tk${n}`);
  const tiktokRuns = (fetchImpl: ReturnType<typeof apify>) => started(fetchImpl).filter(r => r.actor === TIKTOK_ACTOR);

  it("runs only the requested sources", async () => {
    const r = report("phone", "+6281234567890", [tk(1), profile("y1", "https://www.youtube.com/@janechannel")]);
    const fetchImpl = apify({});
    await profileLocationsWithApify(r, { config, env, fetchImpl, now, sources: ["tiktok"] });
    expect(started(fetchImpl).map(r => r.actor)).toEqual([TIKTOK_ACTOR]);
  });

  it("never runs a source the server disabled, even when requested", async () => {
    const fetchImpl = apify({});
    await profileLocationsWithApify(report("username", "jane", [tk(1)]), { config, env: { APIFY_LOCATION_SOURCES: "youtube" }, fetchImpl, now, sources: ["tiktok"] });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("looks up only new accounts, within what is left of the per-source limit", async () => {
    const r = report("username", "jane", [tk(1), tk(2), tk(3), tk(4), tk(5)]);
    const fetchImpl = apify({});
    await profileLocationsWithApify(r, { config, env, fetchImpl, now, skipAccounts: new Set(["tk1", "tk2"]) });
    expect(tiktokRuns(fetchImpl).map(run => run.input.profiles)).toEqual([["tk3"]]);
  });

  it("adds no run and no source when every account was handled", async () => {
    const r = report("username", "jane", [tk(1), tk(2)]);
    const fetchImpl = apify({});
    await profileLocationsWithApify(r, { config, env, fetchImpl, now, skipAccounts: new Set(["tk1", "tk2"]) });
    expect(tiktokRuns(fetchImpl)).toEqual([]);
    expect(r.sources.find(s => s.name === "Lokasi TikTok (Apify)")).toBeUndefined();
  });
});
