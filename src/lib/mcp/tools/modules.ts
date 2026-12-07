import { createHash } from "node:crypto";
import { z } from "zod";
import { ASSISTANT_FEATURES, PREFILL_FLAG } from "@/features/assistant/catalog";
import { CASE_REF_MAX, PURPOSE_MAX, parseJustification } from "@/features/identity-osint/justification";
import type { IdentityReport } from "@/features/identity-osint/types";
import { runIdentityAnalysis } from "@/lib/tools/identity-analysis";
import { runMalwareHashScan } from "@/lib/tools/malware-scan";
import { runOsHardeningAudit } from "@/lib/tools/os-hardening";
import { analyzeOsintPhishing } from "@/lib/tools/osint-phishing";
import { runWebSecurityScan } from "@/lib/tools/web-security";
import { defineTool, type ToolRunResult } from "../registry";
import { hardeningChatText, malwareChatText, phishingChatText, webChatText } from "./chat-text";

/** Security-module tools. Shared by the voice assistant, external MCP clients and the Telegram bot. */

const hash = (v: string) => createHash("sha256").update(v.trim().toLowerCase()).digest("hex").slice(0, 16);
const VERDICT: Record<string, string> = { unknown: "belum diketahui", benign: "aman", suspicious: "mencurigakan", malicious: "berbahaya" };
/** Link to a module page with the form pre-filled (built from the catalog). */
function moduleHref(featureId: string, values: Record<string, string>): string | undefined {
  const feature = ASSISTANT_FEATURES.find(f => f.id === featureId);
  return feature ? `${feature.href}?${new URLSearchParams({ [PREFILL_FLAG]: "1", ...feature.extraQuery, ...values })}` : undefined;
}
const speakHost = (v: string) => v.replace(/^https?:\/\//, "").replace(/\/$/, "");

export const osintDomainLookup = defineTool({
  name: "osint_domain_lookup", title: "OSINT Domain, IP, URL",
  description: "Periksa reputasi dan risiko domain, IP, atau URL (DNS, RDAP, typosquatting).",
  input: { target: z.string().min(1).max(2048).describe("Domain, IP, atau URL yang diucapkan pengguna") },
  grounded: { target: "domain_ip_url" }, risk: 1, auditArgs: a => ({ targetHash: hash(a.target) }),
  async run({ target }): Promise<ToolRunResult> {
    const r = await analyzeOsintPhishing({ target, protectedBrands: [], includeRdap: true });
    return {
      spoken: `${speakHost(r.normalizedDomain ?? r.target)}: risiko ${r.riskScore} dari 100, status ${VERDICT[r.verdict] ?? r.verdict}${r.typosquatting.isSuspected ? ", dan terindikasi typosquatting" : ""}.`,
      text: phishingChatText(r),
      data: { target: r.target, domain: r.normalizedDomain, riskScore: r.riskScore, verdict: r.verdict, typosquatting: r.typosquatting.isSuspected },
    };
  },
});

export const phishingAnalyze = defineTool({
  name: "phishing_analyze", title: "Analisis Phishing & Email",
  description: "Analisis URL, domain, IP, atau alamat email mencurigakan (typosquatting, umur domain), atau email mentah/.eml (SPF/DKIM/DMARC, Reply-To, Return-Path, pola isi seperti permintaan OTP).",
  input: {
    url: z.string().min(1).max(2048).nullable().default(null).describe("URL, domain, IP, atau alamat email mencurigakan"),
    raw_email: z.string().min(1).max(100_000).nullable().default(null).describe("Email mentah (header + isi) atau isi file .eml"),
  },
  grounded: { url: "domain_ip_url" }, risk: 1,
  auditArgs: a => ({ ...(a.url ? { urlHash: hash(a.url) } : {}), ...(a.raw_email ? { rawEmailChars: a.raw_email.length } : {}) }),
  async run({ url, raw_email }, ctx) {
    // Voice turns only carry what the user said; an email body there would be the model's own text.
    const rawEmail = ctx.entry === "voice" ? null : raw_email;
    if (!url && !rawEmail) throw new Error("no target");
    const r = await analyzeOsintPhishing({ target: url ?? "", ...(rawEmail ? { rawEmail } : {}), protectedBrands: [], includeRdap: true });
    const subject = r.normalizedDomain ?? (r.target || r.emailAssessment?.fromAddress || "email itu");
    return {
      spoken: `Analisis phishing ${speakHost(subject)}: risiko ${r.riskScore} dari 100, ${VERDICT[r.verdict] ?? r.verdict}. Typosquatting ${r.typosquatting.isSuspected ? "terdeteksi" : "tidak terdeteksi"}.`,
      text: phishingChatText(r),
      data: { target: r.target, domain: r.normalizedDomain, riskScore: r.riskScore, verdict: r.verdict, typosquatting: r.typosquatting.isSuspected,
        ...(r.emailAssessment ? { email: { replyToMismatch: r.emailAssessment.replyToMismatch, authFailures: r.emailAssessment.authFailures, contentSignals: r.emailAssessment.contentSignals ?? [] } } : {}) },
      ...(url ? { href: moduleHref("phishing", { url }) } : {}),
    };
  },
});

export const malwareHashLookup = defineTool({
  name: "malware_hash_lookup", title: "Cek Hash Malware",
  description: "Cek hash SHA-256 ke VirusTotal dan MalwareBazaar. Unggahan file tetap lewat halaman modul.",
  input: { sha256: z.string().regex(/^[a-fA-F0-9]{64}$/).describe("Hash SHA-256, 64 karakter heksadesimal") },
  grounded: { sha256: "sha256" }, risk: 1,
  async run({ sha256 }) {
    const r = await runMalwareHashScan({ sha256, fileName: "assistant-hash.bin", allowExternalHashLookup: true });
    return {
      spoken: `Hash itu: VirusTotal ${r.virusTotal.malicious} mesin menandai berbahaya dan ${r.virusTotal.suspicious} mencurigakan. MalwareBazaar ${r.malwareBazaar.found ? "menemukan sampelnya" : "tidak menemukannya"}.`,
      text: malwareChatText(r),
      data: { sha256: r.sha256, verdict: r.verdict, riskScore: r.riskScore, malicious: r.virusTotal.malicious, suspicious: r.virusTotal.suspicious,
        malwareBazaar: r.malwareBazaar.found, threatFox: r.threatFox?.found ?? false },
      href: moduleHref("malware-scan", { sha256 }),
    };
  },
});

export const webSecurityScan = defineTool({
  name: "web_security_scan", title: "Web Security Scan (pasif)",
  description: "Pemeriksaan pasif header keamanan dan TLS sebuah situs. Tidak melakukan serangan atau pemindaian aktif.",
  input: { url: z.string().min(1).max(2048).describe("URL situs") },
  grounded: { url: "url" }, risk: 1, auditArgs: a => ({ urlHash: hash(a.url) }),
  async run({ url }) {
    const targetUrl = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    const r = await runWebSecurityScan({ targetUrl, mode: "passive_headers_tls" });
    return {
      spoken: `${speakHost(r.targetUrl)} mendapat skor keamanan ${r.securityScore} dari 100, grade ${r.grade}.`,
      text: webChatText(r),
      data: { targetUrl: r.targetUrl, httpStatus: r.httpStatus, securityScore: r.securityScore, grade: r.grade,
        failedHeaders: r.headers.filter(h => h.status === "fail").map(h => h.header), tlsDaysRemaining: r.tls?.daysRemaining ?? null, findingCounts: r.findingCounts },
      href: moduleHref("web-security", { url: targetUrl }),
    };
  },
});

/** Risk 3: active scanning is never run by a tool; the policy refuses it before `run`. */
export const webSecurityActiveScan = defineTool({
  name: "web_security_active_scan", title: "Web Security Scan aktif",
  description: "Pemindaian aktif situs. Tidak pernah dijalankan lewat asisten; analyst menjalankannya dari halaman Web Security.",
  input: { url: z.string().min(1).max(2048) }, risk: 3,
  async run() { return { spoken: "Pemindaian aktif hanya dijalankan analyst dari halaman Web Security." }; },
});

export const osHardeningAudit = defineTool({
  name: "os_hardening_audit", title: "OS Hardening Audit",
  description: "Audit snapshot konfigurasi server (mis. isi sshd_config) terhadap benchmark CIS. Untuk suara, buka halaman modul dan tempelkan konfigurasinya.",
  input: {
    config_snapshot: z.string().min(10).max(100_000), os_family: z.enum(["linux", "windows"]).default("linux"),
    hostname: z.string().min(1).max(255).default("server-instansi"), os_version: z.string().min(1).max(128).default("Unknown"),
  },
  risk: 1, auditArgs: a => ({ osFamily: a.os_family, chars: a.config_snapshot.length }),
  async run({ config_snapshot, os_family, hostname, os_version }) {
    const r = await runOsHardeningAudit({ osFamily: os_family, hostname, osVersion: os_version, configSnapshot: config_snapshot, packages: [] });
    return {
      spoken: `Skor kepatuhan ${r.complianceScore} dari 100, risiko ${r.riskLevel}, ${r.failedCount} pemeriksaan gagal, ${r.cveFindings.length} CVE.`,
      text: hardeningChatText(r),
      data: { hostname: r.hostname, complianceScore: r.complianceScore, riskLevel: r.riskLevel, failedCount: r.failedCount, cves: r.cveFindings.length },
    };
  },
});

/** Spoken summary of an identity report: counts, trust verdict, Instagram bot result. */
export function speakIdentity(report: IdentityReport): string {
  const profiles = report.nodes.filter(n => n.kind === "profile");
  const t = report.trust;
  const parts = [`Penelusuran ${report.kind === "username" ? "username" : report.kind === "email" ? "email" : "nomor"} selesai: ${profiles.length} akun ditemukan`];
  if (t) parts.push(t.score === null ? `penilaian: ${t.label.toLowerCase()}` : `skor verifikasi ${t.score} dari 100, ${t.label.toLowerCase()}`);
  if (t?.counts.instagramChecked) parts.push(t.counts.instagramLikelyBots ? `${t.counts.instagramLikelyBots} akun Instagram terindikasi bot` : "akun Instagram tidak terindikasi bot");
  if (report.maps?.places) parts.push(`${report.maps.places} lokasi bisnis di Google Maps mencantumkan nomor atau domainnya`);
  if (report.abuse?.hits.length) parts.push(`${report.abuse.hits.length} laporan penyalahgunaan`);
  return `${parts.join(", ")}.`;
}

export const osintIdentityLookup = defineTool({
  name: "osint_identity_lookup", title: "OSINT Akun Media Sosial, Email, Nomor Telepon",
  description: "Telusuri akun dari username, email, dan/atau nomor telepon dalam satu graph beserta skor verifikasi akun. Proses berjalan di latar dan dapat memakan beberapa menit. paid_providers=true menambah metrik Instagram/X, Bot Detector Instagram, dan lokasi bisnis Google Maps untuk nomor/domain (Apify, berbayar) — hanya bila pengguna memintanya.",
  input: {
    username: z.string().max(100).nullable().default(null), email: z.string().max(254).nullable().default(null), phone: z.string().max(32).nullable().default(null),
    paid_providers: z.boolean().default(false).describe("Metrik Instagram/X + Bot Detector Instagram + lokasi bisnis Google Maps (berbayar)"),
    case_ref: z.string().max(CASE_REF_MAX).nullable().default(null)
      .describe("WAJIB. Nomor kasus atau surat tugas persis seperti disebut pengguna. Jangan mengarang; bila belum disebut, tanyakan dulu."),
    purpose: z.string().max(PURPOSE_MAX).nullable().default(null)
      .describe("WAJIB. Tujuan pencarian dengan kata-kata pengguna (minimal 10 karakter). Jangan mengarang; bila belum disebut, tanyakan dulu."),
  },
  grounded: { username: "username", email: "email", phone: "phone" },
  validate: a => {
    const basis = parseJustification({ caseRef: a.case_ref ?? undefined, purpose: a.purpose ?? undefined });
    if (basis.ok) return null;
    return a.case_ref && a.purpose ? basis.message : "Penelusuran identitas memerlukan nomor kasus atau surat tugas dan tujuan pencarian. Sebutkan keduanya bersama targetnya.";
  },
  risk: a => (a.paid_providers ? 2 : 1), long: true,
  confirmText: a => `Penelusuran ${a.username ?? a.email ?? a.phone} dengan metrik Instagram, X, Bot Detector Instagram, dan lokasi bisnis Google Maps memakai kredit Apify, sekitar lima sen dolar per pencarian.`,
  startText: a => `Saya telusuri ${a.username ?? a.email ?? a.phone}. Prosesnya bisa beberapa menit, saya kabari saat selesai.`,
  auditArgs: a => ({ kinds: (["username", "email", "phone"] as const).filter(k => a[k]), paidProviders: a.paid_providers, caseRef: a.case_ref, purpose: a.purpose }),
  async run(a, ctx) {
    const target = a.username ?? a.email ?? a.phone;
    if (!target) throw new Error("no target");
    const basis = parseJustification({ caseRef: a.case_ref ?? undefined, purpose: a.purpose ?? undefined });
    if (!basis.ok) throw new Error("no basis"); // validate() already answered the user
    const found = await runIdentityAnalysis({
      target, kind: a.username ? "username" : a.email ? "email" : "phone", includeAi: false, includeSocialProviders: a.paid_providers,
      email: a.username ? a.email ?? undefined : undefined, phone: a.username || a.email ? (a.phone && target !== a.phone ? a.phone : undefined) : undefined,
    }, { signal: ctx.signal, userScannerPivot: ctx.entry !== "telegram" });
    const report = { ...found, justification: basis.value };
    const t = report.trust;
    return {
      spoken: speakIdentity(report),
      data: { kind: report.kind, profiles: report.nodes.filter(n => n.kind === "profile").length, places: report.maps?.places ?? 0, trust: t ? { score: t.score, verdict: t.verdict, label: t.label } : null,
        instagram: t ? { checked: t.counts.instagramChecked, likelyBots: t.counts.instagramLikelyBots } : null, abuseHits: report.abuse?.hits.length ?? 0, report },
      href: "/dashboard/modules/osint?mode=identity",
    };
  },
});

export const MODULE_TOOLS = [osintDomainLookup, osintIdentityLookup, phishingAnalyze, malwareHashLookup, webSecurityScan, webSecurityActiveScan, osHardeningAudit];
