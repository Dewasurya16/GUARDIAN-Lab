import { createHmac, randomBytes } from "node:crypto";
import { accountActions, conclusionFor, generalActions } from "./actions";
import { maskPassword, maskPhone } from "./normalize";
import { SEVERITIES, SOURCE_LABEL, type BreachFinding, type BreachReport, type DataType, type HashType, type LeakRecord, type Severity, type SourceId, type SourceResult } from "./types";

export { conclusionFor } from "./actions";

/**
 * Groups LeakRecords per account and masks them. This is the boundary for plaintext passwords: nothing
 * returned from here holds one.
 */

const rank = (s: Severity) => SEVERITIES.indexOf(s);
const time = (date?: string) => { const t = date ? Date.parse(date) : NaN; return Number.isNaN(t) ? -Infinity : t; };
const pad = (n: number) => String(n).padStart(2, "0");

function severityOf(records: LeakRecord[]): Severity {
  if (records.some(r => r.source === "stealer_logs" && r.password)) return "kritis";
  if (records.some(r => r.password)) return "tinggi";
  if (records.some(r => r.hashType)) return "sedang";
  return "rendah";
}

function latestDate(records: LeakRecord[]): string | undefined {
  const dated = records.filter(r => r.date);
  if (!dated.length) return undefined;
  return dated.reduce((best, r) => (time(r.date) > time(best.date) ? r : best)).date;
}

function reportId(now: Date): string {
  return `DB-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}-${randomBytes(2).toString("hex").toUpperCase()}`;
}

export function buildBreachReport(input: {
  domain: string; demo: boolean; sources: SourceResult[]; records: LeakRecord[]; capped: boolean;
  /** Rows per source that normalization could not read (readBreachRows/readStealerRows). */
  unreadable?: Partial<Record<SourceId, number>>; now?: Date;
}): BreachReport {
  const now = input.now ?? new Date();
  const sources = input.sources.map(s => (input.unreadable?.[s.id] ? { ...s, unreadable: input.unreadable[s.id] } : s));
  const groups = new Map<string, LeakRecord[]>();
  for (const record of input.records) {
    const key = record.account.toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), record]);
  }

  // Shared passwords are compared under a key that lives only for this call, so no fingerprint leaves it.
  const key = randomBytes(32);
  const fingerprint = (pw: string) => createHmac("sha256", key).update(pw).digest("hex");
  const accountsByPassword = new Map<string, Set<string>>();
  for (const [account, records] of groups) for (const r of records) if (r.password) {
    const fp = fingerprint(r.password);
    accountsByPassword.set(fp, (accountsByPassword.get(fp) ?? new Set()).add(account));
  }
  const largestShare = Math.max(0, ...[...accountsByPassword.values()].map(accounts => accounts.size));

  const findings: BreachFinding[] = [...groups.values()].map(records => {
    const severity = severityOf(records);
    const withPassword = records.filter(r => r.password).sort((a, b) => time(b.date) - time(a.date));
    // Only about the password shown (the newest): an older shared one is covered by the general actions.
    const sharedWith = withPassword[0] ? (accountsByPassword.get(fingerprint(withPassword[0].password!))?.size ?? 1) - 1 : 0;
    const hashTypes = [...new Set(records.map(r => r.hashType).filter((h): h is HashType => !!h))];
    const systems = [...new Set(records.map(r => r.system).filter((s): s is string => !!s))];
    const phone = records.find(r => r.phone)?.phone;
    const finding: BreachFinding = {
      account: records[0]!.account,
      severity,
      dataTypes: [...new Set(records.flatMap(r => r.dataTypes))] as DataType[],
      hashTypes,
      systems,
      sources: [...new Set(records.map(r => r.origin ?? SOURCE_LABEL[r.source]))],
      actions: accountActions({ severity, hashTypes, systems }),
    };
    const name = records.find(r => r.name)?.name;
    if (name) finding.name = name;
    if (withPassword[0]) finding.password = { ...maskPassword(withPassword[0].password!), sharedWith };
    if (phone) finding.phoneMasked = maskPhone(phone);
    const lastSeen = latestDate(records);
    if (lastSeen) finding.lastSeen = lastSeen;
    return finding;
  }).sort((a, b) => rank(a.severity) - rank(b.severity) || time(b.lastSeen) - time(a.lastSeen));

  const counts = Object.fromEntries(SEVERITIES.map(s => [s, findings.filter(f => f.severity === s).length])) as Record<Severity, number>;
  const conclusion = conclusionFor(sources, findings.length, input.capped);
  return {
    id: reportId(now),
    domain: input.domain,
    demo: input.demo,
    searchedAt: now.toISOString(),
    sources,
    findings,
    counts,
    conclusion: conclusion.text,
    complete: conclusion.complete,
    generalActions: generalActions({ findings, records: input.records, domain: input.domain, largestShare }),
    capped: input.capped,
  };
}
