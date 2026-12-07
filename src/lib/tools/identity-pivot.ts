import type { IdentityReport } from "@/features/identity-osint/types";
import { inspectPublicProfile } from "./account-activity";
import { socialAccountFromUrl } from "./social-provider-activity";
import type { AccountRequest } from "./public-account-request";
import { checkRegistrations, type RegistrationOptions } from "./registration-check";
import { runUserScanner, type UserScannerOptions } from "./user-scanner";
import { addEdge, addNode, expandEmail, expandPhone, handleFromProfileUrl, isInternalEmailDomain, mergeSources, phoneDetail, phoneMetadata, shortHash, type ContactLookupOptions, type Expansion, type PhoneMetadata } from "./contact-osint";

/** Bounds keep the automatic expansion inside the request time budget; analysts can expand further by hand. */
export const EXPANSION_LIMITS = { depth: 2, emails: 8, phones: 8, inspections: 12, usernames: 15, timeoutMs: 40_000 } as const;

/** userScanner: emails found here are scanned in the background (own request-level signal, not the 40 s pivot budget) and merged at the end. */
/** lookupContacts=false (contact lookup not selected): emails are linked and registration-checked, not sent to Gravatar/GitHub/DNS. */
export interface PivotOptions extends ContactLookupOptions { request?: AccountRequest; registrations?: RegistrationOptions; userScanner?: UserScannerOptions | false; lookupContacts?: boolean }

interface LinkedContact { key: string; kind: "email" | "phone"; value: string; nodeId: string; meta?: PhoneMetadata; shares: number }

/** Give every published contact one node and an edge from each profile that published it. Idempotent. */
function linkContacts(report: IdentityReport, checkedAt: string, options: PivotOptions): LinkedContact[] {
  const found = new Map<string, LinkedContact>();
  const profiles = report.nodes.filter(n => n.kind === "profile" && n.userScanner?.confidence !== "conflicting");
  for (const profile of profiles) {
    const counted = new Set<string>();
    for (const contact of profile.publishedContacts ?? []) {
      const isEmail = contact.kind === "email";
      const meta = isEmail ? undefined : phoneMetadata(contact.value, options.defaultCountry);
      const value = isEmail ? contact.value.trim().toLowerCase() : meta?.e164;
      if (!value) continue;
      if (isEmail) {
        const domain = value.split("@")[1];
        if (!domain || isInternalEmailDomain(domain, options.internalDomains)) continue;
      }
      const key = `${contact.kind}:${value}`;
      const nodeId = report.kind === contact.kind && report.target.toLowerCase() === value
        ? "target" : `${contact.kind}-${shortHash(value)}`;
      const entry = found.get(key) ?? { key, kind: contact.kind, value, meta: meta ?? undefined, nodeId, shares: 0 };
      addNode(report, { id: nodeId, label: value, kind: isEmail ? "email" : "phone_info", evidence: "published", source: "Profil publik", detail: "" });
      if (!counted.has(key)) {
        counted.add(key);
        entry.shares++;
      }
      found.set(key, entry);
      addEdge(report, profile.id, nodeId, `${isEmail ? "email" : "nomor"} dipublikasikan di ${contact.field}`, "published", contact.sourceUrl, checkedAt);
    }
  }
  for (const entry of found.values()) {
    const node = report.nodes.find(n => n.id === entry.nodeId)!;
    node.detail = (node.evidence === "input" ? "Diberikan analis dan ditemukan pada sumber publik: " : "") + (entry.kind === "email"
      ? `Email ini dipublikasikan pada ${entry.shares} profil. Ditulis oleh pemilik akun, tetapi kepemilikan mailbox belum diverifikasi.`
      : `Nomor ini dipublikasikan pada ${entry.shares} profil. ${phoneDetail(entry.meta!)}`);
  }
  return [...found.values()];
}

