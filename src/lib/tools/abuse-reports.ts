import crypto from "node:crypto";
import { z } from "zod";
import type { AbuseHit, IdentityReport, IdentitySource } from "@/features/identity-osint/types";
import { queryHuntSource, type HuntSourceDeps } from "./hunt-sources";
import { normalizeIndicator } from "./apt-indicator";
import { isInternalEmailDomain } from "./contact-osint";
import { fetchWithRetry } from "@/lib/http/network-retry";

export interface AbuseCheckOptions {
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  /** Environment for URLhaus/ThreatFox keys; defaults to process.env. */
  env?: Record<string, string | undefined>;
  now?: number;
}

const MAX_EMAILS = 5;
const shortHash = (value: string) => crypto.createHash("sha256").update(value).digest("hex").slice(0, 12);
// Free webmail domains host millions of unrelated users; a report on the domain says nothing about one mailbox.
export const WEBMAIL = new Set(["gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.id", "ymail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com", "gmx.com", "mail.com", "zoho.com", "yandex.com"]);
const DISPOSABLE = new Set(["mailinator.com", "guerrillamail.com", "guerrillamail.net", "sharklasers.com", "10minutemail.com", "10minutemail.net", "temp-mail.org", "tempmail.com", "tempmail.net", "tempr.email", "yopmail.com", "yopmail.net", "trashmail.com", "getnada.com", "dispostable.com", "maildrop.cc", "mailnesia.com", "throwawaymail.com", "fakeinbox.com", "mohmal.com", "emailondeck.com", "mintemail.com", "spamgourmet.com", "burnermail.io", "moakt.com", "tmail.ws", "inboxkitten.com", "mail.tm", "dropmail.me", "linshiyouxiang.net"]);

const sfsEntry = z.object({ value: z.string().max(300).optional(), appears: z.coerce.number(), frequency: z.coerce.number().optional(), lastseen: z.string().max(40).optional(), confidence: z.coerce.number().optional() });
const sfsList = z.union([z.array(sfsEntry).max(20), sfsEntry]).transform(v => Array.isArray(v) ? v : [v]);
const sfsSchema = z.object({ success: z.coerce.number(), username: sfsList.optional(), emailhash: sfsList.optional() });

interface Subject { nodeId: string; value: string }

/**
 * Collect what can be checked: the input username and every email in the graph (input or pivot).
 * Emails of internal domains (built-in internal TLDs and INTERNAL_DOMAINS) never leave the server, not even hashed.
 */
function subjects(report: IdentityReport, env: Record<string, string | undefined>) {
  const username = report.kind === "username" ? { nodeId: "target", value: report.target } : undefined;
  const internalDomains = (env.INTERNAL_DOMAINS ?? "").split(",");
  const all: Subject[] = [];
  if (report.kind === "email") all.push({ nodeId: "target", value: report.target });
  for (const node of report.nodes) if (node.kind === "email" && !all.some(e => e.value === node.label)) all.push({ nodeId: node.id, value: node.label });
  const isInternal = (email: Subject) => isInternalEmailDomain(email.value.split("@")[1] ?? "", internalDomains);
  return { username, emails: all.filter(e => !isInternal(e)).slice(0, MAX_EMAILS), internal: all.filter(isInternal).length };
}

function addHitToGraph(report: IdentityReport, hit: AbuseHit, checkedAt: string) {
  const id = `report-${shortHash(`${hit.source}:${hit.subjectNodeId}`)}`;
  if (report.nodes.some(n => n.id === id)) return;
  const label = hit.source === "Domain sekali pakai" ? "Email sekali pakai" : `${hit.source}${hit.frequency ? `: ${hit.frequency} laporan` : ""}`;
  report.nodes.push({ id, label, kind: "report", evidence: hit.strength === "strong" ? "published" : "candidate", source: hit.source, detail: hit.detail, url: hit.url });
  report.edges.push({ from: hit.subjectNodeId, to: id, label: hit.strength === "strong" ? `dilaporkan di ${hit.source}` : `kecocokan lemah di ${hit.source}`, evidence: hit.strength === "strong" ? "published" : "candidate", sourceUrl: hit.url, checkedAt });
}

