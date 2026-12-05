import { z } from "zod";
import type { EvidenceLevel, IdentityReport, PublishedContact, UserScannerRun } from "@/features/identity-osint/types";
import { addEdge, isInternalEmailDomain, profileNode } from "./contact-osint";
import { canonicalAccountUrl } from "./identity-merge";
import { addRegisteredPlatform } from "./registration-check";
import { publicLink, runPythonScript } from "./username-engine";

/**
 * user-scanner (kaifcodec/user-scanner, MIT) via scripts/user_scanner_lookup.py:
 *  - username → accounts across social/dev/creator/community sites, with profile metadata;
 *  - email    → platforms that report the address as registered, plus accounts its profiles
 *               (e.g. Gravatar) link with platform verification;
 *  - both     → emails and phone numbers published in that metadata, which the pivot then follows.
 * Cross-scan runs verified-only (no handle sweep), never "loud" modules and never breach-log lookups.
 * Each account carries user-scanner's confidence: confirmed (the target's own profile pointed at it),
 * likely, candidate or conflicting (metadata contradicts the confirmed accounts).
 */

export const USER_SCANNER_LIMITS = { usernames: 1, emails: 2 } as const;

const Confidence = z.enum(["confirmed", "likely", "candidate", "conflicting"]);
const Account = z.object({
  site: z.string().max(80), category: z.string().max(40), url: z.string().max(500), username: z.string().max(100),
  confidence: Confidence.nullable().catch(null), pivotSource: z.string().max(160).nullable(),
  emails: z.array(z.string().max(254)).max(5), phones: z.array(z.string().max(24)).max(5),
  metadata: z.record(z.string(), z.string().max(300)).catch({}),
});
const Result = z.object({
  engine: z.literal("user-scanner"), version: z.string().max(40), kind: z.enum(["username", "email"]), target: z.string().max(254),
  checked: z.number().int().min(0).max(10_000), found: z.number().int().min(0), registeredCount: z.number().int().min(0), errors: z.number().int().min(0),
  accounts: z.array(Account).max(150), registered: z.array(z.object({ site: z.string().max(80), category: z.string().max(40), url: z.string().max(500) })).max(150),
});
export type UserScannerResult = z.infer<typeof Result>;
export type UserScannerRunner = (kind: "username" | "email", value: string, signal?: AbortSignal) => Promise<unknown>;
export interface UserScannerOptions { enabled: boolean; run?: UserScannerRunner; signal?: AbortSignal; internalDomains?: string[] }

/** Username categories from USER_SCANNER_USERNAME_CATEGORIES (validated; the script also drops sensitive ones). */
export function usernameCategories(raw = process.env.USER_SCANNER_USERNAME_CATEGORIES): string | undefined {
  const list = (raw ?? "").split(",").map(c => c.trim().toLowerCase()).filter(c => /^[a-z_]{2,20}$/.test(c));
  return list.length ? [...new Set(list)].slice(0, 17).join(",") : undefined;
}
const defaultRunner: UserScannerRunner = (kind, value, signal) => {
  const categories = kind === "username" ? usernameCategories() : undefined;
  return runPythonScript("user_scanner_lookup.py", categories ? [kind, value, categories] : [kind, value], { signal, timeoutMs: 215_000 });
};
export const userScannerEnabled = (options?: UserScannerOptions | false) => !!options && options.enabled && process.env.USER_SCANNER_ENABLED !== "false";

const CONFIDENCE_TEXT: Record<string, string> = {
  confirmed: "terkonfirmasi (profil target sendiri menautkan akun ini)",
  likely: "kemungkinan besar terkait (metadata cocok dengan akun terkonfirmasi)",
  candidate: "kandidat (handle sama, belum ada metadata pengikat)",
  conflicting: "bertentangan (metadata berbeda dari akun terkonfirmasi)",
};
const METADATA_LABELS: Record<string, string> = { name: "nama", fullname: "nama", full_name: "nama", display_name: "nama", location: "lokasi", country: "negara", company: "perusahaan",
  followers: "pengikut", follower_count: "pengikut", public_repos: "repo publik", post_count: "posting", created_at: "dibuat", created: "dibuat", joined: "bergabung", verified: "terverifikasi" };

