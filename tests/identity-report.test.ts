import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { IdentityReportDocument } from "@/app/report/identity/report-client";
import { prepareIdentityReportForPrint, publicProfileRegions, trustForPrint } from "@/features/identity-osint/print-data";
import { mergeExpansion } from "@/features/identity-osint/graph-merge";
import { assessIdentityTrust, type TrustAssessment } from "@/features/identity-osint/trust-score";
import type { IdentityEdge, IdentityNode, IdentityReport, InstagramBotDetection } from "@/features/identity-osint/types";

const NOW = "2026-12-04T09:30:00.000Z";
const ig = (botScore: number, isLikelyBot: boolean, riskLevel: "low" | "medium" | "high"): InstagramBotDetection => ({ status: "ok", botScore, riskLevel, isLikelyBot, confidence: 0.85,
  reasonTags: isLikelyBot ? ["very_low_engagement_rate", "following_much_more_than_followers", "few_posts"] : ["established_post_history"], displayName: "Budi Santoso",
  metrics: { followers: 412, following: 6890, postsCount: 9, engagementRate: 0.0021, followerFollowingRatio: 0.06, recentPostsSampled: 6, avgLikes: 3, avgComments: 0, isVerified: false, isPrivate: false, hasDefaultProfilePic: false },
  sampledAt: NOW, source: "Apify / automation-lab~instagram-bot-detector" });

/** A realistic mixed graph: corroborated and username-only accounts, contacts, platforms, a business listing, a weak report. */
function sample(options: { instagramBot?: boolean; label?: string } = {}): IdentityReport {
  const target = options.label ?? "budi.santoso";
  const account = (site: string, host: string, extra: Partial<IdentityNode> = {}): IdentityNode => ({ id: `p-${site.toLowerCase()}`, label: site, kind: "profile", evidence: "candidate", source: "Maigret",
    detail: "", url: `https://${host}/${target}`, availability: { status: "available", reason: "", checkedAt: NOW }, ...extra });
  const scanned = (site: string, confidence: "confirmed" | "likely" | "candidate", metadata: Record<string, string>) => ({ userScanner: { site, username: target, confidence, pivotSource: null, metadata } });
  const profiles: IdentityNode[] = [
    account("GitHub", "github.com", { evidence: "published", ...scanned("GitHub", "confirmed", { name: "Budi Santoso", location: "Bandung, Indonesia", company: "PT Contoh Digital", bio: "Backend engineer. Kopi dan Go." }) }),
    account("GitLab", "gitlab.com", scanned("GitLab", "likely", { name: "Budi Santoso", location: "Bandung, Indonesia" })),
    account("Instagram", "instagram.com", { evidence: "published", instagramBot: options.instagramBot ? ig(88, true, "high") : ig(12, false, "low") }),
    account("LinkedIn", "linkedin.com", scanned("LinkedIn", "likely", { name: "Budi S." })),
    account("Telegram", "t.me"), account("Reddit", "reddit.com"), account("Steam", "steamcommunity.com"), account("Spotify", "open.spotify.com"),
    account("Medium", "medium.com", scanned("Medium", "candidate", { name: "Budi Santoso" })),
    account("Pinterest", "pinterest.com", { availability: { status: "unverified", reason: "", checkedAt: NOW } }),
  ];
  const nodes: IdentityNode[] = [
    { id: "target", label: target, kind: "target", evidence: "input", source: "Input", detail: "" }, ...profiles,
    { id: "email-1", label: "budi@contohdigital.co.id", kind: "email", evidence: "published", source: "GitHub", detail: "" },
    { id: "email-2", label: "budi.s@mailinator.com", kind: "email", evidence: "input", source: "Input analis", detail: "" },
    { id: "phone-1", label: "+62 812-3456-7890", kind: "phone_info", evidence: "input", source: "Input analis", detail: "" },
    { id: "plat-1", label: "spotify.com", kind: "platform", evidence: "published", source: "holehe", detail: "" },
    { id: "plat-2", label: "twitter.com", kind: "platform", evidence: "published", source: "holehe", detail: "" },
    { id: "plat-3", label: "amazon.com", kind: "platform", evidence: "published", source: "ignorant", detail: "" },
    { id: "place-1", label: "PT Contoh Digital", kind: "place", evidence: "published", source: "Google Maps (Apify)", detail: "",
      place: { name: "PT Contoh Digital", category: "Perusahaan perangkat lunak", address: "Jl. Braga No. 10, Bandung",
        city: "Bandung", region: "Jawa Barat", postalCode: "40111", countryCode: "ID", lat: -6.91746, lng: 107.60981, phone: "+62 812-3456-7890", website: "https://contohdigital.co.id",
        rating: 4.6, reviewsCount: 38, unclaimed: false, closed: null, mapsUrl: "https://www.google.com/maps/search/?api=1&query=PT%20Contoh%20Digital&query_place_id=ChIJabcdef0123456789", matchedBy: "phone", matchedValue: "+6281234567890",
        scrapedAt: NOW, source: "Apify / compass~crawler-google-places" } },
    { id: "report-1", label: "Email sekali pakai", kind: "report", evidence: "candidate", source: "Domain sekali pakai", detail: "" },
  ];
  const edges: IdentityEdge[] = [
    ...profiles.map(p => ({ from: "target", to: p.id, label: "kandidat", evidence: p.evidence })),
    { from: "p-github", to: "email-1", label: "email dipublikasikan", evidence: "published" }, { from: "target", to: "email-2", label: "input", evidence: "input" },
    { from: "target", to: "phone-1", label: "input", evidence: "input" }, { from: "email-1", to: "plat-1", label: "terdaftar", evidence: "published" },
    { from: "email-1", to: "plat-2", label: "terdaftar", evidence: "published" }, { from: "phone-1", to: "plat-3", label: "terdaftar", evidence: "published" },
    { from: "phone-1", to: "place-1", label: "nomor dicantumkan listing Google Maps", evidence: "published" }, { from: "email-2", to: "report-1", label: "kecocokan lemah", evidence: "candidate" },
  ];
  const report: IdentityReport = { kind: "username", target, checkedAt: NOW, nodes, edges, notices: [], searches: [],
    sources: [{ name: "Maigret + Sherlock", status: "ok", message: "10 akun ditemukan." }, { name: "user-scanner", status: "ok", message: "5 akun dengan metadata." },
      { name: "StopForumSpam", status: "empty", message: "3 username/email diperiksa; 0 tercatat." }, { name: "Laporan nomor telepon", status: "unavailable", message: "Tidak ada basis data laporan nomor telepon." }],
    registrations: { emails: 2, phones: 1, platforms: 3, skipped: 0 },
    userScanner: { runs: [{ kind: "username", target, nodeId: "target", status: "ok", checked: 1180, found: 5, registered: 0, errors: 12, emails: 1, phones: 0 }], skipped: 0 },
    maps: { searches: [{ kind: "phone", query: "+62 812 3456 7890", nodeId: "phone-1", matched: 1 }], places: 1, discarded: 4 },
    abuse: { checked: 3, hits: [{ subjectNodeId: "email-2", subject: "domain", source: "Domain sekali pakai", strength: "weak", detail: "mailinator.com adalah layanan email sekali pakai." }] } };
  report.trust = assessIdentityTrust(report);
  return report;
}

