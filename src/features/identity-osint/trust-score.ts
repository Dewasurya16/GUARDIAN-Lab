import type { IdentityNode, IdentityReport } from "./types";

export type TrustVerdict = "valid" | "needs_review" | "scam_indication" | "bot_indication" | "insufficient_data";
export interface TrustFactor {
  key: "valid_accounts" | "contact_links" | "cross_platform" | "registration_footprint" | "abuse_reports" | "bot_activity" | "instagram_bot";
  label: string; weight: number; rule: string; score: number | null; detail: string;
}
export interface TrustAssessment {
  score: number | null;
  verdict: TrustVerdict;
  label: string;
  factors: TrustFactor[];
  coverage: number;
  counts: {
    validAccounts: number; unverifiedAccounts: number; linkedAccounts: number; strongReports: number; weakReports: number; scoredAccounts: number; botLikeAccounts: number;
    confirmedAccounts: number; likelyAccounts: number; conflictingAccounts: number; registeredPlatforms: number; footprintChecks: number;
    instagramChecked: number; instagramLikelyBots: number; corroboratedAccounts: number;
  };
  /** Explicit deductions applied after the weighted average (negative points). */
  adjustments: TrustAdjustment[];
  reasons: string[];
  /** Separate 0–100 risk indices that decide the scam / bot / safe classification. */
  risks: { scam: RiskIndex; bot: RiskIndex };
  version: "trust-v5";
}
/** Older reports may not have stored bot coverage. */
export function hasBotRiskEvidence(trust?: TrustAssessment | null): boolean {
  return (trust?.counts?.scoredAccounts ?? 0) > 0 ||
    (trust?.counts?.instagramChecked ?? 0) > 0 ||
    (trust?.risks?.bot.signals.length ?? 0) > 0;
}

export type RiskLevel = "rendah" | "sedang" | "tinggi";
export interface RiskSignal { label: string; points: number; detail: string }
export interface RiskIndex { score: number; level: RiskLevel; signals: RiskSignal[] }
/** Risk index thresholds: ≥ 60 high (decides scam/bot), 30–59 medium (blocks "safe"), below 30 low. */
export const RISK_HIGH = 60;
export const RISK_MEDIUM = 30;
export const riskLevel = (score: number): RiskLevel => (score >= RISK_HIGH ? "tinggi" : score >= RISK_MEDIUM ? "sedang" : "rendah");
export interface TrustAdjustment {
  key: "instagram_bot" | "user_scanner_missing" | "user_scanner_unconfirmed";
  label: string; points: number; detail: string;
}

export const trustVerdictLabels: Record<TrustVerdict, string> = {
  valid: "Aman — indikasi akun valid",
  needs_review: "Perlu tinjauan analis",
  scam_indication: "Indikasi scam / penyalahgunaan",
  bot_indication: "Akun tidak valid — indikasi bot",
  insufficient_data: "Data belum cukup",
};

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

/** A profile counts as valid when a public source confirmed the page or an API tied it to the contact. */
export function isValidAccount(node: IdentityNode): boolean {
  return node.kind === "profile" && (node.availability?.status === "available" || node.evidence === "published");
}

/** A valid account tied to the target by a source, not just a reachable page with the same username. */
export function isCorroborated(node: IdentityNode): boolean {
  return node.evidence === "published" || node.userScanner?.confidence === "confirmed" || node.userScanner?.confidence === "likely";
}

const NAME_KEYS = ["name", "fullname", "full_name", "display_name"];
const nameTokens = (value: string) => new Set(value.toLowerCase().normalize("NFKD").replace(/[^\p{L}\s]/gu, " ").split(/\s+/).filter(t => t.length > 2));

/**
 * Name consistency across accounts that returned a display name (user-scanner metadata, Instagram bot detector):
 * share of named accounts whose name shares a word with the most common name. null below 2 names.
 */
export function nameConsistency(profiles: IdentityNode[]): { score: number | null; named: number; consistent: number } {
  const names = profiles.map(p => NAME_KEYS.map(k => p.userScanner?.metadata[k]).find(Boolean) ?? p.instagramBot?.displayName).filter((n): n is string => !!n).map(nameTokens).filter(t => t.size);
  if (names.length < 2) return { score: null, named: names.length, consistent: 0 };
  let best = 0;
  for (const anchor of names) best = Math.max(best, names.filter(n => [...n].some(t => anchor.has(t))).length);
  return { score: clamp((best / names.length) * 100), named: names.length, consistent: best };
}

