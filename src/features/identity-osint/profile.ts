import { hasBotRiskEvidence, isCorroborated, isValidAccount, type RiskIndex, type TrustAssessment } from "./trust-score";
import type { AbuseHit, IdentityKind, IdentityNode, IdentityReport, InstagramBotDetection, MapsPlace } from "./types";
import { inferLocation, type LocationEstimate } from "./location";

/**
 * Profile of the searched username/email/phone, built only from data already in the graph.
 * Nothing is inferred: every value keeps the account or source it came from, and values that
 * come from username-only matches may belong to someone else.
 */
export interface ProfileTally { value: string; count: number; sources: string[] }
export type AccountStrength = "corroborated" | "username_only" | "unverified";
export interface ProfileAccount {
  id: string; site: string; handle: string; url: string | null; strength: AccountStrength; category: string;
  confidence: string | null; name: string | null; automation: number | null; instagram: InstagramBotDetection | null; source: string;
}
export interface ProfileEmail { value: string; domain: string; origin: string; source: string; flags: string[] }
export interface ProfilePhone { value: string; origin: string; source: string; info: string | null }
export interface IdentityProfile {
  kind: IdentityKind; target: string; checkedAt: string;
  headline: string;
  names: ProfileTally[]; usernames: ProfileTally[]; locations: ProfileTally[]; organizations: ProfileTally[];
  /** Estimasi lokasi gabungan (kota/negara + kepercayaan) yang dihasilkan dari sinyal graph. */
  location: LocationEstimate | null;
  emails: ProfileEmail[]; phones: ProfilePhone[];
  bios: { text: string; account: string }[];
  accounts: ProfileAccount[];
  accountStats: Record<AccountStrength, number> & { total: number };
  categories: ProfileTally[];
  registeredPlatforms: string[];
  places: MapsPlace[];
  reports: AbuseHit[];
  trust: TrustAssessment | null;
  risks: { scam: RiskIndex; bot: RiskIndex } | null;
  findings: { tone: "good" | "warning" | "critical" | "neutral"; text: string }[];
  recommendations: string[];
  sources: { ok: number; total: number };
}

export const KIND_LABEL: Record<IdentityKind, string> = { username: "Username", email: "Email", phone: "Nomor telepon" };
export const STRENGTH_LABEL: Record<AccountStrength, string> = { corroborated: "Dikuatkan sumber", username_only: "Hanya kecocokan username", unverified: "Belum terverifikasi" };

const CATEGORIES: [string, RegExp][] = [
  ["Media sosial", /instagram|facebook|twitter|\bx\.com|tiktok|threads|mastodon|bluesky|bsky|snapchat|pinterest|tumblr|vk\.com|weibo|linktr|about\.me/i],
  ["Pesan & komunitas", /telegram|t\.me|discord|whatsapp|reddit|quora|disqus|forum|kaskus|slack|signal/i],
  ["Developer & teknologi", /github|gitlab|bitbucket|stackoverflow|stackexchange|npmjs|pypi|docker|codepen|replit|hackerone|bugcrowd|kaggle|dev\.to|leetcode|hackerrank|keybase/i],
  ["Profesional & bisnis", /linkedin|crunchbase|angel\.co|wellfound|behance|dribbble|fiverr|upwork|freelancer|gravatar|medium|substack|wordpress|blogger|patreon|ko-fi|buymeacoffee/i],
  ["Video, musik & streaming", /youtube|twitch|vimeo|spotify|soundcloud|bandcamp|last\.fm|dailymotion|mixcloud|deezer/i],
  ["Game", /steam|xbox|playstation|roblox|chess\.com|lichess|epicgames|minecraft|osu|itch\.io|faceit/i],
  ["Belanja & keuangan", /tokopedia|shopee|bukalapak|amazon|ebay|etsy|paypal|venmo|cash\.app|lazada/i],
];
export function platformCategory(site: string, url?: string | null): string {
  const text = `${site} ${url ?? ""}`;
  return CATEGORIES.find(([, re]) => re.test(text))?.[0] ?? "Lainnya";
}

const NAME_KEYS = ["name", "fullname", "full_name", "display_name"];
const hostOf = (url?: string) => { try { return url ? new URL(url).hostname.replace(/^www\./, "") : null; } catch { return null; } };