const render = (report: IdentityReport) => renderToStaticMarkup(React.createElement(IdentityReportDocument, { report, trust: report.trust ?? null, analyst: "Analis SOC" }));

function detailedSample() {
  const report = sample({ instagramBot: true });
  const instagram = report.nodes.find(node => node.id === "p-instagram")!;
  instagram.instagramBot!.reasonTags = Array.from({ length: 9 }, (_, index) => `test_reason_${index + 1}`);
  const account = report.nodes.find(node => node.id === "p-github")!;
  const place = report.nodes.find(node => node.id === "place-1")!;
  report.nodes.push(
    { ...account, id: "gh-duplicate", url: "https://www.github.com/Budi.Santoso/?utm_source=test", source: "Sherlock" },
    { ...report.nodes.find(node => node.id === "email-1")!, id: "email-duplicate", label: "BUDI@CONTOHDIGITAL.CO.ID", source: "user-scanner" },
    { ...place, id: "place-duplicate", place: { ...place.place!, mapsUrl: place.place!.mapsUrl.replace("PT%20Contoh%20Digital", "Varian") } },
    { ...instagram, id: "private-instagram", url: "https://instagram.com/private-fixture", instagramBot: {
      ...ig(10, false, "low"), status: "private", botScore: null, riskLevel: null, displayName: "Contoh Apify Privat",
    } },
    ...Array.from({ length: 48 }, (_, index): IdentityNode => ({
      ...account, id: `fixture-${index}`, userScanner: undefined, label: `Platform Contoh ${index}`,
      url: `https://platform-${index}.example/profile/sample`, evidence: "candidate",
      availability: { status: "unverified", checkedAt: NOW, reason: "Contoh belum terverifikasi" },
    })),
  );
  report.abuse!.hits.push({ ...report.abuse!.hits[0]! });
  report.ai = {
    status: "completed", message: "Analisis AI dari bukti publik.", evidence: [
      { id: "gh-public", nodeId: account.id, sourceUrl: account.url!, observation: "Repositori contoh terlihat pada profil publik." },
    ],
    profile: {
      summary: "Ringkasan AI contoh", confidence: "low", evidenceIds: ["gh-public"],
      observations: [], reviews: [], limitations: ["Pencocokan profil bukan verifikasi kepemilikan."],
    },
  };
  return report;
}

