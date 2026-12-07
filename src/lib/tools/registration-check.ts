import { parsePhoneNumberFromString } from "libphonenumber-js";
import { z } from "zod";
import type { IdentityReport } from "@/features/identity-osint/types";
import { addEdge, addNode, shortHash, type PhoneMetadata } from "./contact-osint";
import { runPythonScript, scannerSetupMessage } from "./username-engine";

/**
 * "Which platforms is this email / phone number registered on?" via holehe (email) and
 * ignorant (phone). The platforms answer availability/signup checks; they do NOT reveal the
 * account URL. Each platform becomes one shared node, so an email and a phone registered on
 * the same platform, and an account found by username on that platform, meet in the graph.
 * Meeting on a platform is a hint, not proof that it is the same account or person.
 */

export const REGISTRATION_LIMITS = { emails: 3, phones: 3 } as const;

const Result = z.object({
  engine: z.enum(["holehe", "ignorant"]), version: z.string().max(40), checked: z.number().int().min(0).max(200),
  findings: z.array(z.object({ site: z.string().max(100), domain: z.string().max(200), method: z.string().max(40), status: z.enum(["Registered", "NotRegistered", "Unknown"]) })).max(200),
});
export type RegistrationResult = z.infer<typeof Result>;
export type RegistrationRunner = (contact: RegistrationContact, signal?: AbortSignal) => Promise<unknown>;
export type RegistrationContact = { kind: "email"; value: string } | { kind: "phone"; meta: PhoneMetadata };
/** `email` (holehe) and `phone` (ignorant) default to true; a false one is skipped before any budget is used. */
export interface RegistrationOptions { enabled: boolean; email?: boolean; phone?: boolean; run?: RegistrationRunner; signal?: AbortSignal }

const NAMES: Record<string, string> = { twitter: "X (Twitter)", github: "GitHub", lastfm: "Last.fm", soundcloud: "SoundCloud", codepen: "CodePen", devrant: "devRant", anydo: "Any.do", vsco: "VSCO", replit: "Replit", teamtreehouse: "Treehouse", odnoklassniki: "OK.ru" };
const HOST_ALIASES: Record<string, string> = { "x.com": "twitter.com", "fb.com": "facebook.com", "youtu.be": "youtube.com" };
export function platformHost(host: string): string {
  const clean = host.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  return HOST_ALIASES[clean] ?? clean;
}
const platformName = (site: string) => NAMES[site.toLowerCase()] ?? site.charAt(0).toUpperCase() + site.slice(1);

/**
 * One shared node per platform host, with a "registered" edge from the email/phone node. Used by
 * holehe, ignorant and user-scanner, so their findings meet on the same node. Returns true when new.
 */
export function addRegisteredPlatform(report: IdentityReport, contactNodeId: string, finding: { site: string; host: string; engine: string; method?: string; isEmail: boolean }): boolean {
  let host: string;
  try { host = platformHost(finding.host.includes("://") ? new URL(finding.host).hostname : finding.host); } catch { return false; }
  if (!host.includes(".")) host = `${host}.com`;
  const id = `platform-${shortHash(host)}`;
  const isNew = !report.nodes.some(n => n.id === id);
  addNode(report, { id, label: platformName(finding.site), kind: "platform", evidence: "candidate", source: finding.engine, url: `https://${host}/`, detail: "" });
  addEdge(report, contactNodeId, id, `${finding.isEmail ? "email" : "nomor"} terdaftar (${finding.engine}${finding.method ? `: ${finding.method}` : ""})`, "candidate");
  const node = report.nodes.find(n => n.id === id)!;
  const users = [...new Set(report.edges.filter(e => e.to === id && e.label.includes("terdaftar")).map(e => report.nodes.find(n => n.id === e.from)?.label).filter(Boolean))];
  const engines = [...new Set(report.edges.filter(e => e.to === id && e.label.includes("terdaftar")).map(e => /\(([^:)]+)/.exec(e.label)?.[1]).filter(Boolean))];
  node.source = engines.join(" + ") || finding.engine;
  node.detail = `Platform ${host} melaporkan ${users.join(", ")} sudah terdaftar (${engines.join(", ")}). Sumber tidak memberi URL akun; akun yang tampil pada platform yang sama belum tentu akun yang sama.`;
  return isNew;
}