/** App-store links say nothing about the platform host; fall back to the site name. */
function registrationHost(site: string, url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    if (/^(play\.google|apps\.apple|itunes\.apple)\.com$/.test(host)) return `${site.toLowerCase().replace(/[^a-z0-9]/g, "")}.com`;
    return host;
  } catch { return `${site.toLowerCase().replace(/[^a-z0-9]/g, "")}.com`; }
}

function metadataSummary(metadata: Record<string, string>): string {
  const parts: string[] = [];
  for (const [key, label] of Object.entries(METADATA_LABELS)) {
    const value = metadata[key];
    if (value && !parts.some(p => p.startsWith(`${label}:`))) parts.push(`${label}: ${value.slice(0, 80)}`);
  }
  return parts.slice(0, 6).join("; ");
}

/** Merge one user-scanner result into the graph. Exported for tests. */
export function applyUserScanner(report: IdentityReport, sourceNodeId: string, result: UserScannerResult, run: UserScannerRun, options: Pick<UserScannerOptions, "internalDomains"> = {}): void {
  const checkedAt = new Date().toISOString();
  const isEmail = result.kind === "email";
  if (isEmail) for (const r of result.registered) addRegisteredPlatform(report, sourceNodeId, { site: r.site, host: registrationHost(r.site, r.url), engine: "user-scanner", isEmail: true });

  const seen = new Set<string>();
  // The same profile can appear twice (e.g. Gravatar as "registered" row and as a confirmed hit): keep the best-rated one.
  const rank = (c: string | null) => ({ confirmed: 0, likely: 1, candidate: 2, conflicting: 4 } as Record<string, number>)[c ?? ""] ?? 3;
  const accounts = [...result.accounts].sort((a, b) => rank(a.confidence) - rank(b.confidence));
  for (const account of accounts) {
    const url = publicLink(account.url);
    if (!url) continue;
    const key = canonicalAccountUrl(url);
    if (seen.has(key)) continue;
    seen.add(key);
    const confidence = account.confidence;
    // Email scans reach accounts only through the email's own profile (Gravatar handle / verified links).
    const strong = confidence === "confirmed";
    const evidence: EvidenceLevel = strong ? "published" : "candidate";
    const id = profileNode(report, url, { label: account.site, evidence, source: "user-scanner", detail: "" });
    const node = report.nodes.find(n => n.id === id)!;
    if (strong && node.evidence === "candidate") node.evidence = "published";
    if (!node.source.includes("user-scanner")) node.source = `${node.source} + user-scanner`;
    node.userScanner = { site: account.site, username: account.username, confidence, pivotSource: account.pivotSource, metadata: account.metadata };
    const summary = metadataSummary(account.metadata);
    const note = `user-scanner: akun ${account.username || ""} di ${account.site}${confidence ? `, ${CONFIDENCE_TEXT[confidence]}` : ", ditemukan dengan handle yang sama"}${account.pivotSource ? ` (${account.pivotSource})` : ""}.${summary ? ` Metadata: ${summary}.` : ""}`;
    node.detail = node.detail ? `${node.detail} ${note}` : `${note} Kepemilikan oleh orang yang sama tetap perlu verifikasi analis.`;
    // The scanner fetched the profile (API or page), so the page exists — except when it contradicts the target.
    if (confidence !== "conflicting" && node.availability?.status !== "available") {
      node.availability = { status: "available", checkedAt, reason: "user-scanner memperoleh profil ini dari API/halaman publik. Keberadaan akun bukan bukti kepemilikan." };
    }
    const label = confidence === "confirmed" ? `ditautkan terverifikasi (user-scanner${account.pivotSource ? `: ${account.pivotSource}` : ""})`
      : confidence === "likely" ? "kemungkinan akun yang sama (user-scanner)"
      : confidence === "conflicting" ? "metadata bertentangan (user-scanner)"
      : isEmail ? "akun ditemukan dari email (user-scanner)" : "username sama (user-scanner)";
    addEdge(report, sourceNodeId, id, label, evidence, url, checkedAt);

    if (confidence === "conflicting") continue;
    const contacts: PublishedContact[] = [
      ...account.emails.filter(e => z.string().email().safeParse(e).success && !isInternalEmailDomain(e.split("@")[1]!, options.internalDomains))
        .map(value => ({ kind: "email" as const, value: value.toLowerCase(), field: `metadata ${account.site} (user-scanner)`, sourceUrl: url })),
      ...account.phones.map(value => ({ kind: "phone" as const, value, field: `metadata ${account.site} (user-scanner)`, sourceUrl: url })),
    ];
    for (const contact of contacts) {
      node.publishedContacts ??= [];
      if (!node.publishedContacts.some(c => c.kind === contact.kind && c.value === contact.value)) node.publishedContacts.push(contact);
      if (contact.kind === "email") run.emails++; else run.phones++;
    }
  }
}