describe("printable OSINT profile report", () => {
  it("renders the verdict, score, profile and tables without risk indices", () => {
    const report = sample();
    const html = render(report);
    expect(html).toContain("budi.santoso");
    expect(html).toContain(report.trust!.label);
    expect(html).toContain(`Skor verifikasi ${report.trust!.score} dari 100`);
    for (const text of ["Ringkasan profil", "Temuan utama", "Rekomendasi", "Rincian penilaian", "Akun yang ditemukan", "Kontak dan jejak registrasi", "Lokasi bisnis", "Peta hubungan", "Sumber data", "Budi Santoso", "Bandung, Indonesia", "PT Contoh Digital", "trust-v6"]) expect(html).toContain(text);
    expect(html).not.toContain("pr-risks");
    expect(html).not.toContain("Sinyal risiko");
    expect(html).toContain("Email sekali pakai");
    expect(html).toContain("Bandung · Jawa Barat · 40111 · ID");
    expect(html).toContain("pinterest.com/budi.santoso"); // candidates are retained with an unverified label
  });

  it("marks a flagged Instagram account as a bot in the report", () => {
    const report = sample({ instagramBot: true });
    expect(report.trust!.verdict).toBe("bot_indication");
    const html = render(report);
    expect(html).toContain("Akun tidak valid — indikasi bot");
    expect(html).toContain("Terindikasi bot");
    expect(html).toContain("Bot Instagram terdeteksi (Apify)");
  });

  it("lists accounts beyond the old cap and merges equivalent findings without losing sources", () => {
    const report = detailedSample();
    const prepared = prepareIdentityReportForPrint(report);
    expect(prepared.nodes.some(node => node.id === "gh-duplicate")).toBe(false);
    expect(prepared.nodes.filter(node => node.kind === "place")).toHaveLength(1);
    expect(prepared.nodes.filter(node => node.kind === "email")).toHaveLength(2);
    expect(prepared.abuse?.hits).toHaveLength(1);
    expect(prepared.nodes.find(node => node.id === "p-github")?.source).toBe("Maigret · Sherlock");
    const html = render(report);
    expect(html).toContain("platform-47.example/profile/sample");
    expect(html).toContain("Ringkasan AI contoh");
    expect(html).toContain("Repositori contoh terlihat pada profil publik");
    expect(html).toContain("Akun privat");
    expect(html).toContain("Posting dalam sampel");
    expect(html).toContain("test reason 9");
  });

  it("retains Apify evidence when a follow-up finds the same account", () => {
    const original = sample();
    const anchor = original.nodes.find(node => node.id === "email-1")!;
    const instagram = original.nodes.find(node => node.id === "p-instagram")!;
    const result = ig(88, true, "high");
    delete instagram.instagramBot;
    const extra: IdentityReport = { ...original, nodes: [
      { ...original.nodes[0]!, label: anchor.label },
      { ...instagram, id: "ig-duplicate", instagramBot: result },
    ], kind: "email", target: anchor.label, edges: [] };
    const merged = mergeExpansion(original, extra, anchor.id);
    expect(merged.nodes.filter(node => node.url === instagram.url)).toHaveLength(1);
    expect(merged.nodes.find(node => node.id === instagram.id)?.instagramBot).toEqual(result);
  });

  it("distinguishes a failed Apify run and does not reprint street-like location metadata as a region", () => {
    const report = sample();
    const original = report.nodes.find(node => node.id === "p-github")!;
    original.userScanner!.metadata.location = "Jalan Uji No. 90";
    delete report.nodes.find(node => node.id === "p-instagram")!.instagramBot;
    report.sources.push({ name: "Deteksi bot Instagram (Apify)", status: "limited", message: "Kuota Apify habis; ini bukan hasil nihil." });
    const html = render(report);
    expect(html).toContain("Kuota Apify habis; ini bukan hasil nihil.");
    expect(html).toContain("Lokasi umum yang dipublikasikan");
    expect(html).not.toContain("Jalan Uji No. 90");
  });

  it("renders scraped text as text and never links non-http URLs", () => {
    const report = sample({ label: "<img src=x onerror=alert(1)>" });
    report.nodes.find(n => n.id === "p-telegram")!.url = "javascript:alert(1)";
    report.trust = assessIdentityTrust(report);
    const html = render(report);
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain('href="javascript:');
  });

  it("renders a minimal report without accounts or trust data", () => {
    const report: IdentityReport = { kind: "phone", target: "+62 811-0000-0000", checkedAt: NOW, sources: [], notices: [], searches: [], edges: [],
      nodes: [{ id: "target", label: "+62 811-0000-0000", kind: "target", evidence: "input", source: "Input", detail: "" }] };
    const html = render(report);
    expect(html).toContain("Belum dinilai");
    expect(html).toContain("Tidak ada akun yang ditemukan");
  });

  // REPORT_PREVIEW_DIR=.data/report-preview writes standalone HTML files for a visual check (print to PDF in a browser).
  it.runIf(!!process.env.REPORT_PREVIEW_DIR)("writes preview files", () => {
    const dir = path.resolve(process.env.REPORT_PREVIEW_DIR!);
    mkdirSync(dir, { recursive: true });
    const css = readFileSync(path.resolve(__dirname, "../src/app/report/identity/report.css"), "utf8");
    for (const [name, report] of [["aman", sample()], ["bot", detailedSample()]] as const) {
      writeFileSync(path.join(dir, `${name}.html`), `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Profil OSINT ${name}</title><style>body{margin:0}${css}</style></head><body><div class="pr-screen">${render(report)}</div></body></html>`);
    }
  });
});