/**
 * Transparent heuristic v2, not a calibrated probability. "No reports" means no match
 * in the abuse databases that were checked; it is not a criminal-record check.
 * v2 added user-scanner evidence: cross-platform confirmations/consistency and the
 * registration footprint of the emails/phones in the graph. v3 adds the Apify Instagram
 * bot detector as a factor and as bot-verdict evidence. v4: valid accounts weighted by
 * corroboration (username collisions count half), and explicit deductions for Instagram bot
 * results and for a target that user-scanner did not detect. v5: the classification (safe / bot /
 * scam) comes from two separate risk indices; an email or phone target is weighted by its
 * registration footprint instead of by username-matched accounts, and a phone-only target is
 * not blocked by the abuse check (no phone report database exists).
 */
export function assessIdentityTrust(report: IdentityReport): TrustAssessment {
  const byId = new Map(report.nodes.map(n => [n.id, n]));
  const profiles = report.nodes.filter(n => n.kind === "profile");
  const valid = profiles.filter(isValidAccount);
  const corroborated = valid.filter(isCorroborated);
  const contactIds = new Set(report.nodes.filter(n => n.kind === "email" || (n.kind === "phone_info" && n.evidence !== "metadata")).map(n => n.id));
  if (report.kind !== "username") contactIds.add(report.nodes.find(n => n.kind === "target")?.id ?? "target");
  // Linked = an account tied to an email/phone, directly or through a profile such as Gravatar.
  const linked = profiles.filter(p => report.edges.some(e => {
    const other = e.from === p.id ? e.to : e.to === p.id ? e.from : undefined;
    if (!other || e.evidence !== "published") return false;
    return contactIds.has(other) || (byId.get(other)?.kind === "profile" && report.edges.some(x => x.evidence === "published" && contactIds.has(x.from) && x.to === other));
  }));
  const hits = report.abuse?.hits ?? [];
  const strong = hits.filter(h => h.strength === "strong").length;
  const weak = hits.length - strong;
  const scored = profiles.filter(p => p.botAssessment?.score != null);
  const avgBot = scored.length ? scored.reduce((sum, p) => sum + p.botAssessment!.score!, 0) / scored.length : null;
  // Apify instagram-bot-detector: weighted by the actor's evidence confidence (default 0.5).
  const instagram = profiles.filter(p => p.instagramBot?.status === "ok" && p.instagramBot.botScore !== null);
  const igWeight = (p: IdentityNode) => Math.max(0.2, p.instagramBot!.confidence ?? 0.5);
  const igBot = (p: IdentityNode) => p.instagramBot?.status === "ok" && ((p.instagramBot.isLikelyBot === true && (p.instagramBot.confidence ?? 0.5) >= 0.5) || p.instagramBot.riskLevel === "high");
  // No bot found (not flagged, low risk) → full score; medium risk → 100 − botScore; likely bot → 100 − botScore, max 30.
  const igClean = (p: IdentityNode) => !igBot(p) && p.instagramBot!.isLikelyBot !== true && p.instagramBot!.riskLevel !== "medium" && p.instagramBot!.botScore! < 40;
  const igAccountScore = (p: IdentityNode) => igClean(p) ? 100 : igBot(p) ? Math.min(30, 100 - p.instagramBot!.botScore!) : 100 - p.instagramBot!.botScore!;
  const igFactor = instagram.length ? instagram.reduce((s, p) => s + igAccountScore(p) * igWeight(p), 0) / instagram.reduce((s, p) => s + igWeight(p), 0) : null;
  const igLikely = instagram.filter(igBot);
  // Accounts assessed for automation by either method; bot-like when either method says so.
  const assessed = profiles.filter(p => p.botAssessment?.score != null || instagram.includes(p));
  const botLike = assessed.filter(p => (p.botAssessment?.score ?? 0) >= 70 || igBot(p));

  // user-scanner: cross-scan ratings and metadata consistency.
  const rated = profiles.filter(p => p.userScanner?.confidence);
  const confirmed = rated.filter(p => p.userScanner!.confidence === "confirmed").length;
  const likely = rated.filter(p => p.userScanner!.confidence === "likely").length;
  const conflicting = rated.filter(p => p.userScanner!.confidence === "conflicting").length;
  const ratingScore = rated.length ? clamp(confirmed * 25 + likely * 12 - conflicting * 15) : null;
  const consistency = nameConsistency(profiles);
  const crossScore = ratingScore !== null && consistency.score !== null ? clamp(ratingScore * 0.6 + consistency.score * 0.4) : ratingScore ?? consistency.score;

  // Registration footprint: platforms that report the graph's emails/phones as registered (holehe, ignorant, user-scanner).
  const footprintChecks = (report.registrations?.emails ?? 0) + (report.registrations?.phones ?? 0) + (report.userScanner?.runs.filter(r => r.kind === "email" && r.status === "ok").length ?? 0);
  const registeredPlatforms = report.nodes.filter(n => n.kind === "platform").length;

  // A username is judged mainly by its accounts; an email/phone mainly by where it is registered.
  const contactTarget = report.kind !== "username";
  const W = contactTarget ? { valid: 10, contact: 10, cross: 10, footprint: 30 } : { valid: 25, contact: 10, cross: 15, footprint: 10 };
  const factors: TrustFactor[] = [
    { key: "valid_accounts", label: "Jumlah akun valid", weight: W.valid,
      rule: "20 poin per akun valid yang dikuatkan sumber (dipublikasikan/ditautkan, user-scanner confirmed/likely), 10 poin per akun yang hanya dapat diakses dengan username sama; maks. 100",
      score: profiles.length ? clamp(corroborated.length * 20 + (valid.length - corroborated.length) * 10) : null,
      detail: `${valid.length} dari ${profiles.length} akun dapat diakses; ${corroborated.length} dikuatkan sumber, ${valid.length - corroborated.length} hanya kecocokan username (bisa milik orang lain).` },
    { key: "contact_links", label: "Keterkaitan email/nomor", weight: W.contact, rule: "35 poin per akun yang terhubung ke email/nomor, maks. 100",
      score: contactIds.size && profiles.length ? clamp(linked.length * 35) : null,
      detail: contactIds.size ? `${linked.length} akun terhubung ke email/nomor yang sama.` : "Tidak ada email atau nomor untuk dikaitkan." },
    { key: "cross_platform", label: "Konfirmasi lintas platform (user-scanner)", weight: W.cross,
      rule: "25 poin per akun terkonfirmasi + 12 per akun kemungkinan − 15 per akun bertentangan (60%), digabung dengan konsistensi nama antarprofil (40%)",
      score: crossScore,
      detail: crossScore === null ? "user-scanner belum memberi rating lintas platform atau nama profil untuk dibandingkan."
        : `${confirmed} akun terkonfirmasi, ${likely} kemungkinan, ${conflicting} bertentangan${consistency.score !== null ? `; nama konsisten pada ${consistency.consistent} dari ${consistency.named} profil bernama` : ""}.` },
    { key: "registration_footprint", label: "Jejak registrasi email/nomor", weight: W.footprint, rule: "15 poin per platform yang melaporkan email/nomor terdaftar, maks. 100 (7 platform)",
      score: footprintChecks ? clamp(registeredPlatforms * 15) : null,
      detail: footprintChecks ? `${registeredPlatforms} platform melaporkan email/nomor di graph terdaftar (${footprintChecks} pemeriksaan holehe/ignorant/user-scanner). Jejak nol dapat berarti email/nomor baru, sekali pakai, atau jarang dipakai.` : "Belum ada pemeriksaan registrasi email/nomor." },
    { key: "abuse_reports", label: "Laporan penyalahgunaan", weight: 25, rule: "100 tanpa laporan; 60 jika hanya kecocokan username; 0 jika email/domain dilaporkan",
      // A strong report counts even when another source failed; "no reports" needs the username/email check itself.
      score: strong ? 0 : report.abuse?.checked && !report.abuse.incomplete ? (weak ? 60 : 100) : null,
      detail: !report.abuse?.checked && !strong ? "Belum ada basis data laporan yang dapat diperiksa."
        : report.abuse?.incomplete && !strong ? "Pemeriksaan username/email (StopForumSpam) gagal; hasil domain saja tidak cukup untuk menyatakan tanpa laporan." : hits.length ? `${strong} laporan kuat (email/domain) dan ${weak} kecocokan username.` : `Tidak ada laporan pada ${report.abuse?.checked ?? 0} pemeriksaan. Ini bukan pemeriksaan catatan kriminal.` },
    { key: "bot_activity", label: "Pola aktivitas manusia", weight: 5, rule: "100 − rata-rata skor otomatisasi akun yang dapat dinilai",
      score: avgBot === null ? null : clamp(100 - avgBot),
      detail: scored.length ? `${scored.length} akun memiliki skor otomatisasi; ${scored.filter(p => p.botAssessment!.score! >= 70).length} di atas 70.` : "Belum ada akun dengan metrik posting yang cukup." },
    { key: "instagram_bot", label: "Deteksi bot Instagram (Apify)", weight: 10,
      rule: "Per akun: tidak terindikasi bot (risiko rendah, botScore < 40) = 100; risiko sedang = 100 − botScore; terindikasi bot = 100 − botScore, maks. 30. Dirata-rata dengan bobot keyakinan bukti actor",
      score: igFactor === null ? null : clamp(igFactor),
      detail: instagram.length ? `${instagram.length} akun Instagram dinilai; ${instagram.filter(igClean).length} tidak terindikasi bot, ${igLikely.length} terindikasi bot/akun palsu (${instagram.map(p => `${p.label} ${p.instagramBot!.botScore}/100 ${p.instagramBot!.riskLevel ?? ""}`.trim()).join(", ")}).`
        : "Belum ada akun Instagram yang dinilai (tidak ditemukan, penyedia berbayar nonaktif, atau APIFY_API_TOKEN belum diatur)." },
  ];
  // Explicit deductions, applied after the weighted average.
  const adjustments: TrustAdjustment[] = [];
  const igPenalty = (p: IdentityNode) => igBot(p) ? Math.min(45, Math.max(15, Math.round((p.instagramBot!.botScore! - 40) * 0.75)))
    : p.instagramBot!.riskLevel === "medium" || p.instagramBot!.botScore! >= 40 ? Math.round(Math.max(0, p.instagramBot!.botScore! - 40) / 4) : 0;
  const igRanked = instagram.map(p => ({ p, points: igPenalty(p) })).filter(x => x.points > 0).sort((a, b) => b.points - a.points);
  if (igRanked.length) {
    const points = Math.min(50, igRanked[0]!.points + (igRanked.filter(x => igBot(x.p)).length - (igBot(igRanked[0]!.p) ? 1 : 0)) * 5);
    adjustments.push({ key: "instagram_bot", label: "Bot Instagram terdeteksi (Apify)", points: -points,
      detail: `${igRanked.map(x => `${x.p.label} botScore ${x.p.instagramBot!.botScore}/100${igBot(x.p) ? " (terindikasi bot)" : " (risiko sedang)"}`).join(", ")}. Terindikasi bot: −(botScore − 40) × 0,75, min. 15, maks. 45; risiko sedang: −(botScore − 40) ÷ 4; +5 per akun bot tambahan, total maks. 50.` });
  }
  // user-scanner run on the searched username/email itself.
  const targetId = report.nodes.find(n => n.kind === "target")?.id ?? "target";
  const targetRun = report.userScanner?.runs.find(r => r.nodeId === targetId && r.status === "ok");
  if (targetRun && targetRun.found + targetRun.registered === 0) {
    adjustments.push({ key: "user_scanner_missing", label: "Tidak terdeteksi user-scanner", points: -15,
      detail: `user-scanner memeriksa ${targetRun.checked} situs untuk ${targetRun.kind === "email" ? "email" : "username"} ini dan tidak menemukan akun atau registrasi apa pun.` });
    const cross = factors.find(f => f.key === "cross_platform")!;
    if (cross.score === null) { cross.score = 0; cross.detail = "user-scanner tidak mendeteksi akun untuk target ini."; }
  } else if (targetRun && targetRun.found > 0 && !profiles.some(p => p.userScanner?.confidence === "confirmed" || p.userScanner?.confidence === "likely")) {
    adjustments.push({ key: "user_scanner_unconfirmed", label: "Akun user-scanner belum terkonfirmasi", points: -5,
      detail: `user-scanner menemukan ${targetRun.found} akun, tetapi tidak satu pun dinilai confirmed/likely oleh cross-scan.` });
  }
  const deduction = adjustments.reduce((sum, a) => sum + a.points, 0);

  const coverage = factors.reduce((sum, f) => sum + (f.score === null ? 0 : f.weight), 0);
  const reasons: string[] = [];
  // Without any account, "no reports" alone must never read as a valid identity.
  if (!profiles.length && !(contactTarget && registeredPlatforms)) reasons.push("Belum ada akun yang ditemukan untuk dinilai.");
  // A phone-only graph has nothing the report databases can check (username/email only).
  const abuseCheckable = report.kind !== "phone" || report.nodes.some(n => n.kind === "email");
  if (abuseCheckable && factors.find(f => f.key === "abuse_reports")!.score === null) reasons.push("Pemeriksaan laporan penyalahgunaan wajib tersedia.");
  if (coverage < 50) reasons.push("Bobot faktor yang tersedia harus minimal 50%.");
  let score = reasons.length ? null : clamp(factors.reduce((sum, f) => sum + (f.score ?? 0) * f.weight, 0) / coverage + deduction);

  // ── Risk indices: what decides scam / bot / safe ──────────────────────────────────────────
  const scamSignals: RiskSignal[] = [];
  const disposable = hits.filter(h => h.source === "Domain sekali pakai").length;
  const otherWeak = weak - disposable;
  if (strong) scamSignals.push({ label: "Email/domain dilaporkan", points: Math.min(100, 70 + (strong - 1) * 10), detail: `${strong} laporan kuat pada email atau domain yang sama persis (StopForumSpam/URLhaus/ThreatFox).` });
  if (disposable) scamSignals.push({ label: "Email sekali pakai", points: 25, detail: "Domain email adalah layanan email sekali pakai, sering dipakai untuk akun palsu." });
  if (otherWeak > 0) scamSignals.push({ label: "Kecocokan laporan lemah", points: Math.min(30, otherWeak * 15), detail: `${otherWeak} kecocokan lemah (username yang sama atau host pernah memuat malware); bisa milik pihak lain.` });
  // Text set by contact-osint when the DNS lookup found no MX record.
  if (report.nodes.some(n => n.kind === "domain" && /tidak memiliki record MX/.test(n.detail))) scamSignals.push({ label: "Domain email tanpa MX", points: 20, detail: "Domain email tidak dapat menerima surat; alamat kemungkinan fiktif." });
  if (report.nodes.some(n => n.kind === "phone_info" && n.evidence === "metadata" && /VoIP|Tarif premium/.test(n.label))) scamSignals.push({ label: "Nomor VoIP / tarif premium", points: 10, detail: "Jenis nomor mudah dibuat anonim atau dipakai untuk penipuan tarif; bukan bukti penipuan." });
  if (contactTarget && footprintChecks && !registeredPlatforms && !profiles.length) scamSignals.push({ label: "Tanpa jejak registrasi", points: 10, detail: "Email/nomor tidak terdaftar di platform mana pun yang diperiksa dan tidak ada akun terkait: baru, sekali pakai, atau jarang dipakai." });
  const unlinked = report.combined?.inputs.filter(i => !report.combined!.corroborated.includes(i.nodeId)).length ?? 0;
  if (unlinked) scamSignals.push({ label: "Kontak tidak terhubung ke akun", points: 10, detail: `${unlinked} email/nomor yang diberikan bersama target tidak dihubungkan oleh sumber mana pun.` });
  if (conflicting > confirmed) scamSignals.push({ label: "Identitas bertentangan", points: 10, detail: `${conflicting} akun bertentangan dengan ${confirmed} akun terkonfirmasi; handle mungkin dipakai beberapa pihak atau ditiru.` });
  const claimedPlaces = report.nodes.filter(n => n.kind === "place" && n.place?.unclaimed === false && !n.place.closed).length;
  if (claimedPlaces && scamSignals.length && !strong) scamSignals.push({ label: "Listing bisnis terverifikasi", points: -10, detail: `${claimedPlaces} listing Google Maps yang diklaim pemiliknya mencantumkan nomor/domain ini.` });
  const scamScore = clamp(scamSignals.reduce((sum, x) => sum + x.points, 0));

  const botSignals: RiskSignal[] = [];
  if (igLikely.length) {
    const worst = Math.max(...igLikely.map(p => p.instagramBot!.botScore!));
    botSignals.push({ label: "Bot Instagram terdeteksi (Apify)", points: Math.min(100, Math.max(70, worst) + (igLikely.length - 1) * 5), detail: `${igLikely.map(p => `${p.label} ${p.instagramBot!.botScore}/100`).join(", ")} dinilai bot/akun palsu.` });
  } else {
    const medium = instagram.filter(p => !igClean(p));
    if (medium.length) botSignals.push({ label: "Instagram risiko sedang", points: Math.min(55, Math.round(Math.max(...medium.map(p => p.instagramBot!.botScore!)) * 0.6)), detail: `${medium.map(p => `${p.label} ${p.instagramBot!.botScore}/100`).join(", ")}: ada sinyal bot, belum cukup untuk dinyatakan bot.` });
  }
  const activityBots = scored.filter(p => p.botAssessment!.score! >= 70);
  if (activityBots.length * 2 > scored.length) botSignals.push({ label: "Pola posting otomatis", points: Math.max(70, Math.round(activityBots.reduce((sum, p) => sum + p.botAssessment!.score!, 0) / activityBots.length)), detail: `${activityBots.length} dari ${scored.length} akun yang punya metrik posting berskor otomatisasi ≥ 70.` });
  else if (activityBots.length) botSignals.push({ label: "Sebagian akun berpola otomatis", points: 40, detail: `${activityBots.length} dari ${scored.length} akun yang punya metrik posting berskor otomatisasi ≥ 70.` });
  else if (avgBot !== null && avgBot >= 31) botSignals.push({ label: "Aktivitas perlu diperiksa", points: Math.round(avgBot * 0.4), detail: `Rata-rata skor otomatisasi ${Math.round(avgBot)}/100 pada ${scored.length} akun.` });
  // Two independent methods agreeing is the worst case; otherwise the strongest signal counts.
  const botScore = clamp(Math.max(0, ...botSignals.map(x => x.points)) + (botSignals.filter(x => x.points >= 70).length > 1 ? 10 : 0));
  const risks = { scam: { score: scamScore, level: riskLevel(scamScore), signals: scamSignals }, bot: { score: botScore, level: riskLevel(botScore), signals: botSignals } };

  // Classification: scam first, then bot; "safe" needs a high score AND both risks low.
  let verdict: TrustVerdict;
  if (scamScore >= RISK_HIGH) { verdict = "scam_indication"; if (score !== null) score = Math.min(score, 20); }
  else if (botScore >= RISK_HIGH) { verdict = "bot_indication"; if (score !== null) score = Math.min(score, 40); }
  else if (score === null) verdict = "insufficient_data";
  // Contradicting accounts outnumbering confirmed ones means the handle likely mixes several people.
  else verdict = score >= 70 && scamScore < RISK_MEDIUM && botScore < RISK_MEDIUM && conflicting <= confirmed ? "valid" : "needs_review";

  return { score, verdict, label: trustVerdictLabels[verdict], factors, coverage, reasons, adjustments, risks, version: "trust-v5",
    counts: { validAccounts: valid.length, unverifiedAccounts: profiles.length - valid.length, linkedAccounts: linked.length, strongReports: strong, weakReports: weak,
      scoredAccounts: scored.length, botLikeAccounts: botLike.length, confirmedAccounts: confirmed, likelyAccounts: likely, conflictingAccounts: conflicting,
      registeredPlatforms, footprintChecks, instagramChecked: instagram.length, instagramLikelyBots: igLikely.length, corroboratedAccounts: corroborated.length } };
}