/** Handles that differ from the searched username become username nodes; shared handles join accounts. */
function linkUsernames(report: IdentityReport, checkedAt: string): number {
  const target = report.kind === "username" ? report.target.toLowerCase() : "";
  let added = 0;
  for (const profile of report.nodes.filter(n => n.kind === "profile" && n.url && n.userScanner?.confidence !== "conflicting")) {
    const handle = handleFromProfileUrl(profile.url!);
    if (!handle || handle.toLowerCase() === target) continue;
    const id = `username-${shortHash(handle.toLowerCase())}`;
    if (!report.nodes.some(n => n.id === id)) {
      if (added >= EXPANSION_LIMITS.usernames) continue;
      added++;
      addNode(report, { id, label: handle, kind: "username", evidence: profile.evidence === "published" ? "published" : "candidate", source: "Handle akun", detail: `Username yang dipakai akun terkait. Dapat ditelusuri lebih lanjut dengan "Perluas dari node ini". Username yang sama bukan bukti pemilik yang sama.` });
    }
    addEdge(report, profile.id, id, "handle akun", profile.evidence === "published" ? "published" : "candidate", profile.url, checkedAt);
  }
  return added;
}

/**
 * Any input → accounts → contacts they publish → email/phone lookups → newly linked
 * accounts → their contacts → … up to EXPANSION_LIMITS.depth hops and fixed budgets.
 * Paid Instagram/X providers are not called for accounts found during expansion.
 */
