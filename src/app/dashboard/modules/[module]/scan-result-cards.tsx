"use client";

import { useState } from "react";
import Link from "next/link";
import { MalwareForensicsPanel } from "@/app/dashboard/modules/[module]/malware-forensics-panel";
import {
  ScanResultSectionSwitcher,
  type ScanResultSectionItem,
} from "@/components/ui/scan-result-sections";
import type { OsHardeningReport } from "@/features/os-hardening/types";
import type { AiScanSummary } from "@/lib/ai/scan-summarizer";
import type { MalwareScanReport } from "@/lib/tools/malware-scan";
import type { OsintExternalIntel } from "@/lib/tools/threat-intel-enrichment";
import type { WebSecurityScanReport } from "@/lib/tools/web-security";

export function AiSummaryCard({ aiSummary }: { aiSummary: AiScanSummary }) {
  return (
    <div className="rounded-xl border border-teal-500/40 bg-[#071521]/95 p-5 shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-mono-data text-xs font-bold tracking-[0.18em] text-teal-300 uppercase">
          Ringkasan Analisis AI SOC
        </p>
        <span className="font-mono-data rounded-md border border-teal-500/40 bg-teal-950/70 px-2.5 py-0.5 text-[11px] font-semibold text-teal-200">
          {aiSummary.provider} / {aiSummary.modelName}
        </span>
      </div>
      <p className="mt-2.5 text-sm leading-relaxed text-slate-100">
        {aiSummary.summary}
      </p>
      {aiSummary.recommendedActions.length > 0 ? (
        <div className="mt-4">
          <p className="text-xs font-bold tracking-wider text-slate-400 uppercase">
            Rekomendasi Aksi Cepat
          </p>
          <ol className="mt-2 space-y-1.5 text-sm text-slate-200">
            {aiSummary.recommendedActions.map((action, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2.5 rounded-lg border border-slate-800/90 bg-[#0b1220]/80 px-3 py-2"
              >
                <span className="font-mono-data mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-500/20 text-xs font-bold text-teal-300">
                  {idx + 1}
                </span>
                <span>{action}</span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </div>
  );
}

export function OsintExternalIntelStrip({
  externalIntel,
}: {
  externalIntel: OsintExternalIntel;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="rounded-lg border border-slate-800 bg-[#060b16] p-3.5">
        <p className="font-mono-data text-[11px] font-bold text-slate-400 uppercase">
          URLhaus (abuse.ch)
        </p>
        {externalIntel.urlhaus.found ? (
          <p className="mt-1 text-sm font-bold text-rose-300">
            Terdaftar Berbahaya ({externalIntel.urlhaus.threat ?? "malware"})
          </p>
        ) : externalIntel.urlhaus.error ? (
          <p className="mt-1 text-sm font-semibold text-amber-300">
            Belum diperiksa (API Key / koneksi diperlukan)
          </p>
        ) : (
          <p className="mt-1 text-sm font-semibold text-emerald-300">
            Tidak ditemukan di daftar distribusi aktif
          </p>
        )}
        {externalIntel.urlhaus.error ? (
          <p className="mt-1 text-xs text-slate-400">{externalIntel.urlhaus.error}</p>
        ) : null}
      </div>

      <div className="rounded-lg border border-slate-800 bg-[#060b16] p-3.5">
        <p className="font-mono-data text-[11px] font-bold text-slate-400 uppercase">
          VirusTotal v3
        </p>
        {externalIntel.virusTotal.queried && externalIntel.virusTotal.found ? (
          <p className="font-mono-data mt-1 text-sm font-bold text-white">
            Malicious: {externalIntel.virusTotal.malicious} | Suspicious:{" "}
            {externalIntel.virusTotal.suspicious} | Harmless:{" "}
            {externalIntel.virusTotal.harmless}
          </p>
        ) : (
          <p className="mt-1 text-xs text-slate-400">
            {externalIntel.virusTotal.error ??
              "Opsional: isi VIRUSTOTAL_API_KEY di .env.local untuk reputasi 70+ vendor."}
          </p>
        )}
      </div>
    </div>
  );
}

function MalwareResultCard({
  report,
  aiSummary,
  rawScanResult,
}: {
  report: MalwareScanReport;
  aiSummary?: AiScanSummary | null;
  rawScanResult?: Record<string, unknown> | null;
}) {
  const [copiedSha, setCopiedSha] = useState(false);

  async function handleCopySha() {
    try {
      await navigator.clipboard.writeText(report.sha256);
      setCopiedSha(true);
      window.setTimeout(() => setCopiedSha(false), 1800);
    } catch {
      // Ignore clipboard API failure on restricted contexts.
    }
  }

  const extractedUrls = report.binaryInspection?.extractedUrls ?? [];
  const extractedIps = report.binaryInspection?.extractedIps ?? [];
  const extractedIocCount = extractedUrls.length + extractedIps.length;

  const engineHits =
    (report.malwareBazaar.found ? 1 : 0) +
    (report.threatFox?.found ? 1 : 0) +
    (report.virusTotal.malicious > 0 ? 1 : 0);

  const binaryWarningCount =
    (report.binaryInspection?.extensionSpoofingDetected ? 1 : 0) +
    (report.binaryInspection?.rtloSpoofingDetected ? 1 : 0) +
    (report.binaryInspection?.eicarDetected ? 1 : 0) +
    (report.binaryInspection?.highEntropyPacked ? 1 : 0) +
    (report.binaryInspection?.suspiciousPatterns.length ?? 0);

  const verdictTone =
    report.verdict === "malicious"
      ? "border-rose-500/50 bg-rose-950/60 text-rose-200"
      : report.verdict === "suspicious"
        ? "border-amber-500/50 bg-amber-950/60 text-amber-200"
        : report.verdict === "benign"
          ? "border-emerald-500/50 bg-emerald-950/60 text-emerald-200"
          : "border-slate-700 bg-slate-900/70 text-slate-200";

  const sections: ScanResultSectionItem[] = [
    {
      id: "ringkasan-heuristik",
      tag: "ANALISIS UTAMA",
      title: "Ringkasan AI & Heuristik",
      subtitle: "Ringkasan eksekutif AI SOC dan sinyal heuristik statis berkas",
      badge:
        report.staticSignals.length > 0
          ? `${report.staticSignals.length} sinyal`
          : report.verdict.toUpperCase(),
      tone:
        report.verdict === "malicious"
          ? "danger"
          : report.verdict === "suspicious" || report.staticSignals.length > 0
            ? "warn"
            : "safe",
      content: (
        <div className="space-y-4">
          {aiSummary ? (
            <AiSummaryCard aiSummary={aiSummary} />
          ) : (
            <div className="rounded-lg border border-slate-800 bg-[#060b16] p-4 text-xs text-slate-300">
              Ringkasan AI SOC tidak disertakan pada hasil ini. Tinjau reputasi engine dan detail
              forensik pada kotak hasil lainnya.
            </div>
          )}

          {report.staticSignals.length > 0 ? (
            <div className="rounded-lg border border-amber-500/40 bg-amber-950/40 p-4 text-xs text-amber-100">
              <p className="font-bold text-amber-300">
                Sinyal Heuristik Statis ({report.staticSignals.length}):
              </p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 leading-relaxed">
                {report.staticSignals.map((sig, idx) => (
                  <li key={`${idx}-${sig}`}>{sig}</li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="rounded-lg border border-slate-800 bg-[#060b16] p-3.5 text-xs text-slate-300">
              Tidak ditemukan sinyal heuristik statis mencurigakan pada pemeriksaan ini.
            </div>
          )}
        </div>
      ),
    },
    {
      id: "struktur-biner-ioc",
      tag: "ANALISIS STATIS",
      title: "Struktur Biner, ZIP & IOC",
      subtitle: "Magic bytes, entropi, spoofing, arsip ZIP, dan IOC pivot ke OSINT",
      badge: report.binaryInspection
        ? extractedIocCount > 0
          ? `${extractedIocCount} IOC`
          : binaryWarningCount > 0
            ? `${binaryWarningCount} temuan`
            : "Konsisten"
        : "Hash Only",
      tone:
        report.binaryInspection?.extensionSpoofingDetected ||
        report.binaryInspection?.rtloSpoofingDetected ||
        report.binaryInspection?.eicarDetected
          ? "danger"
          : binaryWarningCount > 0
            ? "warn"
            : report.binaryInspection
              ? "safe"
              : "neutral",
      content: report.binaryInspection ? (
        <div className="rounded-lg border border-slate-800 bg-[#060b16] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-mono-data text-xs font-bold text-indigo-300 uppercase">
              Inspeksi Struktur Biner Berkas (Statis Aman)
            </p>
            <span
              className={`font-mono-data rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                report.binaryInspection.extensionSpoofingDetected
                  ? "bg-rose-950 text-rose-300"
                  : "bg-emerald-950 text-emerald-300"
              }`}
            >
              {report.binaryInspection.extensionSpoofingDetected
                ? "SPOOFING EKSTENSI TERDETEKSI"
                : "Ekstensi & Magic Bytes Konsisten"}
            </span>
          </div>
          <div className="font-mono-data mt-3 grid gap-2 text-xs text-slate-300 sm:grid-cols-3">
            <div>Tipe Asli: {report.binaryInspection.detectedMagicType}</div>
            <div>Magic Hex: {report.binaryInspection.magicHex}</div>
            <div
              className={
                report.binaryInspection.highEntropyPacked
                  ? "font-bold text-amber-300"
                  : "text-slate-200"
              }
            >
              Entropi: {report.binaryInspection.shannonEntropy} / 8.0
            </div>
            <div className="text-[11px] break-all text-slate-400 sm:col-span-3">
              MD5: {report.binaryInspection.md5} | SHA-1: {report.binaryInspection.sha1}
            </div>
          </div>
          {report.binaryInspection.rtloSpoofingDetected ? (
            <p className="mt-2 rounded border border-rose-500/40 bg-rose-950/60 px-3 py-1.5 text-xs font-bold text-rose-200">
              Teknik Spoofing Unicode RTLO (U+202E) Terdeteksi pada Nama Berkas!
            </p>
          ) : null}
          {report.binaryInspection.eicarDetected ? (
            <p className="mt-2 rounded border border-rose-500/40 bg-rose-950/60 px-3 py-1.5 text-xs font-bold text-rose-200">
              Signature Standar Antivirus EICAR Terdeteksi!
            </p>
          ) : null}
          {report.binaryInspection.suspiciousPatterns.length > 0 ? (
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-amber-200">
              {report.binaryInspection.suspiciousPatterns.map((p, idx) => (
                <li key={`${idx}-${p}`}>{p}</li>
              ))}
            </ul>
          ) : null}
          {report.binaryInspection.zipArchive?.isZip ? (
            <div className="mt-3 rounded-lg border border-slate-800 bg-[#0b1220]/80 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono-data font-bold text-amber-300 uppercase">
                  Inspeksi Arsip ZIP ({report.binaryInspection.zipArchive.entryCount} berkas)
                </p>
                {report.binaryInspection.zipArchive.isPasswordProtected ? (
                  <span className="font-mono-data rounded bg-rose-950 px-2 py-0.5 text-[10px] font-bold text-rose-200 uppercase">
                    TERENKRIPSI / BERPASSWORD
                  </span>
                ) : null}
              </div>
              {report.binaryInspection.zipArchive.suspiciousEntries.length > 0 ? (
                <p className="mt-1.5 font-semibold text-rose-300">
                  Eksekutabel tersembunyi:{" "}
                  {report.binaryInspection.zipArchive.suspiciousEntries.join(", ")}
                </p>
              ) : null}
              {report.binaryInspection.zipArchive.entries.length > 0 ? (
                <p className="font-mono-data mt-1 truncate text-[11px] text-slate-400">
                  Isi: {report.binaryInspection.zipArchive.entries.slice(0, 6).join(", ")}
                </p>
              ) : null}
            </div>
          ) : null}
          {extractedUrls.length > 0 || extractedIps.length > 0 ? (
            <div className="mt-3 border-t border-slate-800/80 pt-3">
              <p className="font-mono-data text-[11px] font-bold text-sky-300 uppercase">
                IOC Otomatis Ditemukan di Dalam Berkas (Klik untuk Investigasi OSINT)
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {extractedUrls.map((u, idx) => (
                  <Link
                    key={`url-${idx}-${u}`}
                    href={`/dashboard/modules/osint?target=${encodeURIComponent(u)}`}
                    title="Buka & isi otomatis di Modul Threat OSINT"
                    className="font-mono-data inline-flex min-h-11 items-center rounded border border-sky-500/35 bg-sky-950/40 px-2.5 py-1 text-[11px] break-all text-sky-200 hover:border-sky-400"
                  >
                    URL: {u} &rarr;
                  </Link>
                ))}
                {extractedIps.map((ip, idx) => (
                  <Link
                    key={`ip-${idx}-${ip}`}
                    href={`/dashboard/modules/osint?target=${encodeURIComponent(ip)}`}
                    title="Buka & isi otomatis di Modul Threat OSINT"
                    className="font-mono-data inline-flex min-h-11 items-center rounded border border-teal-500/35 bg-teal-950/40 px-2.5 py-1 text-[11px] text-teal-200 hover:border-teal-400"
                  >
                    IP: {ip} &rarr;
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="rounded-lg border border-slate-800 bg-[#060b16] p-4 text-xs text-slate-300">
          Pemindaian dijalankan dalam mode lookup hash SHA-256 tanpa unggahan berkas fisik,
          sehingga inspeksi magic bytes, entropi, dan struktur arsip dilewati.
        </div>
      ),
    },
    {
      id: "reputasi-engine",
      tag: "ENGINE GLOBAL",
      title: "MalwareBazaar, ThreatFox & VT",
      subtitle: "Verifikasi hash paralel di 3 intelijen ancaman dan 70+ engine AV",
      badge: engineHits > 0 ? `${engineHits}/3 terdeteksi` : "0/3 terdeteksi",
      tone: engineHits > 0 ? "danger" : "safe",
      content: (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-800 bg-[#060b16] p-4">
            <p className="font-mono-data text-xs font-bold text-teal-300 uppercase">
              MalwareBazaar (abuse.ch)
            </p>
            {report.malwareBazaar.found ? (
              <div className="mt-2 space-y-1 text-sm">
                <p className="font-bold text-rose-300">
                  Signature: {report.malwareBazaar.signature ?? "Teridentifikasi"}
                </p>
                <p className="text-xs text-slate-300">
                  Tipe: {report.malwareBazaar.fileType ?? "-"} | First Seen:{" "}
                  {report.malwareBazaar.firstSeen ?? "-"}
                </p>
                {report.malwareBazaar.tags.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {report.malwareBazaar.tags.map((tag) => (
                      <span
                        key={tag}
                        className="font-mono-data rounded bg-rose-950/80 px-2 py-0.5 text-[11px] text-rose-200"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="mt-2 text-xs text-slate-400">
                {report.malwareBazaar.error ?? "Hash tidak ditemukan di MalwareBazaar."}
              </p>
            )}
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#060b16] p-4">
            <p className="font-mono-data text-xs font-bold text-amber-300 uppercase">
              ThreatFox (abuse.ch)
            </p>
            {report.threatFox?.found ? (
              <div className="mt-2 space-y-1 text-sm">
                <p className="font-bold text-rose-300">
                  Malware: {report.threatFox.malware ?? "Teridentifikasi"}
                </p>
                <p className="text-xs text-slate-300">
                  Tipe: {report.threatFox.threatType ?? "-"} | Keyakinan:{" "}
                  {report.threatFox.confidenceLevel ?? "-"}%
                </p>
              </div>
            ) : (
              <p className="mt-2 text-xs text-slate-400">
                {report.threatFox?.error ?? "Hash tidak ditemukan di ThreatFox IOC."}
              </p>
            )}
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#060b16] p-4">
            <p className="font-mono-data text-xs font-bold text-sky-300 uppercase">
              VirusTotal v3 (70+ AV)
            </p>
            {report.virusTotal.found ? (
              (() => {
                const totalEngines =
                  report.virusTotal.malicious +
                  report.virusTotal.suspicious +
                  report.virusTotal.undetected +
                  report.virusTotal.harmless;
                const ratioTone =
                  report.virusTotal.malicious > 0
                    ? "text-rose-300"
                    : report.virusTotal.suspicious > 0
                      ? "text-amber-300"
                      : "text-emerald-300";
                return (
                  <div className="mt-2 space-y-1">
                    <p
                      className={`tabular-nums font-mono-data text-sm font-extrabold ${ratioTone}`}
                    >
                      {report.virusTotal.malicious} / {totalEngines} Engine AV
                      {report.virusTotal.malicious === 0 && report.virusTotal.suspicious === 0
                        ? " (Bersih)"
                        : " (Terdeteksi)"}
                    </p>
                    <p className="tabular-nums font-mono-data text-[11px] text-slate-300">
                      Malicious: {report.virusTotal.malicious} | Suspicious:{" "}
                      {report.virusTotal.suspicious} | Undetected: {report.virusTotal.undetected}
                      {report.virusTotal.harmless > 0
                        ? ` | Harmless: ${report.virusTotal.harmless}`
                        : ""}
                    </p>
                    {report.virusTotal.popularThreatLabel ? (
                      <p className="text-xs text-rose-300">
                        Label Ancaman: {report.virusTotal.popularThreatLabel}
                      </p>
                    ) : null}
                  </div>
                );
              })()
            ) : (
              <p className="mt-2 text-xs text-slate-400">
                {report.virusTotal.error ??
                  (report.virusTotal.queried
                    ? "Hash belum pernah diindeks di VirusTotal."
                    : "Isi VIRUSTOTAL_API_KEY di .env.local untuk cek 70+ engine AV.")}
              </p>
            )}
          </div>
        </div>
      ),
    },
    {
      id: "forensik-dfir",
      tag: "DFIR & DETEKSI",
      title: "Forensik PE, MITRE & YARA",
      subtitle: "Breakdown skor, struktur PE, pemetaan MITRE ATT&CK, IOC defang & KQL",
      badge: `${(report.mitreTechniques ?? []).length} teknik`,
      tone: (report.mitreTechniques ?? []).length > 0 ? "warn" : "info",
      content: <MalwareForensicsPanel report={report} />,
    },
  ];

  if (rawScanResult) {
    sections.push({
      id: "bukti-json",
      tag: "RAW OUTPUT",
      title: "Bukti Teknis JSON",
      subtitle: "Payload lengkap hasil scan dalam format JSON untuk dokumentasi audit",
      badge: "JSON",
      tone: "neutral",
      content: (
        <pre className="font-mono-data max-h-96 overflow-auto rounded-lg border border-slate-800 bg-[#060b16] p-4 text-xs text-slate-300">
          {JSON.stringify(rawScanResult, null, 2)}
        </pre>
      ),
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0b1220]/95 p-5">
        <div className="min-w-0">
          <p className="font-mono-data text-xs text-slate-400 uppercase">
            Hasil Malware &amp; Hash Intelligence: {report.fileName}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <p className="font-mono-data text-xs break-all text-slate-300">
              SHA-256: {report.sha256}
            </p>
            <button
              type="button"
              onClick={() => void handleCopySha()}
              className="font-mono-data inline-flex min-h-11 items-center rounded border border-slate-700 bg-[#060b16] px-3 text-xs font-semibold text-teal-300 transition hover:border-teal-400"
            >
              {copiedSha ? "Tersalin!" : "Salin Hash"}
            </button>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span
            className={`font-mono-data rounded-md border px-3 py-1 text-xs font-bold uppercase ${verdictTone}`}
          >
            {report.verdict}
          </span>
          <div className="rounded-lg border border-slate-700 bg-[#060b16] px-3 py-1 text-right">
            <p className="text-[10px] text-slate-400 uppercase">Skor Risiko</p>
            <p className="font-mono-data tabular-nums text-lg font-extrabold text-white">
              {report.riskScore}/100
            </p>
          </div>
        </div>
      </div>

      <ScanResultSectionSwitcher
        sections={sections}
        ariaLabel="Kategori hasil scan Malware dan Forensik"
        resetKey={`${report.sha256}-${report.fileName}-${report.riskScore}`}
      />
    </div>
  );
}

function WebSecurityResultCard({
  report,
  aiSummary,
  rawScanResult,
}: {
  report: WebSecurityScanReport;
  aiSummary?: AiScanSummary | null;
  rawScanResult?: Record<string, unknown> | null;
}) {
  const gradeTone =
    report.grade === "A" || report.grade === "B"
      ? "border-emerald-500/50 bg-emerald-950/70 text-emerald-200"
      : report.grade === "C"
        ? "border-amber-500/50 bg-amber-950/70 text-amber-200"
        : "border-rose-500/50 bg-rose-950/70 text-rose-200";

  const passHeaders = report.headers.filter((h) => h.status === "pass").length;

  const sections: ScanResultSectionItem[] = [];

  if (aiSummary) {
    sections.push({
      id: "ringkasan-ai",
      tag: "AI SOC",
      title: "Ringkasan AI SOC",
      subtitle: "Ringkasan eksekutif dan rekomendasi aksi cepat",
      badge: `Grade ${report.grade}`,
      tone:
        report.grade === "A" || report.grade === "B"
          ? "safe"
          : report.grade === "C"
            ? "warn"
            : "danger",
      content: <AiSummaryCard aiSummary={aiSummary} />,
    });
  }

  sections.push(
    {
      id: "ssl-tls",
      tag: "ENKRIPSI",
      title: "Sertifikat SSL / TLS",
      subtitle: "Protokol enkripsi, penerbit sertifikat, dan sisa masa aktif",
      badge:
        report.tls.inspected && !report.tls.error
          ? report.tls.isExpired
            ? "Kedaluwarsa"
            : `${report.tls.daysRemaining ?? "-"} hari`
          : "Non-HTTPS",
      tone:
        !report.tls.inspected || report.tls.error || report.tls.isExpired
          ? "danger"
          : "safe",
      content: (
        <div className="rounded-lg border border-slate-800 bg-[#060b16] p-4">
          <p className="font-mono-data text-xs font-bold text-teal-300 uppercase">
            Sertifikat SSL / TLS
          </p>
          {report.tls.inspected && !report.tls.error ? (
            <div className="font-mono-data mt-2 grid gap-2 text-xs text-slate-200 sm:grid-cols-3">
              <div>Protokol: {report.tls.protocol ?? "-"}</div>
              <div>Penerbit: {report.tls.issuer ?? "-"}</div>
              <div
                className={
                  report.tls.isExpired ? "font-bold text-rose-300" : "text-emerald-300"
                }
              >
                Sisa Masa Aktif: {report.tls.daysRemaining ?? "-"} hari
              </div>
            </div>
          ) : (
            <p className="mt-1.5 text-xs text-amber-300">
              {report.tls.error ?? "Target tidak menggunakan HTTPS/TLS."}
            </p>
          )}
        </div>
      ),
    },
    {
      id: "http-headers",
      tag: "HTTP HEADERS",
      title: "Audit HTTP Security Headers",
      subtitle: "Pemeriksaan header keamanan respons HTTP",
      badge: `${passHeaders}/${report.headers.length} aman`,
      tone:
        passHeaders === report.headers.length
          ? "safe"
          : passHeaders >= Math.ceil(report.headers.length / 2)
            ? "warn"
            : "danger",
      content: (
        <div className="grid gap-2 sm:grid-cols-2">
          {report.headers.map((h) => (
            <div
              key={h.header}
              className="rounded-lg border border-slate-800 bg-[#060b16] p-3 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-data font-bold text-slate-100">{h.header}</span>
                <span
                  className={`font-mono-data rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                    h.status === "pass"
                      ? "bg-emerald-950 text-emerald-300"
                      : h.status === "warn"
                        ? "bg-amber-950 text-amber-300"
                        : "bg-rose-950 text-rose-300"
                  }`}
                >
                  {h.status}
                </span>
              </div>
              <p className="mt-1 text-slate-400">
                {h.present ? h.value : h.recommendation}
              </p>
            </div>
          ))}
        </div>
      ),
    },
  );

  if (rawScanResult) {
    sections.push({
      id: "bukti-json",
      tag: "RAW OUTPUT",
      title: "Bukti Teknis JSON",
      subtitle: "Payload lengkap hasil scan untuk dokumentasi audit",
      badge: "JSON",
      tone: "neutral",
      content: (
        <pre className="font-mono-data max-h-96 overflow-auto rounded-lg border border-slate-800 bg-[#060b16] p-4 text-xs text-slate-300">
          {JSON.stringify(rawScanResult, null, 2)}
        </pre>
      ),
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0b1220]/95 p-5">
        <div>
          <p className="font-mono-data text-xs text-slate-400 uppercase">
            Hasil Web Security &amp; TLS Inspection
          </p>
          <p className="font-mono-data mt-1 text-sm font-semibold text-white">
            {report.finalUrl} (HTTP {report.httpStatus ?? "-"})
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div
            className={`font-mono-data flex h-12 w-12 items-center justify-center rounded-xl border text-2xl font-black ${gradeTone}`}
          >
            {report.grade}
          </div>
          <div className="rounded-lg border border-slate-700 bg-[#060b16] px-3 py-1 text-right">
            <p className="text-[10px] text-slate-400 uppercase">Skor Web</p>
            <p className="font-mono-data tabular-nums text-lg font-extrabold text-white">
              {report.securityScore}/100
            </p>
          </div>
        </div>
      </div>

      <ScanResultSectionSwitcher
        sections={sections}
        ariaLabel="Kategori hasil scan Web Security"
        resetKey={`${report.finalUrl}-${report.securityScore}`}
      />
    </div>
  );
}

function OsHardeningResultCard({
  report,
  aiSummary,
  rawScanResult,
}: {
  report: OsHardeningReport;
  aiSummary?: AiScanSummary | null;
  rawScanResult?: Record<string, unknown> | null;
}) {
  const sections: ScanResultSectionItem[] = [];

  if (aiSummary) {
    sections.push({
      id: "ringkasan-ai",
      tag: "AI SOC",
      title: "Ringkasan AI SOC",
      subtitle: "Ringkasan eksekutif kepatuhan OS dan prioritas perbaikan",
      badge: `${report.complianceScore}/100`,
      tone:
        report.complianceScore >= 80
          ? "safe"
          : report.complianceScore >= 50
            ? "warn"
            : "danger",
      content: <AiSummaryCard aiSummary={aiSummary} />,
    });
  }

  sections.push(
    {
      id: "kontrol-cis",
      tag: "CIS BENCHMARK",
      title: "Kontrol CIS Benchmark",
      subtitle: "Status patuh, bukti konfigurasi nyata, dan saran remediasi",
      badge: `${report.controls.length} kontrol`,
      tone: report.failedCount > 0 ? "danger" : report.warnCount > 0 ? "warn" : "safe",
      content: (
        <div className="space-y-2">
          {report.controls.map((ctrl) => (
            <div
              key={ctrl.controlId}
              className="rounded-lg border border-slate-800 bg-[#060b16] p-3.5 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-white">
                  <span className="font-mono-data mr-2 text-teal-300">
                    {ctrl.controlId}
                  </span>
                  {ctrl.title}
                </p>
                <span
                  className={`font-mono-data rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                    ctrl.status === "pass"
                      ? "bg-emerald-950 text-emerald-300"
                      : ctrl.status === "warn"
                        ? "bg-amber-950 text-amber-300"
                        : "bg-rose-950 text-rose-300"
                  }`}
                >
                  {ctrl.status} ({ctrl.severity})
                </span>
              </div>
              <p className="font-mono-data mt-1.5 text-slate-400">
                Bukti: {ctrl.evidence}
              </p>
              {ctrl.status !== "pass" ? (
                <p className="mt-1 text-teal-200">Remediasi: {ctrl.remediation}</p>
              ) : null}
            </div>
          ))}
        </div>
      ),
    },
    {
      id: "cve-osv",
      tag: "KERENTANAN PAKET",
      title: "Temuan CVE OSV.dev",
      subtitle: "Pencocokan versi paket terpasang terhadap basis data CVE",
      badge:
        report.cveFindings.length > 0
          ? `${report.cveFindings.length} CVE`
          : "Nol CVE",
      tone: report.cveFindings.length > 0 ? "danger" : "safe",
      content:
        report.cveFindings.length > 0 ? (
          <div className="rounded-lg border border-rose-500/45 bg-rose-950/50 p-4">
            <p className="font-mono-data text-xs font-bold text-rose-300 uppercase">
              Temuan CVE Nyata dari OSV.dev ({report.cveFindings.length})
            </p>
            <ul className="mt-2 space-y-2 text-xs text-rose-100">
              {report.cveFindings.map((cve) => (
                <li
                  key={`${cve.packageName}-${cve.vulnId}`}
                  className="rounded border border-rose-500/30 bg-[#060b16]/80 p-2.5"
                >
                  <p className="font-mono-data font-bold text-rose-200">
                    {cve.vulnId} {cve.aliases.length > 0 ? `(${cve.aliases.join(", ")})` : ""} |{" "}
                    {cve.packageName}@{cve.version}
                  </p>
                  <p className="mt-1 text-slate-300">{cve.summary}</p>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="rounded-lg border border-slate-800 bg-[#060b16] p-4 text-xs text-slate-300">
            Tidak ditemukan kerentanan CVE aktif pada paket yang diperiksa melalui OSV.dev.
          </div>
        ),
    },
  );

  if (rawScanResult) {
    sections.push({
      id: "bukti-json",
      tag: "RAW OUTPUT",
      title: "Bukti Teknis JSON",
      subtitle: "Payload lengkap hasil audit untuk dokumentasi",
      badge: "JSON",
      tone: "neutral",
      content: (
        <pre className="font-mono-data max-h-96 overflow-auto rounded-lg border border-slate-800 bg-[#060b16] p-4 text-xs text-slate-300">
          {JSON.stringify(rawScanResult, null, 2)}
        </pre>
      ),
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0b1220]/95 p-5">
        <div>
          <p className="font-mono-data text-xs text-teal-400 uppercase">
            CIS Benchmark &amp; OSV.dev Audit ({report.osFamily.toUpperCase()})
          </p>
          <p className="mt-1 text-base font-bold text-white">
            {report.hostname} ({report.osVersion})
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="rounded-lg border border-slate-700 bg-[#060b16] px-3 py-1.5 text-center">
            <p className="text-[10px] text-slate-400 uppercase">Kepatuhan CIS</p>
            <p className="font-mono-data tabular-nums text-xl font-black text-white">
              {report.complianceScore}/100
            </p>
          </div>
          <div className="font-mono-data flex gap-1.5 text-xs font-bold">
            <span className="rounded bg-emerald-950 px-2 py-1 text-emerald-300">
              PASS {report.passedCount}
            </span>
            <span className="rounded bg-amber-950 px-2 py-1 text-amber-300">
              WARN {report.warnCount}
            </span>
            <span className="rounded bg-rose-950 px-2 py-1 text-rose-300">
              FAIL {report.failedCount}
            </span>
          </div>
        </div>
      </div>

      <ScanResultSectionSwitcher
        sections={sections}
        ariaLabel="Kategori hasil audit OS Hardening"
        resetKey={`${report.hostname}-${report.complianceScore}`}
      />
    </div>
  );
}

export function ModuleScanResultCards({
  scanResult,
  aiSummary,
}: {
  scanResult?: Record<string, unknown> | null;
  aiSummary?: AiScanSummary | null;
}) {
  if (!scanResult && !aiSummary) return null;

  const moduleName =
    typeof scanResult?.module === "string" ? scanResult.module : null;
  const report = scanResult?.report;

  if (moduleName === "malware_scan" && report) {
    return (
      <MalwareResultCard
        report={report as MalwareScanReport}
        aiSummary={aiSummary}
        rawScanResult={scanResult}
      />
    );
  }

  if (moduleName === "web_security" && report) {
    return (
      <WebSecurityResultCard
        report={report as WebSecurityScanReport}
        aiSummary={aiSummary}
        rawScanResult={scanResult}
      />
    );
  }

  if (moduleName === "os_hardening" && report) {
    return (
      <OsHardeningResultCard
        report={report as OsHardeningReport}
        aiSummary={aiSummary}
        rawScanResult={scanResult}
      />
    );
  }

  const genericSections: ScanResultSectionItem[] = [];
  if (aiSummary) {
    genericSections.push({
      id: "ringkasan-ai",
      tag: "AI SOC",
      title: "Ringkasan AI SOC",
      subtitle: "Ringkasan analisis dan rekomendasi tindakan cepat",
      badge: aiSummary.provider,
      tone: "info",
      content: <AiSummaryCard aiSummary={aiSummary} />,
    });
  }
  if (scanResult) {
    genericSections.push({
      id: "bukti-json",
      tag: "RAW OUTPUT",
      title: "Bukti Teknis JSON",
      subtitle: "Payload lengkap hasil eksekusi modul",
      badge: "JSON",
      tone: "neutral",
      content: (
        <pre className="font-mono-data max-h-96 overflow-auto rounded-lg border border-slate-800 bg-[#060b16] p-4 text-xs text-slate-300">
          {JSON.stringify(scanResult, null, 2)}
        </pre>
      ),
    });
  }

  return (
    <ScanResultSectionSwitcher
      sections={genericSections}
      ariaLabel="Kategori hasil eksekusi modul"
    />
  );
}
