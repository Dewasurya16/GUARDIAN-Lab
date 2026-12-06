import type { OsHardeningReport } from "@/features/os-hardening/types";
import type { OsintPhishingResult } from "@/features/osint-phishing/types";
import { VERDICT_TEXT } from "@/features/qr-phishing/labels";
import type { IocVerdict } from "@/lib/schemas/security";
import type { MalwareScanReport } from "@/lib/tools/malware-scan";
import type { WebSecurityScanReport } from "@/lib/tools/web-security";

/**
 * Plain-text results for chat channels (Telegram, external MCP clients). Pure: no I/O.
 * Links and domains under investigation are defanged so a chat client does not turn them into tappable links.
 */

/** Telegram allows 4096 characters per message; this leaves room for a prefix. */
export const CHAT_TEXT_LIMIT = 3800;

export function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** Joins lines and cuts the whole message at the chat limit. */
export function joinLines(lines: Array<string | null | undefined | false>, limit = CHAT_TEXT_LIMIT): string {
  const text = lines.filter((line): line is string => typeof line === "string").join("\n");
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

export function defang(value: string): string {
  return value.replace(/^http/i, (m) => (m[0] === "H" ? "HXXP" : "hxxp")).replace(/\./g, "[.]");
}

export const verdictLabel = (verdict: IocVerdict | string): string => VERDICT_TEXT[verdict as IocVerdict]?.label ?? verdict;

const SEVERITY_ID: Record<string, string> = {
  critical: "Kritis", high: "Tinggi", medium: "Sedang", low: "Rendah", info: "Info",
  Critical: "Kritis", High: "Tinggi", Medium: "Sedang", Low: "Rendah", Info: "Info",
};
const severityLabel = (value: string) => SEVERITY_ID[value] ?? value;
const RISK_ID: Record<string, string> = { low: "rendah", medium: "sedang", high: "tinggi", critical: "kritis" };

const daysBetween = (from: string, now: Date) => {
  const time = Date.parse(from);
  return Number.isFinite(time) ? Math.max(0, Math.floor((now.getTime() - time) / 86_400_000)) : null;
};

export function phishingChatText(r: OsintPhishingResult, now = new Date()): string {
  const email = r.emailAssessment;
  const target = r.target.trim() || r.normalizedDomain || "";
  const age = r.rdap?.registrationDate ? daysBetween(r.rdap.registrationDate, now) : null;
  const sender = email?.fromAddress ? `${email.displayName ? `${email.displayName} <${defang(email.fromAddress)}>` : defang(email.fromAddress)}` : null;
  const auth = email?.domainEmailAuth;
  const factors = [...(r.scoreBreakdown ?? [])].filter(f => f.points !== 0).sort((a, b) => b.points - a.points).slice(0, 5);
  return joinLines([
    "Phising & Email Detector",
    target ? `Target: ${defang(clip(target, 200))}` : null,
    sender ? `Pengirim: ${clip(sender, 200)}` : null,
    email?.subject ? `Subjek: ${clip(email.subject, 150)}` : null,
    `Risiko: ${r.riskScore}/100 · ${verdictLabel(r.verdict)}`,
    r.blockedBySsrfGuard ? `Target tidak diperiksa: ${r.blockReason ?? "alamat internal atau tidak diizinkan"}.` : null,
    r.typosquatting.isSuspected
      ? `Typosquatting: terdeteksi${r.typosquatting.matchedBrand ? `, mirip ${r.typosquatting.matchedBrand}` : ""}${r.typosquatting.signals.length ? ` (${clip(r.typosquatting.signals.slice(0, 3).join("; "), 200)})` : ""}`
      : "Typosquatting: tidak terdeteksi",
    r.rdap ? `Umur domain: ${age === null ? "tidak diketahui" : `${age} hari`}${r.rdap.registrar ? ` · ${clip(r.rdap.registrar, 80)}` : ""}` : null,
    ...(email ? [
      "",
      "Pemeriksaan email:",
      email.replyToMismatch && email.replyToAddress ? `• Reply-To berbeda: ${defang(email.replyToAddress)}` : null,
      email.returnPathMismatch ? "• Return-Path berbeda dari pengirim" : null,
      email.displayNameSpoofing ? "• Nama tampilan meniru pihak lain" : null,
      email.freemailImpersonation ? "• Mengaku instansi tetapi memakai webmail gratis" : null,
      email.disposableEmailDetected ? "• Alamat email sekali pakai" : null,
      `• SPF/DKIM/DMARC: ${email.authFailures.length ? clip(email.authFailures.join(", "), 200) : "tidak ada kegagalan tercatat"}`,
      auth ? `• Domain pengirim: SPF ${auth.hasSpf ? "ada" : "tidak ada"} · DMARC ${auth.hasDmarc ? "ada" : "tidak ada"} · MX ${auth.hasMx ? "ada" : "tidak ada"}` : null,
      ...(email.senderSignals ?? []).slice(0, 3).map(s => `• ${clip(s, 160)}`),
      email.contentSignals?.length ? `• Pola isi: ${clip(email.contentSignals.slice(0, 5).join("; "), 300)}` : null,
      `• Tautan di email: ${email.extractedUrlCount}`,
    ] : []),
    ...(factors.length ? ["", "Faktor skor:", ...factors.map(f => `• ${f.points > 0 ? "+" : ""}${f.points} ${clip(f.label, 160)}`)] : []),
    ...(r.warnings.length ? ["", ...r.warnings.slice(0, 3).map(w => `Catatan: ${clip(w, 200)}`)] : []),
    "",
    VERDICT_TEXT[r.verdict]?.advice ?? null,
  ]);
}

const sourceState = (source: { queried: boolean; found: boolean; error?: string }) => (!source.queried ? "tidak diperiksa" : source.error && !source.found ? "gagal dihubungi" : null);

export function malwareChatText(r: MalwareScanReport): string {
  const vt = r.virusTotal, mb = r.malwareBazaar, tf = r.threatFox;
  const vtLine = sourceState(vt) ?? (vt.found
    ? `${vt.malicious} berbahaya, ${vt.suspicious} mencurigakan, ${vt.undetected} tidak terdeteksi${vt.popularThreatLabel ? ` · ${vt.popularThreatLabel}` : ""}`
    : "tidak ditemukan");
  const mbLine = sourceState(mb) ?? (mb.found
    ? ["ditemukan", mb.signature, mb.fileType, mb.tags.length ? `tag ${mb.tags.slice(0, 5).join(", ")}` : null, mb.firstSeen ? `pertama ${mb.firstSeen.slice(0, 10)}` : null].filter(Boolean).join(" · ")
    : "tidak ditemukan");
  const tfLine = tf ? sourceState(tf) ?? (tf.found ? ["ditemukan", tf.malware, tf.threatType].filter(Boolean).join(" · ") : "tidak ditemukan") : null;
  return joinLines([
    "Malware & File Scan (SHA-256)",
    `SHA-256: ${r.sha256}`,
    `Verdict: ${verdictLabel(r.verdict)} · risiko ${r.riskScore}/100`,
    `VirusTotal: ${vtLine}`,
    `MalwareBazaar: ${mbLine}`,
    tfLine ? `ThreatFox: ${tfLine}` : null,
    ...(r.staticSignals.length ? ["", "Sinyal:", ...r.staticSignals.slice(0, 4).map(s => `• ${clip(s, 160)}`)] : []),
    "",
    "Analisis statis file (entropi, PE, makro) tersedia di aplikasi web; file di-hash di browser sehingga tidak dikirim ke server.",
  ]);
}

export function webChatText(r: WebSecurityScanReport): string {
  const failed = r.headers.filter(h => h.status === "fail").map(h => h.header);
  const warned = r.headers.filter(h => h.status === "warn").map(h => h.header);
  const https = r.httpToHttpsCheck;
  const httpsLine = !https?.checked || https.status === "not_applicable" ? null
    : `HTTP → HTTPS: ${https.status === "enforced" ? "dipaksa" : https.status === "not_enforced" ? "tidak dipaksa" : "tidak dapat diperiksa"}`;
  const tls = r.tls;
  const tlsLine = !tls?.inspected ? `TLS: tidak diperiksa${tls?.error ? ` (${clip(tls.error, 80)})` : ""}`
    : tls.isExpired ? `TLS: SERTIFIKAT KEDALUWARSA${tls.validTo ? ` sejak ${tls.validTo.slice(0, 10)}` : ""}`
    : `TLS: ${[tls.protocol, tls.issuer ? `penerbit ${tls.issuer}` : null, tls.validTo ? `berlaku sampai ${tls.validTo.slice(0, 10)}${tls.daysRemaining !== null ? ` (${tls.daysRemaining} hari)` : ""}` : null].filter(Boolean).join(" · ")}`;
  const caa = r.caaAudit;
  const counts = r.findingCounts;
  const findings = [...r.findings].sort((a, b) => (RANK[a.severity] ?? 9) - (RANK[b.severity] ?? 9)).filter(f => f.severity !== "Info").slice(0, 5);
  return joinLines([
    "Web Security Scan (pasif)",
    `Target: ${r.targetUrl}`,
    r.finalUrl && r.finalUrl.replace(/\/$/, "") !== r.targetUrl.replace(/\/$/, "") ? `URL akhir: ${r.finalUrl}` : null,
    `Grade ${r.grade} · skor ${r.securityScore}/100 · HTTP ${r.httpStatus ?? "-"}`,
    httpsLine,
    tlsLine,
    caa ? `CAA: ${caa.present ? `ada (${caa.issuers.slice(0, 3).join(", ") || "tanpa penerbit"})` : "tidak ada"}` : null,
    failed.length ? `Header gagal: ${failed.join(", ")}` : "Header gagal: tidak ada",
    warned.length ? `Header perlu diperbaiki: ${warned.join(", ")}` : null,
    counts ? `Temuan: Kritis ${counts.Critical ?? 0} · Tinggi ${counts.High ?? 0} · Sedang ${counts.Medium ?? 0} · Rendah ${counts.Low ?? 0}` : null,
    ...(findings.length ? ["", "Temuan teratas:", ...findings.map(f => `• [${severityLabel(f.severity)}] ${clip(f.title, 120)}: ${clip(f.summary, 200)}`)] : []),
    "",
    "Perbaikan per header dan potongan konfigurasi tersedia di aplikasi web.",
  ]);
}
const RANK: Record<string, number> = { Critical: 0, High: 1, Medium: 2, Low: 3, Info: 4 };

const CONTROL_RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };

