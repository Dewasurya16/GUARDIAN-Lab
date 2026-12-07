import { describe, expect, it } from "vitest";
import type { AbuseHit, IdentityNode, IdentityReport, MapsPlace } from "@/features/identity-osint/types";
import { assessIdentityTrust, RISK_HIGH, RISK_MEDIUM, riskLevel, trustVerdictLabels } from "@/features/identity-osint/trust-score";
import { calculateBotScore } from "@/features/identity-osint/bot-score";

const profile = (id: string, extra: Partial<IdentityNode> = {}): IdentityNode => ({ id, label: id, kind: "profile", evidence: "candidate", source: "Maigret", detail: "", url: `https://${id}.example/person`,
  availability: { status: "available", reason: "", checkedAt: "2026-12-01T00:00:00Z" }, ...extra });
const bot = (score: number) => ({ ...calculateBotScore({ ageDays: 400, postsPerDay: 10, intervalCv: 0.5, duplicatePercent: 0, sampleSize: 30, windowHours: 48 }), score });

function report(nodes: IdentityNode[], extra: Partial<IdentityReport> = {}): IdentityReport {
  return { kind: "username", target: "person", checkedAt: "2026-12-01T00:00:00Z", sources: [], notices: [], searches: [],
    nodes: [{ id: "target", label: "person", kind: "target", evidence: "input", source: "Input", detail: "" }, ...nodes],
    edges: nodes.filter(n => n.kind === "profile").map(n => ({ from: "target", to: n.id, label: "kandidat", evidence: "candidate" as const })),
    abuse: { checked: 2, hits: [] }, ...extra };
}

describe("identity trust score", () => {
  it("never calls a target valid when no account was found, even without reports", () => {
    const trust = assessIdentityTrust(report([]));
    expect(trust).toMatchObject({ score: null, verdict: "insufficient_data" });
    expect(trust.reasons).toContain("Belum ada akun yang ditemukan untuk dinilai.");
  });
  it("scores valid accounts and still counts the accounts linked to an email/phone", () => {
    const pub = { evidence: "published" as const };
    const input = report([profile("a", pub), profile("b", pub), profile("c", pub), profile("d", { availability: { status: "unverified", reason: "", checkedAt: "" } }),
      { id: "email-1", label: "p@example.com", kind: "email", evidence: "published", source: "Profil publik", detail: "" }]);
    input.edges.push({ from: "a", to: "email-1", label: "email dipublikasikan", evidence: "published" });
    const trust = assessIdentityTrust(input);
    expect(trust.counts).toMatchObject({ validAccounts: 3, corroboratedAccounts: 3, unverifiedAccounts: 1, linkedAccounts: 1 });
    // Only valid_accounts has data: 3 corroborated × 20 = 60 at weight 41 of 41.
    expect(trust).toMatchObject({ score: 60, verdict: "needs_review", coverage: 41, adjustments: [] });
  });
  it("counts accounts that only share the username at half weight (v4)", () => {
    const trust = assessIdentityTrust(report([profile("a"), profile("b"), profile("c", { evidence: "published" })]));
    expect(trust.factors.find(f => f.key === "valid_accounts")!.score).toBe(40); // 20 + 10 + 10
  });
  it("scores without an abuse check (trust-v6): a missing check is not a reason to withhold the score", () => {
    const trust = assessIdentityTrust(report([profile("a")], { abuse: undefined }));
    // One reachable account sharing the username: 10 points at weight 41 of 41.
    expect(trust).toMatchObject({ score: 10, verdict: "needs_review", reasons: [] });
  });
  it("flags a scam indication on a strong report regardless of account count", () => {
    const trust = assessIdentityTrust(report([profile("a"), profile("b"), profile("c"), profile("d"), profile("e")], { abuse: { checked: 2, hits: [{ subjectNodeId: "target", subject: "email", source: "StopForumSpam", strength: "strong", detail: "" }] } }));
    expect(trust.verdict).toBe("scam_indication");
    expect(trust.score).toBeLessThanOrEqual(20);
  });
  it("treats a username-only match as a low scam signal that does not lower the score", () => {
    const trust = assessIdentityTrust(report(["a", "b", "c", "d", "e"].map(id => profile(id, { evidence: "published" })), { abuse: { checked: 1, hits: [{ subjectNodeId: "target", subject: "username", source: "StopForumSpam", strength: "weak", detail: "" }] } }));
    expect(trust).toMatchObject({ score: 100, verdict: "valid", risks: { scam: { score: 15, level: "rendah" } } });
  });
  it("flags a bot indication when most scored accounts look automated", () => {
    const trust = assessIdentityTrust(report([profile("a", { botAssessment: bot(85) }), profile("b", { botAssessment: bot(90) }), profile("c", { botAssessment: bot(10) })]));
    expect(trust.verdict).toBe("bot_indication");
    expect(trust.score).toBeLessThanOrEqual(40);
  });
});

describe("identity trust score — removed assessments (trust-v6)", () => {
  const pub = (id: string, extra: Partial<IdentityNode> = {}) => profile(id, { evidence: "published", ...extra });
  const five = (extra: Partial<IdentityNode> = {}) => ["a", "b", "c", "d", "e"].map(id => pub(id, extra));
  const email = (): IdentityNode => ({ id: "email-1", label: "p@example.com", kind: "email", evidence: "published", source: "Profil publik", detail: "" });

  it("does not let abuse reports change the score; they only feed the scam risk", () => {
    const clean = assessIdentityTrust(report(five()));
    const weak = assessIdentityTrust(report(five(), { abuse: { checked: 2, hits: [{ subjectNodeId: "target", subject: "username", source: "StopForumSpam", strength: "weak", detail: "" }] } }));
    const failed = assessIdentityTrust(report(five(), { abuse: { checked: 1, incomplete: true, hits: [] } }));
    const missing = assessIdentityTrust(report(five(), { abuse: undefined }));
    expect([clean.score, weak.score, failed.score, missing.score]).toEqual([100, 100, 100, 100]);
    expect(weak.risks.scam).toMatchObject({ score: 15, level: "rendah" });
  });
  it("does not let accounts linked to an email/phone change the score", () => {
    const linked = report([...five(), email()]);
    linked.edges.push({ from: "a", to: "email-1", label: "email dipublikasikan", evidence: "published" });
    const unlinked = report([...five(), email()]);
    expect([assessIdentityTrust(linked).score, assessIdentityTrust(unlinked).score]).toEqual([100, 100]);
    expect(assessIdentityTrust(linked).counts.linkedAccounts).toBe(1);
  });
  it("does not let the human-activity (automation) score of accounts change the score", () => {
    const calm = assessIdentityTrust(report(five({ botAssessment: bot(20) })));
    const busy = assessIdentityTrust(report(five({ botAssessment: bot(50) })));
    expect([calm.score, busy.score]).toEqual([100, 100]);
    // Automation still shows in the bot risk index.
    expect(busy.risks.bot.signals.map(s => s.label)).toEqual(["Aktivitas perlu diperiksa"]);
  });
});