const defaultRunner: RegistrationRunner = (contact, signal) => {
  if (contact.kind === "email") return runPythonScript("holehe_lookup.py", [contact.value], { signal, timeoutMs: 70_000 });
  const parsed = parsePhoneNumberFromString(contact.meta.e164);
  if (!parsed) return Promise.reject(new Error("INVALID_INPUT"));
  return runPythonScript("ignorant_lookup.py", [String(parsed.countryCallingCode), String(parsed.nationalNumber)], { signal, timeoutMs: 45_000 });
};

/** Run one registration check for a contact node, within the per-request budget. */
export async function checkRegistrations(report: IdentityReport, contactNodeId: string, contact: RegistrationContact, options?: RegistrationOptions): Promise<void> {
  if (!options?.enabled || process.env.IDENTITY_REGISTRATION_CHECKS === "false") return;
  if (options[contact.kind] === false) return;
  const budget = report.registrations ??= { emails: 0, phones: 0, platforms: 0, skipped: 0 };
  const isEmail = contact.kind === "email";
  if ((isEmail ? budget.emails : budget.phones) >= (isEmail ? REGISTRATION_LIMITS.emails : REGISTRATION_LIMITS.phones)) { budget.skipped++; return; }
  if (isEmail) budget.emails++; else budget.phones++;
  const sourceName = isEmail ? "Registrasi email (holehe)" : "Registrasi nomor (ignorant)";
  const label = isEmail ? contact.value : contact.meta.e164;
  try {
    const result = Result.parse(await (options.run ?? defaultRunner)(contact, options.signal));
    const registered = result.findings.filter(f => f.status === "Registered");
    const unknown = result.findings.filter(f => f.status === "Unknown").length;
    for (const finding of registered) {
      if (addRegisteredPlatform(report, contactNodeId, { site: finding.site, host: finding.domain || finding.site, engine: result.engine, method: finding.method, isEmail })) budget.platforms++;
    }
    report.sources.push({ name: sourceName, status: unknown ? "limited" : registered.length ? "ok" : "empty",
      message: `${label}: terdaftar di ${registered.length} dari ${result.checked} platform diperiksa${unknown ? `; ${unknown} tidak pasti (rate limit/perubahan situs)` : ""}. ${result.engine} ${result.version}. Pemeriksaan memakai formulir pendaftaran/login publik; hasil dapat keliru.` });
  } catch (error) {
    const missing = error instanceof Error && ["PYTHON_NOT_FOUND", "HOLEHE_NOT_INSTALLED", "IGNORANT_NOT_INSTALLED"].includes(error.message);
    report.sources.push({ name: sourceName, status: missing ? "blocked" : "unavailable", message: missing
      ? scannerSetupMessage(isEmail ? "holehe" : "ignorant", (error as Error).message)
      : `Pemeriksaan registrasi ${label} gagal (timeout, jaringan, atau respons tidak valid). Ini bukan hasil nihil.` });
  }
}

/** Connect accounts found by username/email to the platform node of the same site (weak, "same platform" hint). */
export function linkPlatformsToProfiles(report: IdentityReport): void {
  const platforms = report.nodes.filter(n => n.kind === "platform" && n.url);
  for (const platform of platforms) {
    const host = new URL(platform.url!).hostname;
    for (const profile of report.nodes.filter(n => n.kind === "profile" && n.url)) {
      let profileHost: string;
      try { profileHost = platformHost(new URL(profile.url!).hostname); } catch { continue; }
      if (profileHost === host || profileHost.endsWith(`.${host}`)) addEdge(report, profile.id, platform.id, "akun pada platform yang sama (petunjuk, bukan bukti)", "candidate");
    }
  }
}