export function hardeningChatText(r: OsHardeningReport): string {
  const failed = r.controls.filter(c => c.status === "fail").sort((a, b) => (CONTROL_RANK[a.severity] ?? 9) - (CONTROL_RANK[b.severity] ?? 9));
  const shown = failed.slice(0, 6);
  return joinLines([
    "OS Hardening Audit",
    `Host: ${clip(r.hostname, 80)} · ${r.osFamily === "windows" ? "Windows" : "Linux"}${r.osVersion && r.osVersion !== "Unknown" ? ` (${clip(r.osVersion, 60)})` : ""}`,
    `Skor kepatuhan: ${r.complianceScore}/100 · risiko ${RISK_ID[r.riskLevel] ?? r.riskLevel}`,
    `Lulus ${r.passedCount} · gagal ${r.failedCount} · peringatan ${r.warnCount}`,
    ...(shown.length ? ["", "Kontrol gagal (paling berat dulu):", ...shown.map(c =>
      `• [${severityLabel(c.severity)}] ${c.controlId} ${clip(c.title, 100)}\n  Perbaikan: ${clip(c.remediation, 180)}`)] : ["", "Tidak ada kontrol yang gagal."]),
    failed.length > shown.length ? `+${failed.length - shown.length} kontrol gagal lain di aplikasi web.` : null,
    ...(r.cveFindings.length ? ["", `CVE (${r.cveFindings.length}):`, ...r.cveFindings.slice(0, 5).map(c => `• ${c.packageName} ${c.version}: ${c.vulnId}${c.summary ? ` (${clip(c.summary, 100)})` : ""}`)] : []),
    "",
    "Skrip perbaikan lengkap ada di aplikasi web dan dijalankan setelah persetujuan analis.",
  ]);
}