describe("identity trust score — user-scanner parameters (trust-v2)", () => {
  const us = (id: string, confidence: "confirmed" | "likely" | "candidate" | "conflicting" | null, name?: string) =>
    profile(id, { userScanner: { site: id, username: "person", confidence, pivotSource: null, metadata: name ? { name } : {} } });
  const factor = (t: ReturnType<typeof assessIdentityTrust>, key: string) => t.factors.find(f => f.key === key)!;

  it("rewards accounts confirmed across platforms and consistent names", () => {
    const trust = assessIdentityTrust(report([us("a", "confirmed", "Jane Doe"), us("b", "confirmed", "Jane D."), us("c", "likely", "jane"), us("d", null, "Jane Doe")]));
    // rating 25+25+12 = 62; names consistent 4/4 = 100 → 62×0.6 + 100×0.4 = 77
    expect(factor(trust, "cross_platform").score).toBe(77);
    expect(trust.counts).toMatchObject({ confirmedAccounts: 2, likelyAccounts: 1, conflictingAccounts: 0 });
  });
  it("penalises conflicting metadata and never calls a mixed handle valid", () => {
    const trust = assessIdentityTrust(report([us("a", "confirmed", "Jane Doe"), us("b", "conflicting", "Ken"), us("c", "conflicting", "Hemant"), us("d", null), us("e", null)]));
    // rating 25 − 30 → 0; names consistent 1/3 = 33 → 0×0.6 + 33×0.4 = 13
    expect(factor(trust, "cross_platform").score).toBe(13);
    expect(trust.verdict).not.toBe("valid");
  });
  it("uses only name consistency when no cross-scan rating exists (username sweep)", () => {
    const trust = assessIdentityTrust(report([us("a", null, "Linus Torvalds"), us("b", null, "Linus T"), us("c", null, "ken"), us("d", null, "Hemant")]));
    expect(factor(trust, "cross_platform").score).toBe(50);
  });
  it("scores the registration footprint of emails/phones", () => {
    const platforms = Array.from({ length: 4 }, (_, i) => ({ id: `platform-${i}`, label: `P${i}`, kind: "platform" as const, evidence: "candidate" as const, source: "user-scanner", detail: "" }));
    const trust = assessIdentityTrust(report([profile("a"), ...platforms], { userScanner: { runs: [{ kind: "email", target: "p@x.com", nodeId: "email-1", status: "ok", checked: 190, found: 0, registered: 4, errors: 0, emails: 0, phones: 0 }], skipped: 0 } }));
    expect(factor(trust, "registration_footprint")).toMatchObject({ score: 60 });
    expect(factor(assessIdentityTrust(report([profile("a")])), "registration_footprint").score).toBeNull();
  });
});

describe("identity trust score — deductions (trust-v4)", () => {
  const pub = (id: string, extra: Partial<IdentityNode> = {}) => profile(id, { evidence: "published", ...extra });
  const ig = (botScore: number, isLikelyBot: boolean, riskLevel: "low" | "medium" | "high") => ({ instagramBot: { status: "ok" as const, botScore, riskLevel, isLikelyBot, confidence: 0.9, reasonTags: [],
    displayName: null, metrics: { followers: null, following: null, postsCount: null, engagementRate: null, followerFollowingRatio: null, recentPostsSampled: null, avgLikes: null, avgComments: null, isVerified: null, isPrivate: null, hasDefaultProfilePic: null },
    sampledAt: "", source: "Apify / automation-lab~instagram-bot-detector" as const } });
  const run = (found: number, registered: number) => ({ userScanner: { runs: [{ kind: "username" as const, target: "person", nodeId: "target", status: "ok" as const, checked: 120, found, registered, errors: 0, emails: 0, phones: 0 }], skipped: 0 } });
  const accounts = () => ["a", "b", "c", "d", "e"].map(id => pub(id));

  it("deducts heavily when the Instagram detector says botScore 100", () => {
    const clean = assessIdentityTrust(report([...accounts(), pub("ig", ig(10, false, "low"))]));
    const botty = assessIdentityTrust(report([...accounts(), pub("ig", ig(100, true, "high"))]));
    expect(clean.adjustments).toEqual([]);
    expect(botty.adjustments[0]).toMatchObject({ key: "instagram_bot", points: -45 });
    expect(clean.score! - botty.score!).toBeGreaterThanOrEqual(45);
    expect(botty.verdict).toBe("bot_indication");
    expect(botty.label).toBe("Akun tidak valid — indikasi bot");
  });
  it("marks the identity not valid when any Instagram account is flagged as a bot", () => {
    const many = [...accounts(), pub("f"), pub("g"), pub("h")];
    const flagged = assessIdentityTrust(report([...many, pub("ig", ig(85, true, "high"))]));
    expect(flagged.verdict).toBe("bot_indication");
    expect(flagged.score!).toBeLessThanOrEqual(40);
    // Low-confidence "likely bot" without high risk is not a bot flag; medium risk is only a deduction.
    const weak = { ...ig(55, true, "medium"), instagramBot: { ...ig(55, true, "medium").instagramBot, confidence: 0.3 } };
    expect(assessIdentityTrust(report([...many, pub("ig", weak)])).verdict).not.toBe("bot_indication");
    expect(assessIdentityTrust(report([...many, pub("ig", ig(60, false, "medium"))])).verdict).not.toBe("bot_indication");
  });
  it("deducts a little for medium Instagram risk", () => {
    const t = assessIdentityTrust(report([...accounts(), pub("ig", ig(60, false, "medium"))]));
    expect(t.adjustments[0]).toMatchObject({ key: "instagram_bot", points: -5 });
  });
  it("deducts when user-scanner does not detect the target", () => {
    const base = assessIdentityTrust(report(accounts()));
    const missing = assessIdentityTrust(report(accounts(), run(0, 0)));
    expect(missing.adjustments[0]).toMatchObject({ key: "user_scanner_missing", points: -15 });
    expect(missing.factors.find(f => f.key === "cross_platform")!.score).toBe(0);
    expect(missing.score!).toBeLessThan(base.score! - 15);
    const unconfirmed = assessIdentityTrust(report(accounts(), run(3, 0)));
    expect(unconfirmed.adjustments[0]).toMatchObject({ key: "user_scanner_unconfirmed", points: -5 });
    const notRun = assessIdentityTrust(report(accounts()));
    expect(notRun.adjustments).toEqual([]); // no penalty when user-scanner did not run
  });
});