describe("public regions in the printed report", () => {
  it("includes the coarse location an account or platform states, never geotags or street addresses", () => {
    const regions = publicProfileRegions([
      { id: "li", label: "LinkedIn", kind: "profile", evidence: "published", source: "Apify", detail: "", url: "https://www.linkedin.com/in/jane",
        locationSignals: [{ kind: "profile_location", value: "Bandung, Jawa Barat", source: "LinkedIn (lokasi profil)" }, { kind: "geotag", value: "Pantai Kuta, Bali", count: 2, source: "Instagram (geotag posting)" }] },
      { id: "x", label: "X", kind: "profile", evidence: "candidate", source: "Maigret", detail: "", url: "https://x.com/jane",
        locationSignals: [{ kind: "profile_location", value: "Jl. Mawar No. 7, Malang", source: "X (lokasi profil)" }, { kind: "platform_country", value: "Indonesia", source: "Instagram (About)" }] },
    ]);
    expect(regions.map(r => r.value)).toEqual(["Bandung, Jawa Barat", "Indonesia"]);
    expect(regions[0]!.sources).toEqual(["LinkedIn (lokasi profil)"]);
  });
});

describe("assessment printed in the report", () => {
  it("re-scores a report assessed under an older version, so removed factors never reappear", () => {
    const report = sample();
    const current = assessIdentityTrust(report);
    report.trust = { ...current, version: "trust-v5", factors: [...current.factors, { key: "abuse_reports", label: "Laporan penyalahgunaan", weight: 25, rule: "", score: 100, detail: "" }] } as unknown as TrustAssessment;
    const printed = trustForPrint(report)!;
    expect(printed.version).toBe("trust-v6");
    expect(printed.factors.map(f => f.label)).not.toContain("Laporan penyalahgunaan");
  });
  it("prints a current assessment as stored and nothing for a report that was never assessed", () => {
    const report = sample();
    report.trust = assessIdentityTrust(report);
    expect(trustForPrint(report)).toBe(report.trust);
    expect(trustForPrint({ ...report, trust: undefined, abuse: undefined })).toBeNull();
  });
});

describe("printed basis of the search", () => {
  it("prints the case reference and purpose when the search recorded them", () => {
    const report = sample();
    report.justification = { caseRef: "SPRIN/012/XII/2026", purpose: "Verifikasi akun yang dilaporkan dalam aduan penipuan" };
    const html = render(report);
    expect(html).toContain("Nomor kasus / surat tugas <b>SPRIN/012/XII/2026</b>");
    expect(html).toContain("Verifikasi akun yang dilaporkan dalam aduan penipuan");
    expect(render(sample())).not.toContain("Nomor kasus");
  });
});