async function stopForumSpam(username: Subject | undefined, emails: Subject[], options: AbuseCheckOptions): Promise<{ source: IdentitySource; hits: AbuseHit[]; checked: number }> {
  const name = "StopForumSpam";
  if (!username && !emails.length) return { source: { name, status: "empty", message: "Tidak ada username atau email untuk diperiksa." }, hits: [], checked: 0 };
  // Emails leave the server only as MD5 hashes, which the API supports for this purpose.
  const hashes = new Map(emails.map(e => [crypto.createHash("md5").update(e.value).digest("hex"), e]));
  const params = new URLSearchParams();
  if (username) params.append("username[]", username.value);
  for (const hash of hashes.keys()) params.append("emailhash[]", hash);
  try {
    // A reset connection is tried again (GET, idempotent); an HTTP answer never is.
    const response = await fetchWithRetry(options.fetchImpl ?? fetch, `https://api.stopforumspam.org/api?json&${params}`, { headers: { Accept: "application/json", "User-Agent": "GUARDIAN-Lab abuse-review" }, redirect: "error", cache: "no-store", signal: AbortSignal.any([AbortSignal.timeout(8000), ...(options.signal ? [options.signal] : [])]) }, { attempts: 3, baseDelayMs: 200 });
    if (!response.ok) { await response.body?.cancel(); return { source: { name, status: response.status === 429 ? "limited" : "unavailable", message: `StopForumSpam mengembalikan HTTP ${response.status}; ini bukan hasil bersih.` }, hits: [], checked: 0 }; }
    const body = sfsSchema.parse(JSON.parse((await response.text()).slice(0, 200_000)));
    if (body.success !== 1) throw new Error("SFS error");
    const hits: AbuseHit[] = [];
    const lastSeen = (v?: string) => v && !Number.isNaN(Date.parse(v.replace(" ", "T") + "Z")) ? new Date(v.replace(" ", "T") + "Z").toISOString() : null;
    if (username) for (const entry of body.username ?? []) if (entry.appears) hits.push({ subjectNodeId: username.nodeId, subject: "username", source: name, strength: "weak", frequency: entry.frequency, confidence: entry.confidence, lastSeen: lastSeen(entry.lastseen),
      url: `https://www.stopforumspam.com/search?q=${encodeURIComponent(username.value)}`,
      detail: `Username yang sama dilaporkan ${entry.frequency ?? "?"} kali sebagai spammer forum (keyakinan ${entry.confidence ?? "?"}%). Username dapat dipakai orang lain, sehingga ini indikasi lemah.` });
    (body.emailhash ?? []).forEach((entry, index) => {
      const email = (entry.value ? hashes.get(entry.value.toLowerCase()) : undefined) ?? [...hashes.values()][index];
      if (email && entry.appears) hits.push({ subjectNodeId: email.nodeId, subject: "email", source: name, strength: "strong", frequency: entry.frequency, confidence: entry.confidence, lastSeen: lastSeen(entry.lastseen),
        url: "https://www.stopforumspam.com/search",
        detail: `Email ini dilaporkan ${entry.frequency ?? "?"} kali sebagai pengirim spam/penyalahgunaan (keyakinan ${entry.confidence ?? "?"}%). Laporan komunitas, bukan putusan hukum.` });
    });
    const checked = (username ? 1 : 0) + hashes.size;
    return { source: { name, status: hits.length ? "ok" : "empty", message: `${checked} username/email diperiksa; ${hits.length} tercatat dalam laporan spam/penyalahgunaan. Email dikirim sebagai hash MD5.` }, hits, checked };
  } catch {
    return { source: { name, status: "unavailable", message: "StopForumSpam tidak dapat diperiksa (koneksi, waktu, atau format respons). Ini bukan hasil bersih." }, hits: [], checked: 0 };
  }
}