function tally(entries: { value: string | null | undefined; source: string }[]): ProfileTally[] {
  const map = new Map<string, ProfileTally>();
  for (const { value, source } of entries) {
    const clean = value?.replace(/\s+/g, " ").trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    const item = map.get(key) ?? { value: clean.slice(0, 120), count: 0, sources: [] };
    item.count++;
    if (!item.sources.includes(source)) item.sources.push(source);
    map.set(key, item);
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

const ORIGIN: Record<IdentityNode["evidence"], string> = { input: "Input analis", published: "Dipublikasikan sumber", candidate: "Kandidat", metadata: "Metadata" };

export function buildIdentityProfile(report: IdentityReport, { includeRiskIndices = true } = {}): IdentityProfile {
  const trust = report.trust ?? null;
  const profiles = report.nodes.filter(n => n.kind === "profile");
  const accounts: ProfileAccount[] = profiles.map(p => {
    const site = p.userScanner?.site ?? p.contributors?.[0]?.site ?? hostOf(p.url) ?? p.source;
    const strength: AccountStrength = !isValidAccount(p) ? "unverified" : isCorroborated(p) ? "corroborated" : "username_only";
    return { id: p.id, site, handle: p.userScanner?.username ?? p.label, url: p.url && /^https?:\/\//i.test(p.url) ? p.url : null, strength, category: platformCategory(site, p.url),
      confidence: p.userScanner?.confidence ?? null, name: NAME_KEYS.map(k => p.userScanner?.metadata[k]).find(Boolean) ?? p.instagramBot?.displayName ?? null,
      automation: p.botAssessment?.score ?? null, instagram: p.instagramBot ?? null, source: p.source };
  });
  const order: AccountStrength[] = ["corroborated", "username_only", "unverified"];
  accounts.sort((a, b) => order.indexOf(a.strength) - order.indexOf(b.strength) || a.site.localeCompare(b.site));
  const accountStats = { total: accounts.length, corroborated: 0, username_only: 0, unverified: 0 };
  for (const a of accounts) accountStats[a.strength]++;

  const meta = (keys: string[]) => profiles.flatMap(p => keys.map(k => ({ value: p.userScanner?.metadata[k], source: p.userScanner?.site ?? p.label })));
  const names = tally([...meta(NAME_KEYS), ...profiles.map(p => ({ value: p.instagramBot?.displayName, source: "Instagram" }))]);
  const usernames = tally([
    ...(report.kind === "username" ? [{ value: report.target, source: "Input analis" }] : []),
    ...profiles.map(p => ({ value: p.userScanner?.username, source: p.userScanner?.site ?? p.label })),
    ...report.nodes.filter(n => n.kind === "username").map(n => ({ value: n.label, source: n.source })),
  ]);
  const places = report.nodes.flatMap(n => (n.kind === "place" && n.place ? [n.place] : []));
  // Locations an account or its platform states (Apify/provider adapters); geotags are places visited, not stated.
  const stated = report.nodes.flatMap(n => (n.locationSignals ?? []).filter(s => s.kind === "profile_location" || s.kind === "platform_country" || s.kind === "business_address").map(s => ({ value: s.value, source: s.source })));
  const locations = tally([...meta(["location", "country", "city"]), ...stated, ...places.map(p => ({ value: p.address, source: "Google Maps" }))]);
  const organizations = tally([...meta(["company", "organization"]), ...places.map(p => ({ value: p.name, source: "Google Maps" }))]);

  const hits = report.abuse?.hits ?? [];
  const flagsFor = (nodeId: string, domain: string) => {
    const domainNode = report.nodes.find(n => n.kind === "domain" && n.label === domain);
    const flags = hits.filter(h => h.subjectNodeId === nodeId || h.subjectNodeId === domainNode?.id).map(h => (h.source === "Domain sekali pakai" ? "Email sekali pakai" : `Dilaporkan di ${h.source}`));
    if (domainNode && /tidak memiliki record MX/.test(domainNode.detail)) flags.push("Domain tanpa MX");
    return [...new Set(flags)];
  };
  const emailNodes = report.nodes.filter(n => n.kind === "email" || (n.kind === "target" && report.kind === "email"));
  const emails: ProfileEmail[] = emailNodes.map(n => { const domain = n.label.toLowerCase().split("@")[1] ?? ""; return { value: n.label, domain, origin: ORIGIN[n.evidence], source: n.source, flags: flagsFor(n.id, domain) }; });
  const phoneInfo = report.nodes.find(n => n.kind === "phone_info" && n.evidence === "metadata")?.label ?? null;
  const phones: ProfilePhone[] = report.nodes.filter(n => (n.kind === "phone_info" && n.evidence !== "metadata") || (n.kind === "target" && report.kind === "phone"))
    .map(n => ({ value: n.label, origin: ORIGIN[n.evidence], source: n.source, info: n.kind === "target" ? phoneInfo : null }));
  const bios = profiles.flatMap(p => (p.userScanner?.metadata.bio ? [{ text: p.userScanner.metadata.bio.slice(0, 280), account: p.userScanner.site }] : [])).slice(0, 8);
  const registeredPlatforms = report.nodes.filter(n => n.kind === "platform").map(n => n.label).sort((a, b) => a.localeCompare(b));
  const categories = tally(accounts.filter(a => a.strength !== "unverified").map(a => ({ value: a.category, source: a.site })));

  // Key findings, strongest first. Each sentence restates data shown elsewhere in the report.
  const risks = includeRiskIndices ? trust?.risks ?? null : null;
  const findings: IdentityProfile["findings"] = [];
  if (trust) {
    for (const s of risks?.scam.signals ?? []) if (s.points > 0) findings.push({ tone: s.points >= 60 ? "critical" : "warning", text: `${s.label}: ${s.detail}` });
    for (const s of risks?.bot.signals ?? []) findings.push({ tone: s.points >= 60 ? "critical" : "warning", text: `${s.label}: ${s.detail}` });
    for (const a of trust.adjustments.filter(x => x.key !== "instagram_bot")) findings.push({ tone: "warning", text: `${a.label}: ${a.detail}` });
  }
  if (accountStats.corroborated) findings.push({ tone: "good", text: `${accountStats.corroborated} akun dikuatkan sumber (dipublikasikan, ditautkan, atau dikonfirmasi lintas platform).` });
  if (accountStats.username_only) findings.push({ tone: "neutral", text: `${accountStats.username_only} akun hanya cocok pada username dan bisa milik orang lain.` });
  if (names.length > 1) findings.push({ tone: "neutral", text: `${names.length} nama berbeda muncul pada profil; yang paling sering: ${names[0]!.value} (${names[0]!.count} profil).` });
  else if (names.length === 1 && names[0]!.count > 1) findings.push({ tone: "good", text: `Nama "${names[0]!.value}" konsisten pada ${names[0]!.count} profil.` });
  if (registeredPlatforms.length) findings.push({ tone: "neutral", text: `Email/nomor terdaftar di ${registeredPlatforms.length} platform (${registeredPlatforms.slice(0, 6).join(", ")}${registeredPlatforms.length > 6 ? ", …" : ""}).` });
  if (places.length) findings.push({ tone: "neutral", text: `${places.length} listing bisnis Google Maps mencantumkan nomor/domain yang sama; ini alamat yang diiklankan bisnis, bukan posisi seseorang.` });
  // A failed username/email lookup (StopForumSpam) never reads as a clean record.
  if (trust && !hits.length && report.abuse?.checked && !report.abuse.incomplete) findings.push({ tone: "good", text: `Tidak ada laporan penyalahgunaan pada ${report.abuse.checked} pemeriksaan (bukan pemeriksaan catatan kriminal).` });

  const recommendations: string[] = [];
  const verdict = trust?.verdict;
  if (verdict === "scam_indication") recommendations.push("Jangan mengirim uang, data pribadi, atau kode OTP ke pihak ini.", "Simpan bukti percakapan dan laporkan ke kanal resmi (mis. cekrekening.id, aduankonten.id, atau platform terkait).");
  if (verdict === "bot_indication") recommendations.push("Perlakukan akun sebagai tidak valid: jangan dijadikan dasar verifikasi identitas.", "Periksa manual akun Instagram yang ditandai dan pastikan memang terkait target, bukan sekadar username yang sama.");
  if (verdict === "needs_review") recommendations.push("Tinjau manual sinyal risiko dan akun yang hanya cocok pada username sebelum mengambil keputusan.");
  if (verdict === "insufficient_data") recommendations.push("Tambahkan input lain (username, email, atau nomor) atau aktifkan pemeriksaan registrasi dan penyedia berbayar untuk memperluas bukti.");
  if (verdict === "valid") recommendations.push(!includeRiskIndices ? "Tetap verifikasi langsung untuk transaksi bernilai tinggi." : hasBotRiskEvidence(trust) ? "Tidak ditemukan indikasi bot atau scam pada sumber yang diperiksa; tetap verifikasi langsung untuk transaksi bernilai tinggi." : "Risiko bot belum dapat dinilai; tetap verifikasi langsung untuk transaksi bernilai tinggi.");
  if (accountStats.username_only > accountStats.corroborated) recommendations.push("Sebagian besar akun belum dikuatkan sumber; konfirmasi kepemilikan lewat tautan silang atau kontak yang dipublikasikan.");
  if (phones.length) recommendations.push("Laporan penipuan nomor telepon tidak dapat diperiksa otomatis; cek manual di cekrekening.id.");

  const subject = `${KIND_LABEL[report.kind]} ${report.target}`;
  const parts = [`${subject} terhubung ke ${accountStats.total} akun (${accountStats.corroborated} dikuatkan sumber), ${emails.length} email, dan ${phones.length} nomor telepon`];
  if (names.length) parts.push(`nama yang paling sering muncul adalah ${names[0]!.value}`);
  const location = inferLocation(report);
  if (location?.candidate) parts.push(`lokasi estimasi ${location.candidate} (${location.confidence})`);
  if (trust) parts.push(trust.score === null ? `penilaian: ${trust.label.toLowerCase()}` : `skor verifikasi ${trust.score}/100 dengan klasifikasi "${trust.label}"`);
  if (risks) parts.push(`risiko scam ${risks.scam.level} (${risks.scam.score}/100) dan risiko bot ${hasBotRiskEvidence(trust) ? `${risks.bot.level} (${risks.bot.score}/100)` : "belum dapat dinilai"}`);

  return { kind: report.kind, target: report.target, checkedAt: report.checkedAt, headline: `${parts.join("; ")}.`,
    names, usernames, locations, organizations, emails, phones, bios, accounts, accountStats, categories, registeredPlatforms, places, reports: hits,
    location, trust, risks, findings, recommendations, sources: { ok: report.sources.filter(s => s.status === "ok").length, total: report.sources.length } };
}

/** sessionStorage key that hands the current report to the printable profile page (/report/identity). */
export const PROFILE_REPORT_STORAGE_KEY = "guardian:identity-profile-report";
