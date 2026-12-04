import snapshotJson from "@/features/apt-hunting/apt-mapping.json";
import { actorContexts } from "@/features/apt-hunting/actor-context";
import type { AptMatch, AptRecord, AptSnapshot, HuntReport } from "@/features/apt-hunting/types";
import { normalizeIndicator, type NormalizedIndicator } from "./apt-indicator";

export const aptSnapshot: AptSnapshot = snapshotJson as AptSnapshot;
const keyOf = (ioc: NormalizedIndicator) => `${ioc.kind}:${ioc.value}`;
export function buildAptIndex(records: AptRecord[]) {
  const index = new Map<string, AptRecord[]>();
  for (const record of records) {
    const ioc = normalizeIndicator(record.raw);
    if (!ioc || ioc.kind !== record.kind) continue;
    const key = keyOf(ioc);
    index.set(key, [...(index.get(key) ?? []), record]);
  }
  return index;
}
const defaultIndex = buildAptIndex(aptSnapshot.records);

export function matchAptIndicator(target: NormalizedIndicator, relation: AptMatch["relation"] = "direct",
  observedAt: string | null = null, sourceId = "apt_mapping", index = defaultIndex): AptMatch[] {
  const keys = new Set([keyOf(target)]);
  if (target.kind === "url" && target.schemeKnown) keys.add(`url:${target.withoutScheme}`);
  const matches = new Map<string, AptMatch>();
  for (const key of keys) for (const row of index.get(key) ?? []) {
    const id = `${row.actorId}:${key}`;
    let match = matches.get(id);
    if (!match) {
      const ioc = normalizeIndicator(row.raw)!;
      match = { actorId: row.actorId, actorName: row.actorName, kind: row.kind,
        indicator: ioc.value, relation, observedAt, sourceId,
        matchType: row.kind === "url" && !ioc.schemeKnown ? "url_scheme_unknown" : "exact",
        origins: [], context: actorContexts[row.actorId] ?? { description: "Label kelompok dari workbook.", references: [], techniques: [] } };
      matches.set(id, match);
    }
    match.origins.push({ raw: row.raw, sheet: row.sheet, cell: row.cell, actorLabel: row.actorLabel });
  }
  return [...matches.values()];
}

export function createLocalHunt(target: NormalizedIndicator, checkedAt = new Date().toISOString()): HuntReport {
  const aptMatches = matchAptIndicator(target);
  if (target.kind === "url") {
    const host = normalizeIndicator(target.host);
    if (host) aptMatches.push(...matchAptIndicator(host, "url_host"));
  }
  return {
    checkedAt, target: target.value, targetKind: target.kind,
    reputation: "unavailable", reputationMessage: "Reputasi eksternal belum diperiksa.",
    aptMatches, evidence: [],
    sourceStatus: [{ id: "apt_mapping", name: "APT Mapping lokal", state: aptMatches.length ? "ok" : "empty",
      message: aptMatches.length ? "Kecocokan historis ditemukan pada workbook." : "Tidak ada kecocokan langsung pada workbook.", checkedAt }],
    dataset: { name: aptSnapshot.sourceName, version: aptSnapshot.sourceSha256, importedAt: aptSnapshot.importedAt,
      observedAt: null, acceptedRows: aptSnapshot.records.length,
      uniquePairs: new Set(aptSnapshot.records.map(r => `${r.actorId}:${normalizeIndicator(r.raw)?.value}`)).size,
      quarantinedRows: aptSnapshot.quarantine.length },
    limitations: ["Kecocokan historis bukan konfirmasi pelaku, kompromi, atau aktivitas saat ini.",
      "Waktu observasi indikator pada workbook tidak tersedia; waktu impor bukan waktu observasi.",
      "IP dapat berpindah pemilik; CDN, ASN dan layanan bersama tidak cukup untuk atribusi APT.",
      "Tag malware dan TTP umum tidak dianggap konfirmasi independen. Tidak ada kecocokan bukan berarti aman."],
  };
}
