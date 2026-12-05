import { parse } from "tldts";
import { belongsTo } from "./normalize";
import { SOURCE_LABEL, STATUS_LABEL, type BreachFinding, type LeakRecord, type SourceResult } from "./types";

/** Recommended remediation, by rule. The analyst decides; these are the steps the report proposes. */

const WEAK_HASHES = new Set(["md5", "sha1", "lainnya"]);

export function accountActions(f: Pick<BreachFinding, "severity" | "hashTypes" | "systems">): string[] {
  switch (f.severity) {
    case "kritis": return [
      "Reset kata sandi dan akhiri semua sesi aktif sekarang.",
      "Isolasi dan pindai perangkat yang dipakai login: kata sandinya dicuri malware infostealer.",
      `Periksa log login ${f.systems.length ? f.systems.join(", ") : "sistem terdampak"} sejak tanggal pencurian.`,
      "Aktifkan MFA.",
    ];
    case "tinggi": return [
      "Paksa reset kata sandi.",
      "Periksa apakah kata sandi yang sama dipakai di sistem internal lain.",
      "Aktifkan MFA.",
    ];
    case "sedang": return f.hashTypes.some(h => WEAK_HASHES.has(h))
      ? ["Paksa reset kata sandi: hash yang bocor lemah (MD5/SHA-1/tanpa salt) dan mudah dipecahkan."]
      : ["Minta pengguna mengganti kata sandi."];
    case "rendah": return [
      "Beri tahu pemilik data tentang kebocoran ini.",
      "Waspadai phishing yang memakai data pribadi yang bocor.",
    ];
  }
}

/** The organisation's name label of the domain, e.g. "instansi" for mail.instansi.go.id. */
function orgLabel(domain: string): string | null {
  const label = parse(domain).domainWithoutSuffix ?? domain.split(".")[0];
  return label && label.length >= 4 ? label.toLowerCase() : null;
}

/** The record comes from a breach of the institution's own system, not of an outside service. */
export function isInternalOrigin(record: LeakRecord, domain: string): boolean {
  if (record.source !== "breach_db") return false;
  if (record.system && belongsTo(domain, record.system)) return true;
  const label = orgLabel(domain);
  return !!label && !!record.origin && record.origin.toLowerCase().includes(label);
}

/** `largestShare`: the most accounts that use one same password, over every password found (not only the shown ones). */
export function generalActions(input: { findings: BreachFinding[]; records: LeakRecord[]; domain: string; largestShare: number }): string[] {
  const actions: string[] = [];
  const breachRecords = input.records.filter(r => r.source === "breach_db");
  const internal = breachRecords.filter(r => isInternalOrigin(r, input.domain));
  if (internal.length) {
    const names = [...new Set(internal.map(r => r.origin ?? r.system ?? "sistem internal"))].slice(0, 5).join(", ");
    actions.push(`Kebocoran berasal dari sistem instansi sendiri (${names}): tutup celahnya dan minta penghapusan salinan data yang tersebar.`);
    actions.push("Beri tahu secara tertulis pemilik data dan lembaga pelindungan data pribadi paling lambat 3×24 jam (UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi, Pasal 46).");
  }
  const external = breachRecords.filter(r => !isInternalOrigin(r, input.domain));
  if (external.length) {
    const names = [...new Set(external.map(r => r.origin).filter(Boolean))].slice(0, 5).join(", ");
    actions.push(`Email kantor dipakai di layanan pihak ketiga yang bocor${names ? ` (${names})` : ""}: ingatkan kebijakan agar email dan kata sandi kantor tidak dipakai di luar.`);
  }
  if (input.largestShare >= 3)
    actions.push("Satu kata sandi dipakai di 3 akun atau lebih: periksa kebijakan kata sandi bawaan (default) dan wajibkan penggantian saat login pertama.");
  if (input.findings.some(f => f.password))
    actions.push("Aktifkan MFA untuk semua akun yang terdampak.");
  return actions;
}

/** Complete only when every source answered, every row was read, and the lookup was not capped. */
export function conclusionFor(sources: SourceResult[], accounts: number, capped = false): { text: string; complete: boolean } {
  const gaps = [
    ...sources.filter(s => s.status !== "berhasil" && s.status !== "tidak_ada_hasil").map(s => `${SOURCE_LABEL[s.id]} ${STATUS_LABEL[s.status]}`),
    ...sources.filter(s => s.unreadable).map(s => `${s.unreadable} catatan ${SOURCE_LABEL[s.id]} tidak terbaca`),
    ...(capped ? ["hasil dibatasi 5.000 catatan per sumber"] : []),
  ];
  const found = accounts ? `Ditemukan ${accounts} akun terdampak.` : "";
  const exposure = sources.find(s => s.id === "lunar_infostealer");
  if (!gaps.length && exposure) {
    return { complete: true, text: exposure.records
      ? `Lunar mencatat ${exposure.records} kejadian paparan infostealer dalam 12 bulan terakhir.`
      : "Lunar tidak mencatat kejadian paparan infostealer dalam cakupannya selama 12 bulan terakhir; ini bukan bukti bahwa domain aman." };
  }
  if (!gaps.length) return { complete: true, text: found || "Tidak ditemukan kebocoran untuk domain ini." };
  return { complete: false, text: `${found ? `${found} ` : ""}Hasil belum lengkap: ${gaps.join(", ")}. Jangan simpulkan aman.` };
}