async function domainReports(emails: Subject[], report: IdentityReport, options: AbuseCheckOptions): Promise<{ sources: IdentitySource[]; hits: AbuseHit[]; checked: number }> {
  const hits: AbuseHit[] = [];
  const domains = new Map<string, string>();
  for (const email of emails) {
    const domain = email.value.split("@")[1]!;
    const nodeId = report.nodes.find(n => n.kind === "domain" && n.label === domain)?.id ?? email.nodeId;
    if (DISPOSABLE.has(domain)) hits.push({ subjectNodeId: nodeId, subject: "domain", source: "Domain sekali pakai", strength: "weak", detail: `${domain} adalah layanan email sekali pakai. Sering dipakai untuk akun palsu/scam, tetapi bukan bukti penipuan.` });
    else if (!WEBMAIL.has(domain)) domains.set(domain, nodeId);
  }
  const deps: HuntSourceDeps = { fetchImpl: options.fetchImpl, env: options.env, timeoutMs: 8000 };
  let checked = 0, unconfigured = false, failed = false;
  await Promise.all([...domains].map(async ([domain, nodeId]) => {
    const indicator = normalizeIndicator(domain);
    if (!indicator || indicator.kind !== "domain") return;
    let ok = false;
    for (const id of ["urlhaus", "threatfox"] as const) {
      const result = await queryHuntSource(id, indicator, true, true, deps);
      if (result.status.state === "unconfigured") { unconfigured = true; continue; }
      if (["ok", "empty"].includes(result.status.state)) ok = true; else failed = true;
      // malicious: the domain itself is a reported IOC. concerning: the host served malware URLs, which may be a compromised site.
      if (result.malicious || result.concerning) hits.push({ subjectNodeId: nodeId, subject: "domain", source: id === "urlhaus" ? "URLhaus" : "ThreatFox", strength: result.malicious ? "strong" : "weak", frequency: result.evidence.length,
        url: result.evidence.find(e => e.referenceUrl)?.referenceUrl,
        detail: result.malicious ? `Domain email ${domain} tercatat sebagai indikator berbahaya (${result.evidence.length} entri). Pemilik mailbox belum tentu pelaku.`
          : `Host ${domain} pernah memuat ${result.evidence.length} URL penyebar malware; situs dapat saja dibobol pihak lain.` });
    }
    if (ok) checked++;
  }));
  const name = "URLhaus + ThreatFox (domain email)";
  const message = !domains.size ? "Tidak ada domain email khusus untuk diperiksa (webmail umum dan domain sekali pakai tidak diperiksa ke threat-intel)."
    : unconfigured && !checked ? "ABUSECH_AUTH_KEY belum dikonfigurasi di server; reputasi domain email belum diperiksa."
    : `${checked}/${domains.size} domain email diperiksa${failed ? "; sebagian sumber gagal" : ""}.`;
  const status: IdentitySource["status"] = !domains.size ? "empty" : unconfigured && !checked ? "blocked" : failed ? "limited" : hits.some(h => h.strength === "strong") ? "ok" : "empty";
  return { sources: [{ name, status, message }], hits, checked };
}

/**
 * Check the username and all emails in the graph against abuse/spam/threat report
 * databases and add each match as a report node. Not a criminal-record check.
 */
export async function checkAbuseReports(report: IdentityReport, options: AbuseCheckOptions = {}): Promise<IdentityReport> {
  const checkedAt = new Date(options.now ?? Date.now()).toISOString();
  const { username, emails, internal } = subjects(report, options.env ?? process.env);
  const [sfs, domain] = await Promise.all([stopForumSpam(username, emails, options), domainReports(emails, report, options)]);
  const hits = [...sfs.hits, ...domain.hits];
  for (const hit of hits) addHitToGraph(report, hit, checkedAt);
  // StopForumSpam is the only source that checks the username/email itself: when it had something to check
  // and failed, a domain-only answer must not read as a clean record.
  const sfsFailed = (!!username || emails.length > 0) && !sfs.checked;
  report.abuse = { checked: sfs.checked + domain.checked, hits, ...(sfsFailed ? { incomplete: true } : {}) };
  report.sources.push(sfs.source, ...domain.sources);
  if (internal) report.sources.push({ name: "Laporan penyalahgunaan (email internal)", status: "blocked", message: `${internal} email domain internal tidak dikirim ke basis data laporan publik.` });
  const hasPhone = report.kind === "phone" || report.nodes.some(n => n.kind === "phone_info" && n.evidence !== "metadata");
  if (hasPhone) {
    report.sources.push({ name: "Laporan nomor telepon", status: "unavailable", message: "Tidak ada basis data laporan nomor telepon yang dapat diperiksa otomatis. Periksa manual di cekrekening.id (Kominfo)." });
    if (!report.searches.some(s => s.url.startsWith("https://cekrekening.id"))) report.searches.push({ label: "Cek laporan penipuan nomor (cekrekening.id)", url: "https://cekrekening.id/home" });
  }
  report.notices.push("Pemeriksaan laporan memakai basis data spam/penyalahgunaan publik (StopForumSpam; URLhaus/ThreatFox untuk domain email). Tidak ada laporan berarti tidak ditemukan di sumber tersebut, bukan bebas catatan kriminal.");
  return report;
}
