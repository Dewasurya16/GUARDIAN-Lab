import type { HuntReport } from "@/features/apt-hunting/types";
import type { OsintPhishingResult } from "@/features/osint-phishing/types";
import { isReservedHost, normalizeIndicator } from "./apt-indicator";
import { matchAptIndicator } from "./apt-matcher";
import type { SourceResult } from "./hunt-sources";

export function finishHuntReport(report: HuntReport, analysis: OsintPhishingResult, results: SourceResult[], resolvedAt = new Date().toISOString()): HuntReport {
  const derived = [...new Set([...analysis.dns.a, ...analysis.dns.aaaa])];
  for (const ip of derived.slice(0, 30)) {
    const indicator = normalizeIndicator(ip);
    if (!indicator || indicator.kind !== "ip" || isReservedHost(indicator.host)) continue;
    const matches = matchAptIndicator(indicator, "dns_resolution", resolvedAt, "dns");
    report.aptMatches.push(...matches);
    report.evidence.push({ id: `dns:${ip}`, sourceId: "dns", indicator: ip, relation: "dns_resolution",
      summary: "Alamat hasil resolusi DNS pada waktu pemeriksaan. Hubungan tidak langsung; IP bersama tidak menetapkan pelaku.",
      observedAt: resolvedAt, fetchedAt: resolvedAt });
  }
  for (const result of results) {
    report.sourceStatus.push(result.status);
    report.evidence.push(...result.evidence);
    for (const evidence of result.evidence) for (const hash of evidence.payloadHashes ?? []) {
      const indicator = normalizeIndicator(hash);
      if (indicator?.kind === "hash") report.aptMatches.push(...matchAptIndicator(indicator, "payload_hash", evidence.observedAt, result.status.id));
    }
  }
  const dns = analysis.lookupStatus?.dns ?? "skipped";
  const rdap = analysis.lookupStatus?.rdap ?? "skipped";
  report.sourceStatus.push({ id: "dns", name: "DNS", checkedAt: resolvedAt,
    state: dns === "partial" ? "error" : dns,
    message: dns === "partial" ? "Data DNS parsial; sebagian record gagal diperiksa." : dns === "error" ? "DNS tidak dapat diperiksa." : dns === "skipped" ? "DNS dilewati oleh pilihan atau kebijakan target." : "Resolusi pada waktu pemeriksaan; bukan atribusi APT." },
  { id: "rdap", name: "RDAP", checkedAt: resolvedAt, state: rdap,
    message: rdap === "error" ? "RDAP tidak tersedia atau tidak ditemukan; registrasi belum dapat dinilai." : rdap === "skipped" ? "RDAP dilewati atau tidak berlaku untuk target." : "Registrasi domain ditemukan; bukan atribusi APT." });
  const available = results.filter(r => r.status.id !== "urlscan" && ["ok", "empty"].includes(r.status.state));
  report.reputation = results.some(r => r.malicious) ? "reported_malicious" : results.some(r => r.concerning) ? "needs_review" : available.length ? "no_reports" : "unavailable";
  report.reputationMessage = {
    reported_malicious: "Indikator memiliki laporan berbahaya; ini bukan penetapan pelaku atau status ancaman saat ini.",
    needs_review: "Ada laporan terkait host atau deteksi mencurigakan yang perlu ditinjau.",
    no_reports: "Tidak ada laporan berbahaya pada cakupan sumber yang berhasil diperiksa. Ini bukan jaminan aman.",
    unavailable: "Sumber reputasi tidak diperiksa atau tidak tersedia. Reputasi belum dapat dinilai.",
  }[report.reputation];
  if (report.sourceStatus.some(s => ["error", "limited", "unconfigured"].includes(s.state))) report.limitations.push("Cakupan parsial: sebagian sumber gagal, dibatasi kuota, atau belum dikonfigurasi.");
  if (report.aptMatches.some(m => m.matchType === "url_scheme_unknown")) report.limitations.push("URL pada workbook tidak menyebut HTTP/HTTPS; kecocokan hanya pada host, port, path dan query.");
  return report;
}