/**
 * Run user-scanner for one username/email node within the per-request budget and merge it into the
 * graph. `pending` lets callers start the scan early (in parallel with Maigret) and merge it later.
 */
export async function runUserScanner(report: IdentityReport, sourceNodeId: string, kind: "username" | "email", value: string, options?: UserScannerOptions | false, pending?: Promise<unknown>): Promise<void> {
  if (!userScannerEnabled(options) || !options) return;
  const state = report.userScanner ??= { runs: [], skipped: 0 };
  if (state.runs.some(r => r.kind === kind && r.target.toLowerCase() === value.toLowerCase())) return;
  if (state.runs.filter(r => r.kind === kind).length >= USER_SCANNER_LIMITS[kind === "email" ? "emails" : "usernames"]) { state.skipped++; return; }
  const run: UserScannerRun = { kind, target: value, nodeId: sourceNodeId, status: "failed", checked: 0, found: 0, registered: 0, errors: 0, emails: 0, phones: 0 };
  state.runs.push(run); // reserved before awaiting, so concurrent callers respect the budget
  const name = kind === "email" ? "user-scanner (email)" : "user-scanner (username)";
  try {
    const result = Result.parse(await (pending ?? (options.run ?? defaultRunner)(kind, value, options.signal)));
    Object.assign(run, { status: "ok", checked: result.checked, found: result.found, registered: result.registeredCount, errors: result.errors });
    applyUserScanner(report, sourceNodeId, result, run, options);
    const confirmed = result.accounts.filter(a => a.confidence === "confirmed").length;
    report.sources.push({ name, status: result.errors > result.checked / 3 ? "limited" : result.found || result.registeredCount ? "ok" : "empty",
      message: `${value}: ${kind === "email" ? `terdaftar di ${result.registeredCount} platform; ` : ""}${result.found} akun ditemukan (${confirmed} terkonfirmasi lintas platform) dari ${result.checked} modul; ${run.emails} email dan ${run.phones} nomor diambil dari metadata profil; ${result.errors} modul gagal/diblokir. user-scanner ${result.version}, mode senyap (tanpa modul yang mengirim notifikasi ke target).` });
  } catch (error) {
    const missing = error instanceof Error && ["PYTHON_NOT_FOUND", "USER_SCANNER_NOT_INSTALLED"].includes(error.message);
    run.status = missing ? "missing" : "failed";
    report.sources.push({ name, status: missing ? "blocked" : "unavailable", message: missing
      ? "user-scanner belum terpasang. Jalankan pip install -r scripts/requirements-maigret.txt pada interpreter Maigret."
      : `user-scanner untuk ${value} gagal atau melewati batas waktu. Ini bukan hasil nihil.` });
  }
}

/** Start the raw scan now (e.g. in parallel with Maigret); merge later with runUserScanner(…, pending). */
export function startUserScanner(kind: "username" | "email", value: string, options?: UserScannerOptions | false): Promise<unknown> | undefined {
  if (!userScannerEnabled(options) || !options) return undefined;
  const promise = (options.run ?? defaultRunner)(kind, value, options.signal);
  promise.catch(() => {}); // handled when merged
  return promise;
}