export async function pivotPublishedContacts(report: IdentityReport, options: PivotOptions = {}): Promise<IdentityReport> {
  if (!report.nodes.some(n => n.kind === "profile")) return report;
  const now = options.now ?? Date.now();
  const checkedAt = new Date(now).toISOString();
  const signal = AbortSignal.any([AbortSignal.timeout(EXPANSION_LIMITS.timeoutMs), ...(options.signal ? [options.signal] : [])]);
  // Profiles from the username scan were already inspected during enrichment.
  const inspected = new Set(report.nodes.filter(n => n.kind === "profile").map(n => n.id));
  // Combined inputs were already looked up by lookupIdentity; they still link to the profiles that publish them.
  const looked = new Set<string>((report.combined?.inputs ?? []).map(i => `${i.kind}:${i.value}`));
  if (report.kind !== "username") looked.add(`${report.kind}:${report.target.toLowerCase()}`);
  const used = { emails: 0, phones: 0, inspected: 0, depth: 0 };
  const expansions: Expansion[] = [];
  const footprints: Promise<void>[] = [];

  for (let depth = 1; depth <= EXPANSION_LIMITS.depth && !signal.aborted; depth++) {
    const pending = linkContacts(report, checkedAt, options).filter(c => !looked.has(c.key)).sort((a, b) => b.shares - a.shares);
    const batch: LinkedContact[] = [];
    for (const c of pending) {
      if (c.kind === "email" && used.emails < EXPANSION_LIMITS.emails) { used.emails++; batch.push(c); }
      else if (c.kind === "phone" && used.phones < EXPANSION_LIMITS.phones) { used.phones++; batch.push(c); }
    }
    if (!batch.length) break;
    used.depth = depth;
    for (const c of batch) looked.add(c.key);
    // user-scanner email footprint (budgeted in USER_SCANNER_LIMITS) runs in the background.
    for (const c of batch) if (c.kind === "email") footprints.push(runUserScanner(report, c.nodeId, "email", c.value, options.userScanner));
    expansions.push(...await Promise.all(batch.map(c => c.kind === "email"
      ? options.lookupContacts === false ? Promise.resolve<Expansion>({ sources: [], searches: [] }) : expandEmail(report, c.nodeId, c.value, { ...options, signal, now })
      : Promise.resolve(expandPhone(report, c.nodeId, c.meta!, false)))));
    // Which platforms each published email/number is registered on (budgeted in REGISTRATION_LIMITS).
    await Promise.all(batch.map(c => checkRegistrations(report, c.nodeId, c.kind === "email" ? { kind: "email", value: c.value } : { kind: "phone", meta: c.meta! }, options.registrations && { ...options.registrations, signal })));
    if (depth === EXPANSION_LIMITS.depth) break;
    // Accounts that appeared through a contact are inspected for their own contacts (free sources only).
    const fresh = report.nodes.filter(n => n.kind === "profile" && n.url && !inspected.has(n.id));
    for (const node of fresh) inspected.add(node.id);
    const free = fresh.filter(n => !socialAccountFromUrl(n.url!)).slice(0, EXPANSION_LIMITS.inspections - used.inspected);
    used.inspected += free.length;
    await Promise.all(free.map(async node => {
      try {
        const result = await inspectPublicProfile(node, { request: options.request, signal, now, internalDomains: options.internalDomains });
        node.availability = { status: result.status === "available" ? "available" : "unverified", checkedAt,
          reason: result.status === "available" ? "Halaman/profil dapat diakses pada sumber publik (perluasan dari kontak). Kepemilikan akun belum diverifikasi." : "Profil hasil perluasan belum dapat dikonfirmasi; tidak dihapus karena ditautkan sumber API." };
        if (result.activity) node.activity = result.activity;
        if (result.contacts.length) node.publishedContacts = result.contacts;
        if (result.location) node.locationSignals = result.location;
      } catch {
        node.availability = { status: "unverified", checkedAt, reason: "Profil hasil perluasan belum dapat diperiksa (akses, jaringan, atau waktu)." };
      }
    }));
  }
  // Cut short only if the budget ran out while expanding; the email footprints run on their own budget,
  // so waiting for them past 40 s does not mean any lookup was skipped.
  const cutShort = signal.aborted;
  // Accounts and contacts from the background user-scanner runs join the graph before the final linking.
  await Promise.all(footprints);
  // Contacts on the deepest accounts still join the graph; they are not looked up automatically.
  const skipped = linkContacts(report, checkedAt, options).filter(c => !looked.has(c.key)).length;
  const usernames = linkUsernames(report, checkedAt);
  report.pivot = { emails: used.emails, phones: used.phones, skipped, depth: used.depth, inspected: used.inspected, usernames };

  if (!used.emails && !used.phones) {
    report.sources.push({ name: "Pivot kontak profil", status: skipped || cutShort ? "limited" : "empty", message: `Tidak ada kontak baru yang ditelusuri. Temuan publik yang tersedia tetap ditautkan ke graph.${skipped ? ` ${skipped} kontak belum ditelusuri.` : ""}` });
    return report;
  }
  report.sources.push({ name: "Pivot kontak profil", status: cutShort ? "limited" : "ok", message: `${used.emails} email dan ${used.phones} nomor ditelusuri hingga ${used.depth} tingkat; ${used.inspected} akun tambahan diperiksa; ${usernames} username lain ditemukan${skipped ? `; ${skipped} kontak belum ditelusuri karena batas` : ""}${cutShort ? "; batas waktu perluasan tercapai" : ""}.` });
  report.sources.push(...mergeSources(expansions.flatMap(e => e.sources)));
  for (const search of expansions.flatMap(e => e.searches)) if (!report.searches.some(s => s.url === search.url)) report.searches.push(search);
  report.notices.push(`Email dan nomor pada graph berasal dari teks yang dipublikasikan pemilik akun (field email, bio, kolom profil, atau tautan di halaman profil), lalu ditelusuri hingga ${EXPANSION_LIMITS.depth} tingkat. Akun yang terhubung melalui kontak yang sama adalah petunjuk kuat, tetapi tetap perlu verifikasi analis.`);
  return report;
}

/** Record the evidence without making any lookups. */
export function attachPublishedContacts(report: IdentityReport, options: PivotOptions = {}): number {
  return linkContacts(report, new Date(options.now ?? Date.now()).toISOString(), options).length;
}