describe("identity trust score — classification (trust-v6)", () => {
  type Trust = ReturnType<typeof assessIdentityTrust>;
  const pub = (id: string, extra: Partial<IdentityNode> = {}) => profile(id, { evidence: "published", ...extra });
  /** n accounts published by a source: enough for a full valid_accounts factor from 5 up. */
  const accounts = (n = 5) => Array.from({ length: n }, (_, i) => pub(`acc-${i}`));
  const node = (id: string, kind: IdentityNode["kind"], label: string, extra: Partial<IdentityNode> = {}): IdentityNode => ({ id, label, kind, evidence: "metadata", source: "Test", detail: "", ...extra });
  const hit = (source: AbuseHit["source"], strength: AbuseHit["strength"], subject: AbuseHit["subject"] = "email"): AbuseHit => ({ subjectNodeId: "target", subject, source, strength, detail: "" });
  const strong = () => hit("StopForumSpam", "strong");
  const weakUsername = () => hit("StopForumSpam", "weak", "username");
  const disposable = () => hit("Domain sekali pakai", "weak", "domain");
  const abuse = (...hits: AbuseHit[]) => ({ abuse: { checked: 2, hits } });
  const platforms = (n: number) => Array.from({ length: n }, (_, i) => node(`platform-${i}`, "platform", `P${i}`, { evidence: "candidate" }));
  const checksRun = (emails = 1, phones = 0) => ({ registrations: { emails, phones, platforms: 0, skipped: 0 } });
  const noMx = () => node("domain-1", "domain", "example.test", { detail: "Domain example.test tidak memiliki record MX." });
  const phoneMeta = (type: string) => node("phoneinfo-1", "phone_info", `Indonesia · ${type}`);
  const place = (extra: Partial<MapsPlace> = {}, id = "place-1"): IdentityNode => node(id, "place", "Toko Contoh", { evidence: "published", place: { name: "Toko Contoh", category: "Toko", address: "Jl. Contoh 1, Jakarta", countryCode: "ID", lat: -6.2, lng: 106.8,
    phone: "+6281234567890", website: null, rating: 4.5, reviewsCount: 12, unclaimed: false, closed: null, mapsUrl: "https://maps.google.com/?cid=1", matchedBy: "phone", matchedValue: "+6281234567890", scrapedAt: "2026-12-01T00:00:00Z",
    source: "Apify / compass~crawler-google-places", ...extra } });
  const ig = (botScore: number, isLikelyBot: boolean, risk: "low" | "medium" | "high", confidence = 0.9) => ({ instagramBot: { status: "ok" as const, botScore, riskLevel: risk, isLikelyBot, confidence, reasonTags: [],
    displayName: null, metrics: { followers: null, following: null, postsCount: null, engagementRate: null, followerFollowingRatio: null, recentPostsSampled: null, avgLikes: null, avgComments: null, isVerified: null, isPrivate: null, hasDefaultProfilePic: null },
    sampledAt: "", source: "Apify / automation-lab~instagram-bot-detector" as const } });
  const us = (id: string, confidence: "confirmed" | "likely" | "candidate" | "conflicting" | null) => profile(id, { userScanner: { site: id, username: "person", confidence, pivotSource: null, metadata: {} } });
  const scored = (...scores: number[]) => scores.map((score, i) => profile(`bot-${i}`, { botAssessment: bot(score) }));
  /** [label, points] of every signal behind one risk index. */
  const signals = (t: Trust, risk: "scam" | "bot") => t.risks[risk].signals.map(s => [s.label, s.points]);
  const weights = (t: Trust) => Object.fromEntries(t.factors.map(f => [f.key, f.weight]));
  const NO_ACCOUNTS = "Belum ada akun yang ditemukan untuk dinilai.";

  describe("risk indices", () => {
    it("reports version trust-v6 and two empty, low risk indices for a clean identity", () => {
      const trust = assessIdentityTrust(report(accounts()));
      expect(trust.version).toBe("trust-v6");
      expect(trust.risks).toEqual({ scam: { score: 0, level: "rendah", signals: [] }, bot: { score: 0, level: "rendah", signals: [] } });
    });
    it("maps a risk score to a level at the 30 and 60 thresholds", () => {
      expect([RISK_MEDIUM, RISK_HIGH]).toEqual([30, 60]);
      expect([0, 29].map(riskLevel)).toEqual(["rendah", "rendah"]);
      expect([30, 59].map(riskLevel)).toEqual(["sedang", "sedang"]);
      expect([60, 100].map(riskLevel)).toEqual(["tinggi", "tinggi"]);
    });
    it("gives every signal a label, points and a detail sentence", () => {
      const trust = assessIdentityTrust(report([...accounts(), pub("ig", ig(85, true, "high"))], abuse(strong())));
      for (const signal of [...trust.risks.scam.signals, ...trust.risks.bot.signals]) {
        expect(signal.label).not.toBe("");
        expect(signal.detail).not.toBe("");
        expect(Number.isInteger(signal.points)).toBe(true);
      }
      expect(trust.risks.scam.signals).toHaveLength(1);
      expect(trust.risks.bot.signals).toHaveLength(1);
    });
    it("uses the new verdict labels", () => {
      expect(trustVerdictLabels).toMatchObject({ valid: "Aman — indikasi akun valid", scam_indication: "Indikasi scam / penyalahgunaan", bot_indication: "Akun tidak valid — indikasi bot" });
      expect(assessIdentityTrust(report(accounts())).label).toBe("Aman — indikasi akun valid");
      expect(assessIdentityTrust(report(accounts(), abuse(strong()))).label).toBe("Indikasi scam / penyalahgunaan");
      expect(assessIdentityTrust(report([...accounts(), pub("ig", ig(85, true, "high"))])).label).toBe("Akun tidak valid — indikasi bot");
    });
  });

  describe("scam risk signals", () => {
    it("scores a strong report 70, plus 10 per extra report, up to 100", () => {
      const withStrong = (n: number) => assessIdentityTrust(report(accounts(), abuse(...Array.from({ length: n }, strong))));
      expect(signals(withStrong(1), "scam")).toEqual([["Email/domain dilaporkan", 70]]);
      expect(withStrong(1).risks.scam).toMatchObject({ score: 70, level: "tinggi" });
      expect(signals(withStrong(2), "scam")).toEqual([["Email/domain dilaporkan", 80]]);
      expect(signals(withStrong(4), "scam")).toEqual([["Email/domain dilaporkan", 100]]);
      expect(signals(withStrong(6), "scam")).toEqual([["Email/domain dilaporkan", 100]]);
      expect(withStrong(6).risks.scam.score).toBe(100);
    });
    it("scores a disposable email domain 25, separately from other weak hits", () => {
      const trust = assessIdentityTrust(report(accounts(), abuse(disposable())));
      expect(signals(trust, "scam")).toEqual([["Email sekali pakai", 25]]);
      expect(trust.risks.scam).toMatchObject({ score: 25, level: "rendah" });
      const both = assessIdentityTrust(report(accounts(), abuse(disposable(), weakUsername())));
      expect(signals(both, "scam")).toEqual([["Email sekali pakai", 25], ["Kecocokan laporan lemah", 15]]);
      expect(both.risks.scam).toMatchObject({ score: 40, level: "sedang" });
    });
    it("scores other weak hits 15 each, at most 30", () => {
      const withWeak = (...hits: AbuseHit[]) => assessIdentityTrust(report(accounts(), abuse(...hits)));
      expect(signals(withWeak(weakUsername()), "scam")).toEqual([["Kecocokan laporan lemah", 15]]);
      expect(signals(withWeak(hit("URLhaus", "weak", "domain")), "scam")).toEqual([["Kecocokan laporan lemah", 15]]);
      expect(signals(withWeak(weakUsername(), hit("URLhaus", "weak", "domain")), "scam")).toEqual([["Kecocokan laporan lemah", 30]]);
      expect(signals(withWeak(weakUsername(), weakUsername(), hit("ThreatFox", "weak", "domain")), "scam")).toEqual([["Kecocokan laporan lemah", 30]]);
    });
    it("scores an email domain without an MX record 20", () => {
      expect(signals(assessIdentityTrust(report([...accounts(), noMx()])), "scam")).toEqual([["Domain email tanpa MX", 20]]);
      // The detail text written when MX records exist must not trigger the signal.
      const withMx = node("domain-1", "domain", "example.test", { detail: "Domain example.test memiliki 2 record MX (mx1.example.test, mx2.example.test), sehingga dapat menerima email. Ini tidak membuktikan mailbox tertentu ada." });
      expect(signals(assessIdentityTrust(report([...accounts(), withMx])), "scam")).toEqual([]);
      // Neither does the same sentence on a node that is not a domain.
      expect(signals(assessIdentityTrust(report([...accounts(), node("email-1", "email", "p@example.test", { detail: "Domain example.test tidak memiliki record MX." })])), "scam")).toEqual([]);
    });
    it("scores a VoIP or premium-rate phone 10, from the phone metadata node label", () => {
      expect(signals(assessIdentityTrust(report([...accounts(), phoneMeta("VoIP")])), "scam")).toEqual([["Nomor VoIP / tarif premium", 10]]);
      expect(signals(assessIdentityTrust(report([...accounts(), phoneMeta("Tarif premium")])), "scam")).toEqual([["Nomor VoIP / tarif premium", 10]]);
      expect(signals(assessIdentityTrust(report([...accounts(), phoneMeta("Seluler")])), "scam")).toEqual([]);
      // Only the libphonenumber metadata node counts, not a published phone node that happens to carry the word.
      expect(signals(assessIdentityTrust(report([...accounts(), node("phone-1", "phone_info", "VoIP", { evidence: "published" })])), "scam")).toEqual([]);
    });
    it("scores an email/phone target with registration checks but no registered platform and no account 10", () => {
      const email = { kind: "email" as const, target: "p@example.com" };
      expect(signals(assessIdentityTrust(report([], { ...email, ...checksRun() })), "scam")).toEqual([["Tanpa jejak registrasi", 10]]);
      expect(signals(assessIdentityTrust(report([], { kind: "phone", target: "+6281234567890", ...checksRun(0, 1) })), "scam")).toEqual([["Tanpa jejak registrasi", 10]]);
      // A user-scanner email run counts as a registration check too.
      const run = { userScanner: { runs: [{ kind: "email" as const, target: "p@example.com", nodeId: "email-9", status: "ok" as const, checked: 190, found: 0, registered: 0, errors: 0, emails: 0, phones: 0 }], skipped: 0 } };
      expect(signals(assessIdentityTrust(report([], { ...email, ...run })), "scam")).toEqual([["Tanpa jejak registrasi", 10]]);
      // Not when no check ran, a platform is registered, an account exists, or the target is a username.
      expect(signals(assessIdentityTrust(report([], email)), "scam")).toEqual([]);
      expect(signals(assessIdentityTrust(report(platforms(1), { ...email, ...checksRun() })), "scam")).toEqual([]);
      expect(signals(assessIdentityTrust(report([profile("a")], { ...email, ...checksRun() })), "scam")).toEqual([]);
      expect(signals(assessIdentityTrust(report([], checksRun())), "scam")).toEqual([]);
    });
    it("scores combined inputs that no source linked to the target 10", () => {
      const inputs = [{ kind: "email" as const, value: "p@example.com", nodeId: "email-1" }, { kind: "phone" as const, value: "+6281234567890", nodeId: "phone-1" }];
      const unlinked = assessIdentityTrust(report(accounts(), { combined: { inputs, corroborated: ["email-1"] } }));
      expect(signals(unlinked, "scam")).toEqual([["Kontak tidak terhubung ke akun", 10]]);
      expect(signals(assessIdentityTrust(report(accounts(), { combined: { inputs, corroborated: [] } })), "scam")).toEqual([["Kontak tidak terhubung ke akun", 10]]);
      expect(signals(assessIdentityTrust(report(accounts(), { combined: { inputs, corroborated: ["email-1", "phone-1"] } })), "scam")).toEqual([]);
      expect(signals(assessIdentityTrust(report(accounts(), { combined: { inputs: [], corroborated: [] } })), "scam")).toEqual([]);
    });
    it("scores conflicting user-scanner accounts outnumbering confirmed ones 10", () => {
      const mixed = assessIdentityTrust(report([us("a", "confirmed"), us("b", "conflicting"), us("c", "conflicting")]));
      expect(signals(mixed, "scam")).toEqual([["Identitas bertentangan", 10]]);
      expect(signals(assessIdentityTrust(report([us("a", "confirmed"), us("b", "conflicting")])), "scam")).toEqual([]);
      expect(signals(assessIdentityTrust(report([us("a", "conflicting")])), "scam")).toEqual([["Identitas bertentangan", 10]]);
    });
    it("subtracts 10 when a claimed, open Google Maps listing matches and another signal exists", () => {
      const trust = assessIdentityTrust(report([...accounts(), place()], abuse(weakUsername())));
      expect(signals(trust, "scam")).toEqual([["Kecocokan laporan lemah", 15], ["Listing bisnis terverifikasi", -10]]);
      expect(trust.risks.scam).toMatchObject({ score: 5, level: "rendah" });
      // Several listings still mitigate once, and the index never drops below zero.
      const voip = assessIdentityTrust(report([...accounts(), phoneMeta("VoIP"), place(), place({}, "place-2")]));
      expect(signals(voip, "scam")).toEqual([["Nomor VoIP / tarif premium", 10], ["Listing bisnis terverifikasi", -10]]);
      expect(voip.risks.scam.score).toBe(0);
    });
    it("lets the Google Maps mitigation move a medium scam risk back to low", () => {
      const twoWeak = abuse(weakUsername(), weakUsername());
      const without = assessIdentityTrust(report(accounts(), twoWeak));
      const withPlace = assessIdentityTrust(report([...accounts(), place()], twoWeak));
      expect(without).toMatchObject({ score: 100, verdict: "needs_review", risks: { scam: { score: 30, level: "sedang" } } });
      expect(withPlace).toMatchObject({ score: 100, verdict: "valid", risks: { scam: { score: 20, level: "rendah" } } });
    });
    it("does not apply the mitigation without a signal, with a strong report, or for an unclaimed/closed listing", () => {
      expect(signals(assessIdentityTrust(report([...accounts(), place()])), "scam")).toEqual([]);
      const reported = assessIdentityTrust(report([...accounts(), place()], abuse(strong(), weakUsername())));
      expect(signals(reported, "scam")).toEqual([["Email/domain dilaporkan", 70], ["Kecocokan laporan lemah", 15]]);
      expect(reported.risks.scam.score).toBe(85);
      for (const listing of [place({ unclaimed: true }), place({ unclaimed: null }), place({ closed: "permanent" }), place({ closed: "temporary" })])
        expect(signals(assessIdentityTrust(report([...accounts(), listing], abuse(weakUsername()))), "scam")).toEqual([["Kecocokan laporan lemah", 15]]);
    });
    it("sums the signal points and clamps the index to 100", () => {
      const nodes = [us("a", "conflicting"), noMx(), phoneMeta("VoIP")];
      const trust = assessIdentityTrust(report(nodes, { ...abuse(strong(), disposable(), weakUsername()), combined: { inputs: [{ kind: "email", value: "p@example.test", nodeId: "email-1" }], corroborated: [] } }));
      // 70 + 25 + 15 + 20 + 10 + 10 + 10 = 160 → 100
      expect(signals(trust, "scam").map(([, points]) => points)).toEqual([70, 25, 15, 20, 10, 10, 10]);
      expect(trust.risks.scam).toMatchObject({ score: 100, level: "tinggi" });
    });
  });

  describe("scam verdict", () => {
    it("flags a scam indication at scam risk ≥ 60 and caps the score at 20", () => {
      const trust = assessIdentityTrust(report(accounts(), abuse(strong())));
      // (100×41) / 41 = 100 before the cap.
      expect(trust).toMatchObject({ verdict: "scam_indication", score: 20, label: "Indikasi scam / penyalahgunaan" });
      // A score already below the cap is kept: (10×41) / 41 = 10.
      expect(assessIdentityTrust(report([profile("a")], abuse(strong())))).toMatchObject({ verdict: "scam_indication", score: 10 });
    });
    it("reaches the scam verdict from accumulated weak signals, without a strong report", () => {
      // 25 + 15 + 20 = 60: exactly on the threshold.
      const onThreshold = assessIdentityTrust(report([...accounts(), noMx()], abuse(disposable(), weakUsername())));
      expect(onThreshold).toMatchObject({ verdict: "scam_indication", score: 20, risks: { scam: { score: 60, level: "tinggi" } }, counts: { strongReports: 0 } });
      // 25 + 30 = 55: medium risk only, so the score is not capped.
      const below = assessIdentityTrust(report(accounts(), abuse(disposable(), weakUsername(), weakUsername())));
      expect(below).toMatchObject({ verdict: "needs_review", score: 100, risks: { scam: { score: 55, level: "sedang" } } });
    });
    it("puts the scam verdict before the bot verdict", () => {
      const trust = assessIdentityTrust(report([...accounts(), pub("ig", ig(100, true, "high"))], abuse(strong())));
      expect(trust.risks.bot.level).toBe("tinggi");
      expect(trust.verdict).toBe("scam_indication");
      expect(trust.score!).toBeLessThanOrEqual(20);
    });
    it("classifies by risk even when the score itself cannot be computed", () => {
      const scam = assessIdentityTrust(report([], abuse(strong())));
      expect(scam).toMatchObject({ score: null, verdict: "scam_indication" });
      expect(scam.reasons).toContain(NO_ACCOUNTS);
      // Email target: the one account covers 17 + 17 = 34% of the weight, under the 40% minimum.
      const botOnly = assessIdentityTrust(report([pub("ig", ig(90, true, "high"))], { kind: "email", target: "p@example.com" }));
      expect(botOnly).toMatchObject({ score: null, verdict: "bot_indication" });
    });
  });

  describe("bot risk", () => {
    it("scores an Instagram account flagged by the Apify detector at least 70", () => {
      const flagged = assessIdentityTrust(report([...accounts(), pub("ig", ig(85, true, "high"))]));
      expect(signals(flagged, "bot")).toEqual([["Bot Instagram terdeteksi (Apify)", 85]]);
      expect(flagged.risks.bot).toMatchObject({ score: 85, level: "tinggi" });
      // High risk level with a botScore under 70 is still a flag: floor of 70.
      expect(signals(assessIdentityTrust(report([...accounts(), pub("ig", ig(50, false, "high"))])), "bot")).toEqual([["Bot Instagram terdeteksi (Apify)", 70]]);
      // isLikelyBot with enough evidence confidence is a flag even at medium risk.
      expect(signals(assessIdentityTrust(report([...accounts(), pub("ig", ig(62, true, "medium", 0.5))])), "bot")).toEqual([["Bot Instagram terdeteksi (Apify)", 70]]);
    });
    it("adds 5 per extra flagged Instagram account on top of the worst botScore, up to 100", () => {
      const two = assessIdentityTrust(report([...accounts(), pub("ig-1", ig(60, false, "high")), pub("ig-2", ig(85, true, "high"))]));
      expect(signals(two, "bot")).toEqual([["Bot Instagram terdeteksi (Apify)", 90]]);
      expect(two.counts.instagramLikelyBots).toBe(2);
      const capped = assessIdentityTrust(report([...accounts(), pub("ig-1", ig(100, true, "high")), pub("ig-2", ig(98, true, "high")), pub("ig-3", ig(97, true, "high"))]));
      expect(signals(capped, "bot")).toEqual([["Bot Instagram terdeteksi (Apify)", 100]]);
      expect(capped.risks.bot.score).toBe(100);
    });
    it("scores Instagram medium risk at 60% of the botScore, capped at 55", () => {
      const medium = assessIdentityTrust(report([...accounts(), pub("ig", ig(60, false, "medium"))]));
      expect(signals(medium, "bot")).toEqual([["Instagram risiko sedang", 36]]);
      expect(medium.risks.bot).toMatchObject({ score: 36, level: "sedang" });
      expect(signals(assessIdentityTrust(report([...accounts(), pub("ig", ig(95, false, "medium"))])), "bot")).toEqual([["Instagram risiko sedang", 55]]);
      // A low-confidence "likely bot" is not a flag, only a medium-risk signal.
      expect(signals(assessIdentityTrust(report([...accounts(), pub("ig", ig(55, true, "medium", 0.3))])), "bot")).toEqual([["Instagram risiko sedang", 33]]);
      // The worst medium account decides.
      expect(signals(assessIdentityTrust(report([...accounts(), pub("ig-1", ig(45, false, "medium")), pub("ig-2", ig(70, false, "medium"))])), "bot")).toEqual([["Instagram risiko sedang", 42]]);
    });
    it("adds no bot signal for a clean Instagram account or one the detector could not assess", () => {
      expect(assessIdentityTrust(report([...accounts(), pub("ig", ig(10, false, "low"))])).risks.bot).toEqual({ score: 0, level: "rendah", signals: [] });
      const notFound = { instagramBot: { ...ig(90, true, "high").instagramBot, status: "not_found" as const } };
      expect(assessIdentityTrust(report([...accounts(), pub("ig", notFound)])).risks.bot.signals).toEqual([]);
    });
    it("drops the medium-risk signal once another Instagram account is flagged", () => {
      const trust = assessIdentityTrust(report([...accounts(), pub("ig-1", ig(60, false, "medium")), pub("ig-2", ig(80, true, "high"))]));
      expect(signals(trust, "bot")).toEqual([["Bot Instagram terdeteksi (Apify)", 80]]);
    });
    it("scores a majority of automated accounts at their average, at least 70", () => {
      // 2 of 3 at ≥ 70; average of those two = 87.5 → 88.
      const trust = assessIdentityTrust(report(scored(85, 90, 10)));
      expect(signals(trust, "bot")).toEqual([["Pola posting otomatis", 88]]);
      expect(trust.risks.bot).toMatchObject({ score: 88, level: "tinggi" });
      expect(signals(assessIdentityTrust(report(scored(70, 72))), "bot")).toEqual([["Pola posting otomatis", 71]]);
      expect(signals(assessIdentityTrust(report(scored(70))), "bot")).toEqual([["Pola posting otomatis", 70]]);
    });
    it("scores automated accounts that are not a majority 40", () => {
      const minority = assessIdentityTrust(report(scored(85, 10, 10)));
      expect(signals(minority, "bot")).toEqual([["Sebagian akun berpola otomatis", 40]]);
      expect(minority.risks.bot).toMatchObject({ score: 40, level: "sedang" });
      // Exactly half is not a majority.
      expect(signals(assessIdentityTrust(report(scored(95, 10))), "bot")).toEqual([["Sebagian akun berpola otomatis", 40]]);
    });
    it("scores an elevated average without any automated account at 40% of the average", () => {
      const elevated = assessIdentityTrust(report(scored(50, 40)));
      expect(signals(elevated, "bot")).toEqual([["Aktivitas perlu diperiksa", 18]]);
      expect(elevated.risks.bot.level).toBe("rendah");
      expect(signals(assessIdentityTrust(report(scored(31))), "bot")).toEqual([["Aktivitas perlu diperiksa", 12]]);
      expect(signals(assessIdentityTrust(report(scored(30, 30))), "bot")).toEqual([]);
      expect(signals(assessIdentityTrust(report(scored(20, 10))), "bot")).toEqual([]);
    });
    it("adds 10 when the Instagram detector and the activity pattern both reach 70", () => {
      const both = assessIdentityTrust(report([pub("ig", { ...ig(85, true, "high"), botAssessment: bot(90) }), profile("b", { botAssessment: bot(80) })]));
      expect(signals(both, "bot")).toEqual([["Bot Instagram terdeteksi (Apify)", 85], ["Pola posting otomatis", 85]]);
      expect(both.risks.bot.score).toBe(95);
      // Strongest signal alone when the second method is below 70: no bonus.
      const one = assessIdentityTrust(report([pub("ig", ig(85, true, "high")), ...scored(90, 10, 10)]));
      expect(signals(one, "bot")).toEqual([["Bot Instagram terdeteksi (Apify)", 85], ["Sebagian akun berpola otomatis", 40]]);
      expect(one.risks.bot.score).toBe(85);
      // The bonus is clamped to 100.
      const max = assessIdentityTrust(report([pub("ig", { ...ig(100, true, "high"), botAssessment: bot(100) })]));
      expect(max.risks.bot.score).toBe(100);
    });
    it("flags a bot indication at bot risk ≥ 60 and caps the score at 40", () => {
      // (100×41 + 15×17) / 58 = 75.1, minus the 34-point Instagram deduction = 41 before the cap.
      const trust = assessIdentityTrust(report([...accounts(), pub("ig", ig(85, true, "high"))]));
      expect(trust).toMatchObject({ verdict: "bot_indication", score: 40, label: "Akun tidak valid — indikasi bot" });
      // Majority automation (3 of 3 scored accounts): (100×41) / 41 = 100 before the cap.
      expect(assessIdentityTrust(report([...accounts(), ...scored(80, 90, 85)]))).toMatchObject({ verdict: "bot_indication", score: 40 });
      // A score already below the cap is kept: two reachable username matches, (20×41) / 41 = 20.
      expect(assessIdentityTrust(report(scored(80, 90)))).toMatchObject({ verdict: "bot_indication", score: 20 });
    });
  });

  describe("verdict: valid needs a high score and both risks low", () => {
    it("is valid at score ≥ 70 with scam and bot risk below 30", () => {
      const trust = assessIdentityTrust(report(accounts()));
      expect(trust).toMatchObject({ score: 100, verdict: "valid" });
      // One weak username hit: scam risk 15, still low.
      const weak = assessIdentityTrust(report(accounts(), abuse(weakUsername())));
      expect(weak).toMatchObject({ score: 100, verdict: "valid", risks: { scam: { score: 15, level: "rendah" } } });
    });
    it("needs review at score ≥ 70 when the scam risk is medium", () => {
      const trust = assessIdentityTrust(report(accounts(), abuse(weakUsername(), weakUsername())));
      expect(trust.score).toBe(100);
      expect(trust.risks.scam).toMatchObject({ score: 30, level: "sedang" });
      expect(trust.verdict).toBe("needs_review");
      expect(trust.label).toBe("Perlu tinjauan analis");
    });
    it("needs review at score ≥ 70 when the bot risk is medium", () => {
      // (100×41 + 40×17) / 58 = 82.4, minus 5 for medium Instagram risk = 77.
      const trust = assessIdentityTrust(report([...accounts(), pub("ig", ig(60, false, "medium"))]));
      expect(trust).toMatchObject({ score: 77, verdict: "needs_review", risks: { scam: { level: "rendah" }, bot: { score: 36, level: "sedang" } } });
      const minority = assessIdentityTrust(report([...accounts(), ...scored(85, 10, 10).map(p => ({ ...p, evidence: "published" as const }))]));
      expect(minority.score!).toBeGreaterThanOrEqual(70);
      expect(minority).toMatchObject({ verdict: "needs_review", risks: { bot: { score: 40 } } });
    });
    it("needs review below 70 even when both risks are low", () => {
      // (20×41) / 41 = 20
      const trust = assessIdentityTrust(report([profile("a"), profile("b")]));
      expect(trust).toMatchObject({ score: 20, verdict: "needs_review", risks: { scam: { score: 0 }, bot: { score: 0 } } });
      // (70×41) / 41 = 70: three corroborated and one username-only account reach the line.
      expect(assessIdentityTrust(report([pub("a"), pub("b"), pub("c"), profile("d")]))).toMatchObject({ score: 70, verdict: "valid" });
    });
    it("needs review when conflicting accounts outnumber confirmed ones, although the scam risk stays low", () => {
      // A clean Instagram account and 7 registered platforms keep the score high despite the conflicts.
      const extras = [pub("ig", ig(10, false, "low")), ...platforms(7)];
      const mixed = [...accounts(), ...extras, us("x", "confirmed"), us("y", "conflicting"), us("z", "conflicting")];
      const trust = assessIdentityTrust(report(mixed, checksRun()));
      // (100×41 + 0×25 + 100×17 + 100×17) / 100 = 75
      expect(trust).toMatchObject({ score: 75, verdict: "needs_review", risks: { scam: { score: 10, level: "rendah" } }, counts: { confirmedAccounts: 1, conflictingAccounts: 2 } });
      // As many confirmed as conflicting accounts is not a contradiction: (100×41 + 20×25 + 100×17 + 100×17) / 100 = 80.
      const balanced = assessIdentityTrust(report([...accounts(), ...extras, us("w", "confirmed"), us("x", "confirmed"), us("y", "conflicting"), us("z", "conflicting")], checksRun()));
      expect(balanced).toMatchObject({ score: 80, verdict: "valid" });
    });
    it("reports insufficient data when the score is null and neither risk is high", () => {
      const trust = assessIdentityTrust(report([]));
      expect(trust).toMatchObject({ score: null, verdict: "insufficient_data", label: "Data belum cukup" });
      // A medium bot risk does not turn missing data into a bot verdict (email target: 17% weight available).
      expect(assessIdentityTrust(report(scored(85, 10, 10), { kind: "email", target: "p@example.com" }))).toMatchObject({ score: null, verdict: "insufficient_data", risks: { bot: { level: "sedang" } } });
    });
  });

  describe("weights by target kind", () => {
    it("weights a username target mainly by its accounts", () => {
      // trust-v5 weights 25/15/10/10 without the three removed factors, scaled to 100.
      expect(weights(assessIdentityTrust(report(accounts())))).toEqual({ valid_accounts: 41, cross_platform: 25, registration_footprint: 17, instagram_bot: 17 });
    });
    it("weights an email or phone target mainly by its registration footprint", () => {
      // trust-v5 weights 10/10/30/10 scaled to 100.
      for (const extra of [{ kind: "email" as const, target: "p@example.com" }, { kind: "phone" as const, target: "+6281234567890" }])
        expect(weights(assessIdentityTrust(report(accounts(), extra)))).toEqual({ valid_accounts: 17, cross_platform: 17, registration_footprint: 49, instagram_bot: 17 });
    });
    it("keeps the weights summing to 100 for every kind", () => {
      for (const kind of ["username", "email", "phone"] as const)
        expect(assessIdentityTrust(report([], { kind })).factors.reduce((sum, f) => sum + f.weight, 0)).toBe(100);
    });
    it("scores the same graph differently for a username and for an email target", () => {
      const nodes = [profile("a"), ...platforms(6)];
      // Username: (10×41 + 90×17) / 58 = 33.
      const username = assessIdentityTrust(report(nodes, checksRun()));
      expect(username).toMatchObject({ score: 33, coverage: 58, verdict: "needs_review" });
      // Email: (10×17 + 90×49) / 66 = 69.
      const email = assessIdentityTrust(report(nodes, { kind: "email", target: "p@example.com", ...checksRun() }));
      expect(email).toMatchObject({ score: 69, coverage: 66, verdict: "needs_review" });
    });
  });

  describe("email and phone targets", () => {
    const email = { kind: "email" as const, target: "p@example.com" };
    const phone = { kind: "phone" as const, target: "+6281234567890" };

    it("scores an email target with registered platforms and no account", () => {
      // (75×49) / 49 = 75
      const trust = assessIdentityTrust(report(platforms(5), { ...email, ...checksRun() }));
      expect(trust.reasons).toEqual([]);
      expect(trust).toMatchObject({ score: 75, coverage: 49, verdict: "valid", counts: { registeredPlatforms: 5, footprintChecks: 1, validAccounts: 0 } });
      // A thin footprint is scored too, just lower: (15×49) / 49 = 15.
      expect(assessIdentityTrust(report(platforms(1), { ...email, ...checksRun() }))).toMatchObject({ score: 15, verdict: "needs_review", reasons: [] });
    });
    it("still blocks a username target that has registered platforms but no account", () => {
      const trust = assessIdentityTrust(report(platforms(5), checksRun()));
      expect(trust).toMatchObject({ score: null, verdict: "insufficient_data" });
      expect(trust.reasons).toContain(NO_ACCOUNTS);
    });
    it("still blocks an email target with neither accounts nor registered platforms", () => {
      const trust = assessIdentityTrust(report([], { ...email, ...checksRun() }));
      expect(trust).toMatchObject({ score: null, verdict: "insufficient_data", risks: { scam: { score: 10, level: "rendah" } } });
      expect(trust.reasons).toContain(NO_ACCOUNTS);
    });
    it("scores a phone-only target whether or not an abuse check ran", () => {
      // No phone report database exists, so the check is either absent or ran with nothing to check.
      for (const abuseCheck of [undefined, { checked: 0, hits: [] }]) {
        const input = report([pub("a"), ...platforms(4)], { ...phone, ...checksRun(0, 1), abuse: abuseCheck });
        input.edges = [{ from: "target", to: "a", label: "akun tertaut", evidence: "published" }];
        const trust = assessIdentityTrust(input);
        expect(trust.reasons).toEqual([]);
        // (20×17 + 60×49) / 66 = 49.7
        expect(trust).toMatchObject({ score: 50, coverage: 66, verdict: "needs_review", counts: { linkedAccounts: 1 } });
      }
    });
    it("has no reason to withhold the score of a phone target with registered platforms but no account", () => {
      // (60×49) / 49 = 60
      expect(assessIdentityTrust(report(platforms(4), { ...phone, ...checksRun(0, 1), abuse: undefined }))).toMatchObject({ score: 60, reasons: [] });
    });
    it("scores a phone target whose graph contains an email without an abuse check", () => {
      const nodes = [pub("a"), ...platforms(4), node("email-1", "email", "p@example.com", { evidence: "published" })];
      // (20×17 + 60×49) / 66 = 49.7
      expect(assessIdentityTrust(report(nodes, { ...phone, ...checksRun(1, 1), abuse: undefined }))).toMatchObject({ score: 50, verdict: "needs_review", reasons: [] });
    });
    it("scores username and email targets without an abuse check", () => {
      expect(assessIdentityTrust(report(accounts(), { abuse: undefined }))).toMatchObject({ score: 100, reasons: [] });
      expect(assessIdentityTrust(report(platforms(5), { ...email, ...checksRun(), abuse: undefined }))).toMatchObject({ score: 75, reasons: [] });
    });
  });
});

describe("identity trust score — profiles nobody checked (tool picker)", () => {
  // Maigret/Sherlock candidates without the profile check: no availability, no user-scanner rating.
  const unchecked = (id: string) => profile(id, { availability: undefined });

  it("leaves the valid-accounts factor empty instead of scoring 0", () => {
    const trust = assessIdentityTrust(report([unchecked("a"), unchecked("b"), unchecked("c")]));
    expect(trust.factors.find(f => f.key === "valid_accounts")?.score).toBeNull();
    expect(trust.score).toBeNull();
  });

  it("does not count unlinked extra contacts against the target when no profile could be read", () => {
    const trust = assessIdentityTrust(report([unchecked("a")], { combined: { inputs: [{ kind: "email", value: "x@example.com", nodeId: "email-x" }], corroborated: [] } }));
    expect(trust.risks.scam.signals.map(s => s.label)).not.toContain("Kontak tidak terhubung ke akun");
  });

  it("still scores 0 when profiles were checked and none was reachable", () => {
    const trust = assessIdentityTrust(report([profile("a", { availability: { status: "unverified", reason: "", checkedAt: "" } })]));
    expect(trust.factors.find(f => f.key === "valid_accounts")?.score).toBe(0);
  });
});
