"use client";

import { useEffect, useState } from "react";
import {
  ScanResultSectionSwitcher,
  type ScanResultSectionItem,
} from "@/components/ui/scan-result-sections";
import { ButtonSpinner } from "@/components/ui/state-views";
import { defangIndicator } from "@/features/web-security/formatters";
import type {
  BulkThreatBatchReport,
  FindingRiskLevel,
  ThreatIntelReport,
  ThreatReputationStatus,
  WebRemediationSnippets,
  WebScanType,
} from "@/features/web-security/types";
import type { WebSecurityScanReport } from "@/lib/tools/web-security";

const RISK_STYLES: Record<FindingRiskLevel, string> = {
  Critical: "border-rose-500/60 bg-rose-950/75 text-rose-200",
  High: "border-orange-500/55 bg-orange-950/70 text-orange-200",
  Medium: "border-amber-500/55 bg-amber-950/70 text-amber-200",
  Low: "border-sky-500/50 bg-sky-950/70 text-sky-200",
  Info: "border-slate-600 bg-slate-800/80 text-slate-200",
};

const REPUTATION_STYLES: Record<
  ThreatReputationStatus,
  { badge: string; border: string; desc: string }
> = {
  Aman: {
    badge: "border-emerald-500/55 bg-emerald-950/75 text-emerald-200",
    border: "border-emerald-500/35",
    desc: "Tidak ditemukan sinyal bahaya aktif pada pemeriksaan saat ini.",
  },
  Mencurigakan: {
    badge: "border-amber-500/60 bg-amber-950/75 text-amber-200",
    border: "border-amber-500/45",
    desc: "Terdapat indikator anomali atau pola tiruan. Verifikasi ulang sebelum memercayainya.",
  },
  Berbahaya: {
    badge: "border-rose-500/65 bg-rose-950/80 text-rose-200",
    border: "border-rose-500/50",
    desc: "Terindikasi kuat sebagai ancaman aktif atau penipuan. Hindari interaksi langsung.",
  },
};

const LOADING_STAGES: Record<WebScanType, string[]> = {
  website: [
    "Memvalidasi SSRF Guard, port aman & resolusi DNS publik",
    "Memeriksa SSL/TLS, cipher NIST SP 800-52, 6 header, direktif CSP, Cookie & CORS (Reflected/Null)",
    "Menganalisis HTML (Mixed Content, SRI, Form), header usang, SPF/DMARC & CAA",
    "Menyusun kepatuhan OWASP Top 10/ASVS, skor kategori & konfigurasi perbaikan",
  ],
  threat: [
    "Memvalidasi jenis indikator (URL/IP/Hash) & proteksi SSRF",
    "Melacak jalur redirect hop-demi-hop secara aman dari server",
    "Menjalankan heuristik phishing, DNS/WHOIS & Threat Feeds",
    "Menyusun status reputasi akhir dan rincian indikator ancaman",
  ],
};

export function StagedScanProgressHud({
  active,
  scanType,
}: {
  active: boolean;
  scanType: WebScanType;
}) {
  const [activeStage, setActiveStage] = useState(0);
  const stages = LOADING_STAGES[scanType];

  useEffect(() => {
    if (!active) {
      setActiveStage(0);
      return;
    }
    setActiveStage(0);
    const interval = window.setInterval(() => {
      setActiveStage((prev) => (prev < stages.length - 1 ? prev + 1 : prev));
    }, 950);
    return () => window.clearInterval(interval);
  }, [active, scanType, stages.length]);

  if (!active) return null;

  const progressPercent = Math.round(((activeStage + 1) / stages.length) * 100);

  return (
    <section
      role="status"
      aria-live="polite"
      className="space-y-4 rounded-2xl border border-teal-500/40 bg-[#071521]/95 p-5 shadow-lg"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <ButtonSpinner className="h-4 w-4 text-teal-400" />
          <p className="font-mono-data text-xs font-bold tracking-[0.16em] text-teal-300 uppercase">
            Pemindaian Aman Sedang Berjalan
          </p>
        </div>
        <span className="font-mono-data tabular-nums text-xs font-bold text-slate-200">
          Tahap {activeStage + 1}/{stages.length} ({progressPercent}%)
        </span>
      </div>

      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
        <div
          className="h-full rounded-full bg-teal-400 transition-all duration-500"
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      <ol className="grid gap-2 sm:grid-cols-2">
        {stages.map((label, idx) => {
          const isDone = idx < activeStage;
          const isCurrent = idx === activeStage;
          return (
            <li
              key={label}
              className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-xs transition ${
                isCurrent
                  ? "border-teal-400/60 bg-teal-950/40 text-white"
                  : isDone
                    ? "border-emerald-500/35 bg-emerald-950/25 text-emerald-200"
                    : "border-slate-800 bg-[#060b16] text-slate-400"
              }`}
            >
              <span
                aria-hidden="true"
                className={`font-mono-data mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                  isDone
                    ? "bg-emerald-500/25 text-emerald-300"
                    : isCurrent
                      ? "bg-teal-500/25 text-teal-300"
                      : "bg-slate-800 text-slate-500"
                }`}
              >
                {isDone ? "✓" : idx + 1}
              </span>
              <span className="leading-snug">{label}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function RemediationSnippetsPanel({
  snippets,
}: {
  snippets: WebRemediationSnippets;
}) {
  const [serverTab, setServerTab] = useState<"nginx" | "apache" | "nextjs">("nginx");
  const [copied, setCopied] = useState(false);

  const activeCode =
    serverTab === "nginx"
      ? snippets.nginx
      : serverTab === "apache"
        ? snippets.apache
        : snippets.nextjs;

  const fileLabel =
    serverTab === "nginx"
      ? "nginx.conf (blok server)"
      : serverTab === "apache"
        ? ".htaccess / VirtualHost Apache"
        : "next.config.ts (Next.js)";

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(activeCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard restriction on non-secure contexts.
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-slate-800 bg-[#0b1220]/95 p-5 shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono-data text-[11px] font-bold tracking-[0.16em] text-teal-400 uppercase">
            Panduan Perbaikan Konkret
          </p>
          <h3 className="mt-1 text-base font-bold text-white">
            Contoh Konfigurasi Server Siap Pakai
          </h3>
        </div>

        <div
          role="tablist"
          aria-label="Pilih konfigurasi server perbaikan"
          className="inline-flex rounded-xl border border-slate-800 bg-[#060b16] p-1"
        >
          {(
            [
              { id: "nginx", label: "Nginx" },
              { id: "apache", label: "Apache" },
              { id: "nextjs", label: "Next.js" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={serverTab === tab.id}
              onClick={() => {
                setServerTab(tab.id);
                setCopied(false);
              }}
              className={`min-h-11 rounded-lg px-3.5 text-xs font-bold transition ${
                serverTab === tab.id
                  ? "bg-teal-500 text-slate-950"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {snippets.summaryNotes.length > 0 ? (
        <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-slate-300">
          {snippets.summaryNotes.map((note, idx) => (
            <li key={`${idx}-${note.slice(0, 20)}`}>{note}</li>
          ))}
        </ul>
      ) : null}

      <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#060b16]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3.5 py-2">
          <span className="font-mono-data text-xs font-semibold text-slate-300">
            {fileLabel}
          </span>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="no-print font-mono-data inline-flex min-h-11 items-center rounded-lg border border-teal-500/45 bg-teal-950/60 px-3 text-xs font-bold text-teal-200 transition hover:bg-teal-900/70"
          >
            {copied ? "Kode Tersalin!" : "Salin Konfigurasi"}
          </button>
        </div>
        <pre className="font-mono-data overflow-x-auto p-4 text-xs leading-relaxed text-slate-200">
          <code>{activeCode}</code>
        </pre>
      </div>
    </section>
  );
}

export function WebsiteVulnerabilityPanel({
  report,
  scoreDelta,
  threatIntelReport,
  onPivotIndicator,
}: {
  report: WebSecurityScanReport;
  scoreDelta?: number | null;
  threatIntelReport?: ThreatIntelReport | null;
  onPivotIndicator?: (indicator: string) => void;
}) {
  const [activeSectionId, setActiveSectionId] = useState("ringkasan-kesehatan");
  const [riskFilter, setRiskFilter] = useState<"ALL" | FindingRiskLevel>("ALL");
  const [checkedFindingIds, setCheckedFindingIds] = useState<string[]>([]);

  useEffect(() => {
    setActiveSectionId("ringkasan-kesehatan");
    setRiskFilter("ALL");
    setCheckedFindingIds([]);
  }, [report.scannedAt, report.finalUrl]);

  function toggleFindingChecked(id: string) {
    setCheckedFindingIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  const findingsList = report.findings ?? [];
  const findingCounts: Record<FindingRiskLevel, number> = report.findingCounts ?? {
    Critical: 0,
    High: 0,
    Medium: 0,
    Low: 0,
    Info: 0,
  };
  const categoryScores = report.categoryScores ?? [];

  const gradeTone =
    report.grade === "A" || report.grade === "B"
      ? "border-emerald-500/55 bg-emerald-950/75 text-emerald-200"
      : report.grade === "C"
        ? "border-amber-500/55 bg-amber-950/75 text-amber-200"
        : "border-rose-500/60 bg-rose-950/80 text-rose-200";

  const filteredFindings =
    riskFilter === "ALL"
      ? findingsList
      : findingsList.filter((f) => f.severity === riskFilter);

  const cookieAudit = report.cookieAudit ?? [];
  const cookiePrefixFindings = report.cookiePrefixFindings ?? [];
  const corsAudit = report.corsAudit;
  const browserIsolation = report.browserIsolation;
  const htmlAudit = report.htmlAudit;
  const httpToHttps = report.httpToHttpsCheck;
  const emailAuth = report.emailAuthPosture;
  const caaAudit = report.caaAudit;
  const tlsCipherAudit = report.tlsCipherAudit;
  const cspDirectiveAudit = report.cspDirectiveAudit;
  const deprecatedHeaders = report.deprecatedHeaders ?? [];
  const owaspCompliance = report.owaspCompliance;
  const unsafeBlankLinks = htmlAudit?.unsafeBlankLinks ?? [];

  const isLegacyTlsProtocol =
    report.tls.protocol === "TLSv1" || report.tls.protocol === "TLSv1.1";
  const isWeakTlsCipher = tlsCipherAudit?.strength === "weak";

  const tlsValidLabel =
    !report.isHttps
      ? "Tidak Memakai HTTPS"
      : report.tls.error
        ? "Gagal Inspeksi TLS"
        : report.tls.isExpired
          ? "Kedaluwarsa"
          : report.tls.authorized === false
            ? report.tls.isSelfSigned
              ? "Self-Signed (Tidak Tepercaya)"
              : "Rantai Sertifikat Tidak Valid"
            : isLegacyTlsProtocol
              ? `Protokol Usang (${report.tls.protocol})`
              : isWeakTlsCipher
                ? "Valid (Cipher Lemah)"
                : report.tls.daysRemaining !== null && report.tls.daysRemaining <= 21
                  ? "Valid (Segera Kedaluwarsa)"
                  : "Valid & Tepercaya";

  const tlsBadgeClass =
    !report.isHttps ||
    report.tls.isExpired ||
    report.tls.authorized === false ||
    isLegacyTlsProtocol
      ? "border-rose-500/55 bg-rose-950/70 text-rose-200"
      : Boolean(report.tls.error) ||
          isWeakTlsCipher ||
          (report.tls.daysRemaining !== null && report.tls.daysRemaining <= 21)
        ? "border-amber-500/55 bg-amber-950/70 text-amber-200"
        : "border-emerald-500/50 bg-emerald-950/70 text-emerald-200";

  const htmlIssueCount = htmlAudit
    ? htmlAudit.mixedContentUrls.length +
      htmlAudit.insecureFormActions.length +
      htmlAudit.externalScriptsWithoutSri.length +
      unsafeBlankLinks.length +
      (htmlAudit.metaGenerator ? 1 : 0)
    : 0;

  const passHeadersCount = report.headers.filter((h) => h.status === "pass").length;
  const criticalOrHighCount = findingCounts.Critical + findingCounts.High;

  function mapCategoryToSectionId(categoryId: string): string {
    if (categoryId === "tls" || categoryId === "email_auth") return "ssl-tls-dns";
    if (categoryId === "headers" || categoryId === "cookies_cors") {
      return "headers-cookie-cors";
    }
    if (categoryId === "html") return "html-eksposur";
    return "temuan-perbaikan";
  }

  function mapOwaspPillarToSectionId(pillarId: string): string | null {
    if (pillarId === "a02_crypto") return "ssl-tls-dns";
    if (pillarId === "a05_misconfig" || pillarId === "asvs_v3_session") {
      return "headers-cookie-cors";
    }
    if (pillarId === "a08_integrity") return "html-eksposur";
    return null;
  }

  const websiteSections: ScanResultSectionItem[] = [
    {
      id: "ringkasan-kesehatan",
      tag: "SKOR KATEGORI",
      title: "Ringkasan Kesehatan Web",
      subtitle: "Skor 5 kategori keamanan web dan ringkasan cepat (klik kartu untuk buka detail)",
      badge: `Grade ${report.grade} (${report.securityScore}/100)`,
      tone:
        report.grade === "A" || report.grade === "B"
          ? "safe"
          : report.grade === "C"
            ? "warn"
            : "danger",
      content: (
        <div className="space-y-4">
          {categoryScores.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {categoryScores.map((cat) => {
                const barColor =
                  cat.status === "pass"
                    ? "bg-emerald-400"
                    : cat.status === "warn"
                      ? "bg-amber-400"
                      : "bg-rose-400";
                const targetSectionId = mapCategoryToSectionId(cat.id);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveSectionId(targetSectionId)}
                    className="group min-h-14 rounded-xl border border-slate-800 bg-[#060b16] p-3.5 text-left text-xs transition hover:border-teal-400/70"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-300 group-hover:text-white">
                        {cat.label}
                      </span>
                      <span className="font-mono-data tabular-nums font-bold text-white">
                        {cat.score}
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full ${barColor}`}
                        style={{ width: `${cat.score}%` }}
                      />
                    </div>
                    <p className="font-mono-data mt-2 text-[10px] font-semibold text-slate-400 group-hover:text-teal-300">
                      Buka detail &rarr;
                    </p>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="rounded-xl border border-slate-800 bg-[#060b16] p-4 text-xs text-slate-400">
              Skor per kategori belum tersedia untuk hasil pemindaian ini.
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-800 bg-[#060b16] p-3.5 text-xs">
              <p className="font-mono-data text-[10px] font-bold text-slate-400 uppercase">
                Status Enkripsi TLS
              </p>
              <p className="mt-1 font-bold text-white">{tlsValidLabel}</p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#060b16] p-3.5 text-xs">
              <p className="font-mono-data text-[10px] font-bold text-slate-400 uppercase">
                Security Headers Patuh
              </p>
              <p className="font-mono-data tabular-nums mt-1 font-bold text-white">
                {passHeadersCount} / {report.headers.length} header aman
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#060b16] p-3.5 text-xs">
              <p className="font-mono-data text-[10px] font-bold text-slate-400 uppercase">
                Temuan Risiko Terdeteksi
              </p>
              <p className="font-mono-data tabular-nums mt-1 font-bold text-white">
                {findingsList.length} temuan ({criticalOrHighCount} Critical/High)
              </p>
            </div>
          </div>

          {owaspCompliance ? (
            <div className="rounded-xl border border-slate-800 bg-[#060b16] p-3.5 text-xs leading-relaxed text-slate-300">
              <span className="font-mono-data font-bold text-teal-300 uppercase">
                Cakupan Pasif OWASP:
              </span>{" "}
              {owaspCompliance.scopeDisclaimer}
            </div>
          ) : null}
        </div>
      ),
    },
    ...(owaspCompliance
      ? [
          {
            id: "kepatuhan-owasp",
            tag: "OWASP / ASVS",
            title: "Kepatuhan Standar OWASP",
            subtitle:
              "Pemetaan hasil pasif ke OWASP Top 10:2021, ASVS v4.0.3, WSTG, NIST SP 800-52 & batas cakupan",
            badge: `${owaspCompliance.overallPercent}% patuh`,
            tone:
              owaspCompliance.overallPercent >= 80
                ? ("safe" as const)
                : owaspCompliance.overallPercent >= 50
                  ? ("warn" as const)
                  : ("danger" as const),
            content: (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-1.5">
                  {owaspCompliance.standardsReferenced.map((std) => (
                    <span
                      key={std}
                      className="font-mono-data rounded border border-slate-700 bg-[#060b16] px-2.5 py-1 text-[10px] font-bold text-slate-200"
                    >
                      {std}
                    </span>
                  ))}
                </div>

                <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {owaspCompliance.pillars.map((pillar) => {
                    const isScannerControl = pillar.id === "a10_ssrf_guard";
                    const targetSection = mapOwaspPillarToSectionId(pillar.id);
                    const statusBadge = isScannerControl
                      ? "bg-sky-950 text-sky-300"
                      : pillar.status === "pass"
                        ? "bg-emerald-950 text-emerald-300"
                        : pillar.status === "warn"
                          ? "bg-amber-950 text-amber-300"
                          : "bg-rose-950 text-rose-300";
                    const barColor = isScannerControl
                      ? "bg-sky-400"
                      : pillar.status === "pass"
                        ? "bg-emerald-400"
                        : pillar.status === "warn"
                          ? "bg-amber-400"
                          : "bg-rose-400";

                    const cardBody = (
                      <>
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono-data text-[10px] font-bold text-teal-300 uppercase">
                              {pillar.code}
                            </span>
                            <span
                              className={`font-mono-data tabular-nums rounded px-2 py-0.5 text-[10px] font-bold ${statusBadge}`}
                            >
                              {isScannerControl
                                ? "Kontrol Scanner Aktif"
                                : `${pillar.passed}/${pillar.total} (${pillar.percent}%)`}
                            </span>
                          </div>
                          <h4 className="mt-1 text-sm font-bold text-white">
                            {pillar.title}
                          </h4>
                          <p className="font-mono-data mt-0.5 text-[10px] text-slate-400">
                            {pillar.standardRef}
                          </p>
                          <p className="mt-2 leading-relaxed text-slate-300">
                            {pillar.summary}
                          </p>
                        </div>

                        <div className="mt-3 space-y-1.5">
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                            <div
                              className={`h-full rounded-full ${barColor}`}
                              style={{ width: `${Math.max(4, pillar.percent)}%` }}
                            />
                          </div>
                          {targetSection ? (
                            <p className="font-mono-data text-[10px] font-semibold text-teal-400">
                              Lihat detail &rarr;
                            </p>
                          ) : null}
                        </div>
                      </>
                    );

                    if (targetSection) {
                      return (
                        <button
                          key={pillar.id}
                          type="button"
                          onClick={() => setActiveSectionId(targetSection)}
                          className="flex min-h-11 flex-col justify-between rounded-xl border border-slate-800 bg-[#060b16] p-4 text-left text-xs transition hover:border-teal-500/60 hover:bg-slate-900/80 focus-visible:outline-2 focus-visible:outline-teal-400"
                        >
                          {cardBody}
                        </button>
                      );
                    }

                    return (
                      <div
                        key={pillar.id}
                        className="flex flex-col justify-between rounded-xl border border-sky-500/30 bg-[#060b16] p-4 text-xs"
                      >
                        {cardBody}
                      </div>
                    );
                  })}
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/20 p-4 text-xs">
                    <p className="font-mono-data font-bold text-emerald-300 uppercase">
                      Termasuk Cakupan Audit Pasif Ini
                    </p>
                    <ul className="mt-2 list-disc space-y-1 pl-4 leading-relaxed text-slate-200">
                      {owaspCompliance.passiveScopeCovered.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-xl border border-amber-500/35 bg-amber-950/20 p-4 text-xs">
                    <p className="font-mono-data font-bold text-amber-300 uppercase">
                      Di Luar Cakupan Pasif (Perlu Pentest Aktif Berizin / HITL)
                    </p>
                    <ul className="mt-2 list-disc space-y-1 pl-4 leading-relaxed text-slate-200">
                      {owaspCompliance.passiveScopeOutOfScope.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            ),
          },
        ]
      : []),
    {
      id: "ssl-tls-dns",
      tag: "ENKRIPSI & DNS",
      title: "SSL/TLS, HTTPS & DNS",
      subtitle: "Sertifikat SSL/TLS, penegakan port 80 ke HTTPS, SPF, DMARC & CAA",
      badge: tlsValidLabel,
      tone:
        !report.isHttps || report.tls.isExpired || report.tls.authorized === false
          ? "danger"
          : report.tls.daysRemaining !== null && report.tls.daysRemaining <= 21
            ? "warn"
            : "safe",
      content: (
        <div className="space-y-4">
          {/* SSL/TLS & HTTP->HTTPS Enforcement Inspector */}
          <div className="rounded-xl border border-slate-800 bg-[#060b16] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-mono-data text-xs font-bold text-teal-300 uppercase">
                Inspektor SSL / TLS &amp; Penegakan HTTPS
              </p>
              <div className="flex flex-wrap gap-1.5">
                <span
                  className={`font-mono-data rounded-md border px-2.5 py-0.5 text-[11px] font-bold ${tlsBadgeClass}`}
                >
                  {tlsValidLabel}
                </span>
                {tlsCipherAudit && tlsCipherAudit.strength !== "unknown" ? (
                  <span
                    className={`font-mono-data rounded-md border px-2.5 py-0.5 text-[11px] font-bold ${
                      tlsCipherAudit.strength === "strong"
                        ? "border-emerald-500/45 bg-emerald-950/60 text-emerald-200"
                        : "border-amber-500/50 bg-amber-950/60 text-amber-200"
                    }`}
                  >
                    {tlsCipherAudit.strength === "strong"
                      ? "Cipher AEAD + PFS Kuat"
                      : "Cipher Lemah (NIST SP 800-52)"}
                  </span>
                ) : null}
                {httpToHttps && httpToHttps.checked ? (
                  <span
                    className={`font-mono-data rounded-md border px-2.5 py-0.5 text-[11px] font-bold ${
                      httpToHttps.status === "enforced" || httpToHttps.status === "unreachable"
                        ? "border-emerald-500/45 bg-emerald-950/60 text-emerald-200"
                        : "border-amber-500/50 bg-amber-950/60 text-amber-200"
                    }`}
                  >
                    {httpToHttps.status === "enforced"
                      ? `Port 80 -> HTTPS (${httpToHttps.httpStatus})`
                      : httpToHttps.status === "unreachable"
                        ? "Port 80 Tertutup"
                        : `Port 80 Tidak Redirect (${httpToHttps.httpStatus ?? "-"})`}
                  </span>
                ) : null}
              </div>
            </div>

            {report.tls.inspected && !report.tls.error ? (
              <>
                <dl className="font-mono-data mt-3 grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <dt className="text-slate-400">Protokol &amp; Cipher</dt>
                    <dd
                      className="mt-0.5 truncate font-bold text-white"
                      title={
                        report.tls.cipherName
                          ? `${report.tls.protocol ?? "-"} (${report.tls.cipherName})`
                          : (report.tls.protocol ?? "-")
                      }
                    >
                      {report.tls.protocol ?? "-"}
                      {report.tls.cipherName ? ` | ${report.tls.cipherName}` : ""}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">Subject CN</dt>
                    <dd
                      className="mt-0.5 truncate font-bold text-white"
                      title={report.tls.subjectCn ?? "-"}
                    >
                      {report.tls.subjectCn ?? "-"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">Penerbit (Issuer)</dt>
                    <dd
                      className="mt-0.5 truncate font-bold text-white"
                      title={report.tls.issuer ?? "-"}
                    >
                      {report.tls.issuer ?? "-"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">Berlaku Sejak</dt>
                    <dd className="mt-0.5 font-bold text-white">
                      {report.tls.validFrom
                        ? new Date(report.tls.validFrom).toLocaleDateString("id-ID", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })
                        : "-"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">Kedaluwarsa</dt>
                    <dd className="mt-0.5 font-bold text-white">
                      {report.tls.validTo
                        ? new Date(report.tls.validTo).toLocaleDateString("id-ID", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })
                        : "-"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">Sisa Masa Aktif</dt>
                    <dd
                      className={`tabular-nums mt-0.5 font-bold ${
                        report.tls.isExpired
                          ? "text-rose-300"
                          : report.tls.daysRemaining !== null && report.tls.daysRemaining <= 21
                            ? "text-amber-300"
                            : "text-emerald-300"
                      }`}
                    >
                      {report.tls.daysRemaining !== null ? `${report.tls.daysRemaining} hari` : "-"}
                    </dd>
                  </div>
                </dl>

                {report.tls.subjectAltNames && report.tls.subjectAltNames.length > 0 ? (
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-800/70 pt-2.5 text-[11px]">
                    <span className="font-mono-data font-semibold text-slate-400">SAN:</span>
                    {report.tls.subjectAltNames.slice(0, 6).map((san) => (
                      <span
                        key={san}
                        className="font-mono-data rounded border border-slate-700 bg-[#0b1220] px-2 py-0.5 text-slate-200"
                      >
                        {san}
                      </span>
                    ))}
                  </div>
                ) : null}
              </>
            ) : (
              <p className="mt-2 text-xs text-amber-300">
                {report.tls.error ??
                  "Target diakses melalui HTTP tanpa enkripsi TLS. Aktifkan HTTPS untuk melindungi pengguna."}
              </p>
            )}

            {tlsCipherAudit && tlsCipherAudit.strength === "weak" ? (
              <p className="mt-2.5 rounded-lg border border-amber-500/40 bg-amber-950/35 px-3 py-2 text-[11px] text-amber-200">
                <strong>Catatan NIST SP 800-52 / OWASP ASVS V9.1.2:</strong>{" "}
                {tlsCipherAudit.warnings.join(" ")}
              </p>
            ) : null}

            {httpToHttps && httpToHttps.checked ? (
              <p className="mt-2.5 border-t border-slate-800/80 pt-2 text-[11px] text-slate-400">
                {httpToHttps.note}
              </p>
            ) : null}
          </div>

          {/* Domain DNS Security Posture (SPF, DMARC & CAA) */}
          {emailAuth?.domainChecked ? (
            <div className="rounded-xl border border-slate-800 bg-[#060b16] p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono-data font-bold text-teal-300 uppercase">
                  Postur DNS Anti-Spoofing &amp; Otorisasi CA ({emailAuth.domainChecked})
                </p>
                <span className="font-mono-data text-[10px] text-slate-400 uppercase">
                  Passive DNS TXT &amp; CAA Audit
                </span>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-slate-800/80 bg-[#0b1220]/80 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-data font-bold text-white">SPF Record</span>
                    <span
                      className={`font-mono-data rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                        emailAuth.spf.status === "pass"
                          ? "bg-emerald-950 text-emerald-300"
                          : emailAuth.spf.status === "fail"
                            ? "bg-rose-950 text-rose-300"
                            : "bg-amber-950 text-amber-300"
                      }`}
                    >
                      {emailAuth.spf.present ? emailAuth.spf.status.toUpperCase() : "BELUM ADA"}
                    </span>
                  </div>
                  {emailAuth.spf.record ? (
                    <p className="font-mono-data mt-1.5 break-all rounded bg-slate-900/90 px-2 py-1 text-[10px] text-slate-300">
                      {emailAuth.spf.record}
                    </p>
                  ) : null}
                  <p className="mt-1.5 text-slate-400">{emailAuth.spf.note}</p>
                </div>

                <div className="rounded-lg border border-slate-800/80 bg-[#0b1220]/80 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-data font-bold text-white">DMARC Policy</span>
                    <span
                      className={`font-mono-data rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                        emailAuth.dmarc.status === "pass"
                          ? "bg-emerald-950 text-emerald-300"
                          : "bg-amber-950 text-amber-300"
                      }`}
                    >
                      {emailAuth.dmarc.policy
                        ? `p=${emailAuth.dmarc.policy}`
                        : "BELUM ADA"}
                    </span>
                  </div>
                  {emailAuth.dmarc.record ? (
                    <p className="font-mono-data mt-1.5 break-all rounded bg-slate-900/90 px-2 py-1 text-[10px] text-slate-300">
                      {emailAuth.dmarc.record}
                    </p>
                  ) : null}
                  <p className="mt-1.5 text-slate-400">{emailAuth.dmarc.note}</p>
                </div>

                <div className="rounded-lg border border-slate-800/80 bg-[#0b1220]/80 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-data font-bold text-white">DNS CAA Record</span>
                    <span
                      className={`font-mono-data rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                        caaAudit?.present
                          ? "bg-emerald-950 text-emerald-300"
                          : "bg-slate-800 text-slate-300"
                      }`}
                    >
                      {caaAudit?.present ? "AKTIF" : "BELUM ADA"}
                    </span>
                  </div>
                  {caaAudit && caaAudit.issuers.length > 0 ? (
                    <p className="font-mono-data mt-1.5 break-all rounded bg-slate-900/90 px-2 py-1 text-[10px] text-slate-300">
                      {caaAudit.issuers.join(", ")}
                    </p>
                  ) : null}
                  <p className="mt-1.5 text-slate-400">
                    {caaAudit?.note ?? "Catatan DNS CAA belum diperiksa."}
                  </p>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ),
    },
    {
      id: "headers-cookie-cors",
      tag: "HEADER & SESI",
      title: "HTTP Headers, Cookie & CORS",
      subtitle: "6 HTTP Security Headers, keamanan cookie, CORS, COOP/CORP/COEP & cache",
      badge: `${passHeadersCount}/${report.headers.length} aman`,
      tone:
        passHeadersCount === report.headers.length && corsAudit?.status === "pass"
          ? "safe"
          : corsAudit?.status === "fail" || passHeadersCount <= 2
            ? "danger"
            : "warn",
      content: (
        <div className="space-y-4">
          {/* HTTP Security Headers Analyzer */}
          <div className="space-y-2.5">
            <p className="font-mono-data text-xs font-bold tracking-wider text-slate-300 uppercase">
              Analisis 6 HTTP Security Headers
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {report.headers.map((header) => (
                <div
                  key={header.header}
                  className="min-w-0 rounded-xl border border-slate-800 bg-[#060b16] p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-data truncate font-bold text-white">
                      {header.header}
                    </span>
                    <span
                      className={`font-mono-data shrink-0 rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                        header.status === "pass"
                          ? "bg-emerald-950 text-emerald-300"
                          : header.status === "warn"
                            ? "bg-amber-950 text-amber-300"
                            : "bg-rose-950 text-rose-300"
                      }`}
                    >
                      {header.status === "pass"
                        ? "AMAN"
                        : header.status === "warn"
                          ? "LEMAH"
                          : "TIDAK ADA"}
                    </span>
                  </div>
                  {header.present && header.value ? (
                    <p className="font-mono-data mt-1.5 break-all rounded bg-slate-900/90 px-2 py-1 text-[11px] text-slate-300">
                      {header.value}
                    </p>
                  ) : null}
                  <p className="mt-1.5 leading-relaxed text-slate-400">
                    {header.qualityNote ?? header.recommendation}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* OWASP CSP Directive Depth & Deprecated Headers */}
          {cspDirectiveAudit?.present &&
          cspDirectiveAudit.missingHardeningDirectives.length > 0 ? (
            <div className="rounded-xl border border-amber-500/35 bg-amber-950/25 p-3.5 text-xs text-amber-100">
              <p className="font-mono-data text-[11px] font-bold text-amber-300 uppercase">
                Pengerasan Direktif CSP (OWASP ASVS V14.4.3)
              </p>
              <p className="mt-1 leading-relaxed">{cspDirectiveAudit.note}</p>
            </div>
          ) : null}

          {deprecatedHeaders.length > 0 ? (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3.5 text-xs text-amber-100">
              <p className="font-mono-data text-[11px] font-bold text-amber-300 uppercase">
                Header Keamanan Usang / Tidak Disarankan OWASP OSHP ({deprecatedHeaders.length})
              </p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 leading-relaxed">
                {deprecatedHeaders.map((dep) => (
                  <li key={`${dep.header}-${dep.value}`}>
                    <code className="font-mono-data font-bold">
                      {dep.header}: {dep.value}
                    </code>{" "}
                    ({dep.recommendation})
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* Cookie Security & CORS Configuration Auditor */}
          {corsAudit ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-800 bg-[#060b16] p-4 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-mono-data font-bold text-teal-300 uppercase">
                    Audit Keamanan Cookie ({cookieAudit.length})
                  </p>
                  <span
                    className={`font-mono-data rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                      cookieAudit.some((c) => c.status === "fail")
                        ? "bg-rose-950 text-rose-300"
                        : cookieAudit.some((c) => c.status === "warn") ||
                            cookiePrefixFindings.length > 0
                          ? "bg-amber-950 text-amber-300"
                          : "bg-emerald-950 text-emerald-300"
                    }`}
                  >
                    {cookieAudit.length === 0
                      ? "TIDAK ADA COOKIE"
                      : cookieAudit.every((c) => c.status === "pass") &&
                          cookiePrefixFindings.length === 0
                        ? "AMAN"
                        : "PERLU PENGERASAN"}
                  </span>
                </div>
                {cookieAudit.length === 0 ? (
                  <p className="mt-2 text-slate-400">
                    Respons utama tidak mengirimkan header Set-Cookie.
                  </p>
                ) : (
                  <div className="mt-2 space-y-2">
                    <ul className="space-y-2">
                      {cookieAudit.slice(0, 5).map((cookie, idx) => (
                        <li
                          key={`${cookie.name}-${idx}`}
                          className="rounded-lg border border-slate-800/80 bg-[#0b1220]/80 p-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="font-mono-data font-bold text-white">
                              {cookie.name}
                            </span>
                            <span className="font-mono-data text-[10px] text-slate-400">
                              Secure:{cookie.secure ? "Ya" : "Tidak"} | HttpOnly:
                              {cookie.httpOnly ? "Ya" : "Tidak"} | SameSite:{cookie.sameSite ?? "-"}
                            </span>
                          </div>
                          {cookie.issues.length > 0 ? (
                            <p className="mt-1 text-[11px] text-amber-300">
                              {cookie.issues.join(" ")}
                            </p>
                          ) : (
                            <p className="mt-1 text-[11px] text-emerald-300">
                              Seluruh atribut keamanan cookie aktif.
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>

                    {cookiePrefixFindings.length > 0 ? (
                      <div className="rounded-lg border border-amber-500/35 bg-amber-950/25 p-2.5 text-[11px] text-amber-100">
                        <p className="font-mono-data text-[10px] font-bold text-amber-300 uppercase">
                          Audit Prefix &amp; Scope Cookie Sesi (OWASP ASVS V3.4.4 / V3.4.5)
                        </p>
                        <ul className="mt-1 list-disc space-y-1 pl-4">
                          {cookiePrefixFindings.map((item) => (
                            <li key={item.cookieName}>
                              <span className="font-mono-data font-bold">{item.cookieName}:</span>{" "}
                              {item.issues.join(" ")}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-800 bg-[#060b16] p-4 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-mono-data font-bold text-sky-300 uppercase">
                    Audit Kebijakan CORS
                  </p>
                  <span
                    className={`font-mono-data rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                      corsAudit.status === "fail"
                        ? "bg-rose-950 text-rose-300"
                        : corsAudit.status === "warn"
                          ? "bg-amber-950 text-amber-300"
                          : "bg-emerald-950 text-emerald-300"
                    }`}
                  >
                    {corsAudit.status === "pass"
                      ? "AMAN"
                      : corsAudit.status === "warn"
                        ? "TERBUKA"
                        : "BERBAHAYA"}
                  </span>
                </div>
                <p className="mt-2 leading-relaxed text-slate-300">{corsAudit.note}</p>
                <p className="font-mono-data mt-2 text-[11px] text-slate-400">
                  Allow-Origin: {corsAudit.allowOrigin ?? "(Same-Origin default)"} | Credentials:{" "}
                  {corsAudit.allowCredentials ? "true" : "false"}
                  {corsAudit.reflectedOriginTested
                    ? ` | Uji Reflected/Null Origin: ${
                        corsAudit.reflectedArbitraryOrigin
                          ? "TERPANTUL"
                          : corsAudit.allowsNullOrigin
                            ? "Origin: null DIIZINKAN"
                            : "Aman"
                      }`
                    : ""}
                  {corsAudit.allowOrigin && corsAudit.allowOrigin !== "*"
                    ? ` | Vary: Origin: ${corsAudit.varyOrigin ? "Aktif" : "Belum disetel"}`
                    : ""}
                </p>
              </div>
            </div>
          ) : null}

          {/* Modern Browser Isolation (COOP/CORP/COEP) & Sensitive Cache Audit */}
          {browserIsolation ? (
            <div className="rounded-xl border border-slate-800 bg-[#060b16] p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono-data font-bold text-sky-300 uppercase">
                  Isolasi Browser Modern (COOP / CORP / COEP) &amp; Cache-Control
                </p>
                <span
                  className={`font-mono-data rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                    browserIsolation.sensitiveCacheWarning
                      ? "bg-amber-950 text-amber-300"
                      : browserIsolation.isolationScore >= 75
                        ? "bg-emerald-950 text-emerald-300"
                        : "bg-slate-800 text-slate-300"
                  }`}
                >
                  {browserIsolation.sensitiveCacheWarning
                    ? "CACHE COOKIE BERISIKO"
                    : `ISOLASI ${browserIsolation.isolationScore}%`}
                </span>
              </div>
              <div className="font-mono-data mt-2.5 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-slate-800/80 bg-[#0b1220]/80 p-2.5">
                  <p className="text-[10px] text-slate-400">COOP</p>
                  <p className="mt-0.5 truncate font-bold text-white">
                    {browserIsolation.coop ?? "Belum diatur"}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-800/80 bg-[#0b1220]/80 p-2.5">
                  <p className="text-[10px] text-slate-400">CORP</p>
                  <p className="mt-0.5 truncate font-bold text-white">
                    {browserIsolation.corp ?? "Belum diatur"}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-800/80 bg-[#0b1220]/80 p-2.5">
                  <p className="text-[10px] text-slate-400">COEP</p>
                  <p className="mt-0.5 truncate font-bold text-white">
                    {browserIsolation.coep ?? "Belum diatur"}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-800/80 bg-[#0b1220]/80 p-2.5">
                  <p className="text-[10px] text-slate-400">Cache-Control</p>
                  <p
                    className={`mt-0.5 truncate font-bold ${
                      browserIsolation.sensitiveCacheWarning ? "text-amber-300" : "text-white"
                    }`}
                    title={browserIsolation.cacheControl ?? "Tidak diatur"}
                  >
                    {browserIsolation.cacheControl ?? "Tidak diatur"}
                  </p>
                </div>
              </div>
              <p className="mt-2 text-slate-400">{browserIsolation.note}</p>
            </div>
          ) : null}
        </div>
      ),
    },
    {
      id: "html-eksposur",
      tag: "KONTEN & PUBLIK",
      title: "Audit HTML & Eksposur",
      subtitle: "Mixed Content, Form HTTP, SRI, tabnabbing, deteksi server, robots & security.txt",
      badge: htmlIssueCount === 0 ? "HTML Bersih" : `${htmlIssueCount} catatan`,
      tone:
        htmlAudit &&
        (htmlAudit.mixedContentUrls.length > 0 || htmlAudit.insecureFormActions.length > 0)
          ? "danger"
          : htmlIssueCount > 0
            ? "warn"
            : "safe",
      content: (
        <div className="space-y-4">
          {/* Passive HTML Security & Mixed-Content Auditor */}
          {htmlAudit ? (
            <div className="rounded-xl border border-slate-800 bg-[#060b16] p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono-data font-bold text-teal-300 uppercase">
                  Audit HTML Pasif (Mixed Content, Form HTTP, SRI &amp; Generator)
                </p>
                <span
                  className={`font-mono-data rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                    htmlAudit.mixedContentUrls.length > 0 ||
                    htmlAudit.insecureFormActions.length > 0
                      ? "bg-rose-950 text-rose-300"
                      : htmlIssueCount > 0
                        ? "bg-amber-950 text-amber-300"
                        : "bg-emerald-950 text-emerald-300"
                  }`}
                >
                  {!htmlAudit.inspected
                    ? "NON-HTML"
                    : htmlIssueCount === 0
                      ? "BERSIH"
                      : `${htmlIssueCount} CATATAN`}
                </span>
              </div>

              {!htmlAudit.inspected ? (
                <p className="mt-2 text-slate-400">
                  Respons bukan dokumen HTML standar sehingga inspeksi tag dilewati.
                </p>
              ) : (
                <>
                  <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                    <div className="rounded-lg border border-slate-800/80 bg-[#0b1220]/80 p-3">
                      <p className="text-[11px] font-semibold text-slate-400">
                        Mixed Content (HTTP)
                      </p>
                      <p
                        className={`font-mono-data tabular-nums mt-1 text-sm font-bold ${
                          htmlAudit.mixedContentUrls.length > 0
                            ? "text-rose-300"
                            : "text-emerald-300"
                        }`}
                      >
                        {htmlAudit.mixedContentUrls.length} aset
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-800/80 bg-[#0b1220]/80 p-3">
                      <p className="text-[11px] font-semibold text-slate-400">Form Action HTTP</p>
                      <p
                        className={`font-mono-data tabular-nums mt-1 text-sm font-bold ${
                          htmlAudit.insecureFormActions.length > 0
                            ? "text-rose-300"
                            : "text-emerald-300"
                        }`}
                      >
                        {htmlAudit.insecureFormActions.length} formulir
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-800/80 bg-[#0b1220]/80 p-3">
                      <p className="text-[11px] font-semibold text-slate-400">Skrip Tanpa SRI</p>
                      <p
                        className={`font-mono-data tabular-nums mt-1 text-sm font-bold ${
                          htmlAudit.externalScriptsWithoutSri.length > 0
                            ? "text-amber-300"
                            : "text-emerald-300"
                        }`}
                      >
                        {htmlAudit.externalScriptsWithoutSri.length} skrip
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-800/80 bg-[#0b1220]/80 p-3">
                      <p className="text-[11px] font-semibold text-slate-400">
                        Tabnabbing (_blank)
                      </p>
                      <p
                        className={`font-mono-data tabular-nums mt-1 text-sm font-bold ${
                          unsafeBlankLinks.length > 0 ? "text-amber-300" : "text-emerald-300"
                        }`}
                      >
                        {unsafeBlankLinks.length} tautan
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-800/80 bg-[#0b1220]/80 p-3">
                      <p className="text-[11px] font-semibold text-slate-400">Meta Generator</p>
                      <p
                        className={`font-mono-data mt-1 truncate text-xs font-bold ${
                          htmlAudit.metaGenerator ? "text-amber-300" : "text-emerald-300"
                        }`}
                        title={htmlAudit.metaGenerator ?? "Tidak terekspos"}
                      >
                        {htmlAudit.metaGenerator ?? "Tidak terekspos"}
                      </p>
                    </div>
                  </div>

                  {htmlAudit.mixedContentUrls.length > 0 ||
                  htmlAudit.insecureFormActions.length > 0 ||
                  htmlAudit.externalScriptsWithoutSri.length > 0 ||
                  unsafeBlankLinks.length > 0 ? (
                    <div className="mt-2.5 space-y-1 rounded-lg border border-slate-800/80 bg-[#0b1220]/70 p-2.5 text-[11px] text-slate-300">
                      {htmlAudit.mixedContentUrls.length > 0 ? (
                        <p className="font-mono-data break-all">
                          <span className="text-rose-300">Mixed HTTP:</span>{" "}
                          {htmlAudit.mixedContentUrls.slice(0, 3).join(", ")}
                        </p>
                      ) : null}
                      {htmlAudit.insecureFormActions.length > 0 ? (
                        <p className="font-mono-data break-all">
                          <span className="text-rose-300">Form HTTP:</span>{" "}
                          {htmlAudit.insecureFormActions.slice(0, 3).join(", ")}
                        </p>
                      ) : null}
                      {htmlAudit.externalScriptsWithoutSri.length > 0 ? (
                        <p className="font-mono-data break-all">
                          <span className="text-amber-300">Tanpa SRI:</span>{" "}
                          {htmlAudit.externalScriptsWithoutSri.slice(0, 3).join(", ")}
                        </p>
                      ) : null}
                      {unsafeBlankLinks.length > 0 ? (
                        <p className="font-mono-data break-all">
                          <span className="text-amber-300">Tanpa noopener:</span>{" "}
                          {unsafeBlankLinks.slice(0, 3).join(", ")}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </>
              )}
            </div>
          ) : null}

          {/* Technology & Public Exposure Check */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-800 bg-[#060b16] p-3.5 text-xs">
              <p className="font-mono-data font-bold text-sky-300 uppercase">
                Deteksi Teknologi &amp; Server
              </p>
              {(report.detectedTechnologies ?? []).length > 0 ? (
                <ul className="mt-2 space-y-1.5">
                  {(report.detectedTechnologies ?? []).map((tech) => (
                    <li key={`${tech.sourceHeader}-${tech.rawValue}`} className="text-slate-200">
                      <span className="font-mono-data text-[11px] text-slate-400">
                        {tech.sourceHeader}:
                      </span>{" "}
                      <strong className="break-all">{tech.rawValue}</strong>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-emerald-300">
                  Header identitas server disembunyikan dengan baik (tidak ada kebocoran
                  Server/X-Powered-By).
                </p>
              )}
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#060b16] p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <p className="font-mono-data font-bold text-teal-300 uppercase">robots.txt</p>
                <span
                  className={`font-mono-data rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                    report.publicFiles?.robotsTxt.found
                      ? "bg-sky-950 text-sky-300"
                      : "bg-slate-800 text-slate-400"
                  }`}
                >
                  {report.publicFiles?.robotsTxt.found ? "ADA" : "TIDAK ADA"}
                </span>
              </div>
              <p className="mt-1.5 text-slate-300">
                {report.publicFiles?.robotsTxt.summary ?? "-"}
              </p>
              {report.publicFiles?.robotsTxt.preview ? (
                <pre className="font-mono-data mt-2 max-h-24 overflow-auto rounded bg-slate-900/90 p-2 text-[10px] text-slate-300">
                  {report.publicFiles.robotsTxt.preview}
                </pre>
              ) : null}
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#060b16] p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <p className="font-mono-data font-bold text-teal-300 uppercase">security.txt</p>
                <span
                  className={`font-mono-data rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                    report.publicFiles?.securityTxt.found
                      ? "bg-emerald-950 text-emerald-300"
                      : "bg-slate-800 text-slate-400"
                  }`}
                >
                  {report.publicFiles?.securityTxt.found ? "ADA" : "BELUM ADA"}
                </span>
              </div>
              <p className="mt-1.5 text-slate-300">
                {report.publicFiles?.securityTxt.summary ?? "-"}
              </p>
              {report.publicFiles?.securityTxt.preview ? (
                <pre className="font-mono-data mt-2 max-h-24 overflow-auto rounded bg-slate-900/90 p-2 text-[10px] text-slate-300">
                  {report.publicFiles.securityTxt.preview}
                </pre>
              ) : null}
            </div>
          </div>
        </div>
      ),
    },
    {
      id: "temuan-perbaikan",
      tag: "TEMUAN & FIX",
      title: "Temuan Risiko & Perbaikan",
      subtitle: "Kartu temuan filterable per tingkat risiko dan konfigurasi Nginx/Apache/Next.js",
      badge: `${findingsList.length} temuan`,
      tone:
        criticalOrHighCount > 0
          ? "danger"
          : findingsList.length > 0
            ? "warn"
            : "safe",
      content: (
        <div className="space-y-5">
          {/* Grouped Vulnerability Findings Cards */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-mono-data text-[11px] font-bold tracking-[0.16em] text-slate-400 uppercase">
                  Temuan Berdasarkan Tingkat Risiko
                </p>
                <div className="mt-0.5 flex flex-wrap items-center gap-2">
                  <h4 className="text-base font-bold text-white">
                    Kartu Temuan Teknis ({filteredFindings.length})
                  </h4>
                  {findingsList.length > 0 ? (
                    <span className="font-mono-data tabular-nums rounded-md border border-teal-500/40 bg-teal-950/50 px-2 py-0.5 text-[11px] font-semibold text-teal-200">
                      Ditinjau: {checkedFindingIds.length}/{findingsList.length}
                    </span>
                  ) : null}
                </div>
              </div>

              <div
                className="no-print flex flex-wrap gap-1.5"
                role="group"
                aria-label="Filter tingkat risiko temuan"
              >
                <button
                  type="button"
                  onClick={() => setRiskFilter("ALL")}
                  className={`font-mono-data min-h-11 rounded-lg border px-3 text-xs font-bold transition ${
                    riskFilter === "ALL"
                      ? "border-teal-400 bg-teal-500/20 text-teal-200"
                      : "border-slate-700 bg-[#060b16] text-slate-300 hover:border-slate-500"
                  }`}
                >
                  Semua ({findingsList.length})
                </button>
                {(["Critical", "High", "Medium", "Low", "Info"] as const).map((level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setRiskFilter(level)}
                    className={`font-mono-data min-h-11 rounded-lg border px-3 text-xs font-bold transition ${
                      riskFilter === level
                        ? RISK_STYLES[level]
                        : "border-slate-800 bg-[#060b16] text-slate-400 hover:border-slate-600 hover:text-slate-200"
                    }`}
                  >
                    {level} ({findingCounts[level]})
                  </button>
                ))}
              </div>
            </div>

            {filteredFindings.length === 0 ? (
              <p className="rounded-xl border border-slate-800 bg-[#060b16] p-4 text-xs text-slate-400">
                Tidak ada temuan pada tingkat risiko {riskFilter}.
              </p>
            ) : (
              <div className="grid gap-3 lg:grid-cols-2">
                {filteredFindings.map((finding) => {
                  const isChecked = checkedFindingIds.includes(finding.id);
                  return (
                    <article
                      key={finding.id}
                      className={`flex flex-col justify-between rounded-xl border p-4 transition ${
                        isChecked
                          ? "border-emerald-500/45 bg-emerald-950/20"
                          : "border-slate-800 bg-[#060b16]"
                      }`}
                    >
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h5
                            className={`text-sm font-bold ${
                              isChecked ? "text-emerald-200 line-through" : "text-white"
                            }`}
                          >
                            {finding.title}
                          </h5>
                          <span
                            className={`font-mono-data rounded-md border px-2.5 py-0.5 text-[11px] font-bold uppercase ${RISK_STYLES[finding.severity]}`}
                          >
                            {finding.severity}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                          {finding.summary}
                        </p>
                        {finding.owaspTop10 || finding.owaspAsvs || finding.cweId ? (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {finding.owaspTop10 ? (
                              <span className="font-mono-data rounded border border-teal-500/35 bg-teal-950/50 px-2 py-0.5 text-[10px] font-semibold text-teal-200">
                                {finding.owaspTop10}
                              </span>
                            ) : null}
                            {finding.owaspAsvs ? (
                              <span className="font-mono-data rounded border border-sky-500/35 bg-sky-950/50 px-2 py-0.5 text-[10px] font-semibold text-sky-200">
                                {finding.owaspAsvs}
                              </span>
                            ) : null}
                            {finding.cweId ? (
                              <span className="font-mono-data rounded border border-slate-700 bg-[#0b1220] px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                                {finding.cweId}
                              </span>
                            ) : null}
                            {finding.wstgId ? (
                              <span className="font-mono-data rounded border border-slate-700 bg-[#0b1220] px-2 py-0.5 text-[10px] font-semibold text-slate-400">
                                {finding.wstgId}
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                      </div>

                      <div className="mt-3 space-y-2">
                        <div className="space-y-1 rounded-lg border border-slate-800/90 bg-[#0b1220]/90 p-2.5 text-xs">
                          <p className="font-mono-data break-all text-slate-300">
                            <span className="text-slate-400">Bukti Teknis:</span>{" "}
                            {finding.evidence}
                          </p>
                          <p className="text-slate-400">{finding.technicalDetail}</p>
                          <p className="pt-1 text-teal-300">
                            <strong>Saran Perbaikan:</strong> {finding.remediation}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleFindingChecked(finding.id)}
                          aria-pressed={isChecked}
                          className={`no-print inline-flex min-h-11 w-full items-center justify-center rounded-lg border px-3 text-xs font-semibold transition ${
                            isChecked
                              ? "border-emerald-500/50 bg-emerald-950/60 text-emerald-200 hover:bg-emerald-950/80"
                              : "border-slate-700 bg-[#0b1220] text-slate-300 hover:border-teal-400 hover:text-white"
                          }`}
                        >
                          {isChecked ? "✓ Ditandai Sudah Ditinjau" : "Tandai Sudah Ditinjau"}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {report.fixSnippets ? (
            <RemediationSnippetsPanel snippets={report.fixSnippets} />
          ) : null}
        </div>
      ),
    },
  ];

  if (threatIntelReport) {
    websiteSections.push({
      id: "threat-intel-redirect",
      tag: "THREAT INTEL",
      title: "Reputasi & Jalur Redirect",
      subtitle: "Threat feeds, pelacakan hop redirect server-side, indikator & DNS/RDAP",
      badge: `${threatIntelReport.reputationStatus} (${threatIntelReport.riskScore}/100)`,
      tone:
        threatIntelReport.reputationStatus === "Berbahaya"
          ? "danger"
          : threatIntelReport.reputationStatus === "Mencurigakan"
            ? "warn"
            : "safe",
      content: (
        <ThreatIntelPanel
          report={threatIntelReport}
          onPivotIndicator={onPivotIndicator}
          nested
        />
      ),
    });
  }

  return (
    <section className="space-y-5">
      {/* Persistent Score & Overview Strip */}
      <div className="rounded-2xl border border-slate-800 bg-[#0b1220]/95 p-5 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="font-mono-data text-[11px] font-bold tracking-[0.16em] text-teal-400 uppercase">
              Website Vulnerability Scanner (Pasif &amp; Aman)
            </p>
            <h3 className="font-mono-data mt-1 break-all text-base font-bold text-white">
              {report.finalUrl}
            </h3>
            <p className="mt-1 text-xs text-slate-400">
              HTTP Status: <strong className="text-slate-200">{report.httpStatus ?? "-"}</strong> |{" "}
              Protokol:{" "}
              <strong className={report.isHttps ? "text-emerald-300" : "text-rose-300"}>
                {report.isHttps ? "HTTPS Terenkripsi" : "HTTP Tidak Terenkripsi"}
              </strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {typeof scoreDelta === "number" ? (
              <span
                className={`font-mono-data tabular-nums rounded-lg border px-2.5 py-1 text-xs font-bold ${
                  scoreDelta > 0
                    ? "border-emerald-500/50 bg-emerald-950/70 text-emerald-200"
                    : scoreDelta < 0
                      ? "border-rose-500/50 bg-rose-950/70 text-rose-200"
                      : "border-slate-700 bg-[#060b16] text-slate-300"
                }`}
              >
                {scoreDelta > 0
                  ? `+${scoreDelta} poin vs scan lalu`
                  : scoreDelta < 0
                    ? `${scoreDelta} poin vs scan lalu`
                    : "Skor sama dengan scan lalu"}
              </span>
            ) : null}

            <div
              className={`font-mono-data flex h-14 w-14 items-center justify-center rounded-xl border text-3xl font-black ${gradeTone}`}
              aria-label={`Grade keamanan ${report.grade}`}
            >
              {report.grade}
            </div>
            <div className="rounded-xl border border-slate-700 bg-[#060b16] px-3.5 py-2 text-right">
              <p className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                Skor Kesehatan
              </p>
              <p className="font-mono-data tabular-nums text-xl font-black text-white">
                {report.securityScore}/100
              </p>
            </div>
          </div>
        </div>
      </div>

      <ScanResultSectionSwitcher
        sections={websiteSections}
        ariaLabel="Kategori hasil scan Website Security"
        activeId={activeSectionId}
        onChange={setActiveSectionId}
        printAllSections
      />
    </section>
  );
}

export function BulkThreatBatchPanel({
  batch,
  selectedIndicator,
  onSelectReport,
}: {
  batch: BulkThreatBatchReport;
  selectedIndicator?: string | null;
  onSelectReport: (report: ThreatIntelReport) => void;
}) {
  return (
    <section className="space-y-4 rounded-2xl border border-slate-800 bg-[#0b1220]/95 p-5 shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
        <div>
          <p className="font-mono-data text-[11px] font-bold tracking-[0.16em] text-sky-400 uppercase">
            Hasil Cek Ancaman Massal ({batch.summary.total} Indikator)
          </p>
          <h3 className="mt-0.5 text-base font-bold text-white">
            Ringkasan Multi-Indikator (Klik Baris untuk Detail Lengkap)
          </h3>
        </div>

        <div className="font-mono-data tabular-nums flex flex-wrap gap-1.5 text-[11px] font-bold">
          <span className="rounded bg-emerald-950 px-2.5 py-1 text-emerald-300">
            Aman: {batch.summary.aman}
          </span>
          <span className="rounded bg-amber-950 px-2.5 py-1 text-amber-300">
            Mencurigakan: {batch.summary.mencurigakan}
          </span>
          <span className="rounded bg-rose-950 px-2.5 py-1 text-rose-300">
            Berbahaya: {batch.summary.berbahaya}
          </span>
          {batch.summary.blockedOrError > 0 ? (
            <span className="rounded bg-slate-800 px-2.5 py-1 text-slate-300">
              Diblokir/Galat: {batch.summary.blockedOrError}
            </span>
          ) : null}
        </div>
      </div>

      <div className="divide-y divide-slate-800/80">
        {batch.items.map((item) => {
          const isSelected = Boolean(
            item.report && selectedIndicator === item.report.normalizedTarget,
          );
          if (item.status !== "ok" || !item.report) {
            return (
              <div
                key={item.indicator}
                className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-mono-data break-all font-bold text-slate-200">
                    {item.indicator}
                  </p>
                  <p className="mt-0.5 text-rose-300">
                    {item.errorMessage ?? "Indikator ditolak oleh keamanan server."}
                  </p>
                </div>
                <span className="font-mono-data shrink-0 rounded border border-rose-500/45 bg-rose-950/60 px-2.5 py-1 text-[10px] font-bold text-rose-200 uppercase">
                  {item.status === "blocked" ? "SSRF Diblokir" : "Galat"}
                </span>
              </div>
            );
          }

          const report = item.report;
          const style = REPUTATION_STYLES[report.reputationStatus];
          return (
            <button
              key={item.indicator}
              type="button"
              onClick={() => onSelectReport(report)}
              className={`flex min-h-11 w-full flex-wrap items-center justify-between gap-2 rounded-lg px-2.5 py-3 text-left text-xs transition ${
                isSelected ? "bg-teal-500/15" : "hover:bg-slate-800/45"
              }`}
            >
              <div className="min-w-0">
                <p className="font-mono-data break-all font-bold text-white">
                  {item.indicator}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Tipe: {report.indicatorKind.toUpperCase()} | Risiko:{" "}
                  <span className="tabular-nums font-semibold text-slate-200">
                    {report.riskScore}/100
                  </span>{" "}
                  | {report.indicators.length} sinyal
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`font-mono-data rounded border px-2.5 py-0.5 text-[10px] font-bold uppercase ${style.badge}`}
                >
                  {report.reputationStatus}
                </span>
                <span className="font-mono-data text-teal-400">Detail &rarr;</span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function ThreatIntelPanel({
  report,
  onPivotIndicator,
  nested = false,
}: {
  report: ThreatIntelReport;
  onPivotIndicator?: (indicator: string) => void;
  nested?: boolean;
}) {
  const [copiedDefang, setCopiedDefang] = useState(false);
  const repStyle = REPUTATION_STYLES[report.reputationStatus];
  const defangedTarget = defangIndicator(report.normalizedTarget);

  useEffect(() => {
    setCopiedDefang(false);
  }, [report.normalizedTarget, report.scannedAt]);

  async function handleCopyDefanged() {
    try {
      await navigator.clipboard.writeText(defangedTarget);
      setCopiedDefang(true);
      window.setTimeout(() => setCopiedDefang(false), 1800);
    } catch {
      // Ignore clipboard restriction on non-secure contexts.
    }
  }

  const flaggedFeedsCount = report.threatFeeds.filter((feed) => feed.flagged).length;
  const redirectHopsCount = report.redirectTrace?.hops.length ?? 0;

  const feedsContent = (
    <div className="space-y-3">
      {report.demoFallbackActive && report.demoFallbackNotice ? (
        <div
          role="status"
          className="rounded-xl border border-amber-500/45 bg-amber-950/50 p-3.5 text-xs leading-relaxed text-amber-100"
        >
          <strong className="font-bold text-amber-300">[Mode Demo / Heuristik Lokal]</strong>{" "}
          {report.demoFallbackNotice}
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        {report.threatFeeds.map((feed) => (
          <div
            key={feed.provider}
            className="rounded-xl border border-slate-800 bg-[#060b16] p-4 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-mono-data font-bold text-white uppercase">{feed.provider}</p>
              <span
                className={`font-mono-data rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                  feed.mode === "live_api"
                    ? "bg-emerald-950 text-emerald-300"
                    : "bg-amber-950 text-amber-300"
                }`}
              >
                {feed.mode === "live_api" ? "Live API" : "Mode Demo / Heuristik Lokal"}
              </span>
            </div>
            <p
              className={`mt-2 leading-relaxed ${
                feed.flagged ? "font-semibold text-rose-300" : "text-slate-300"
              }`}
            >
              {feed.verdictSummary}
            </p>
            {feed.stats ? (
              <p className="font-mono-data tabular-nums mt-2 text-[11px] text-slate-400">
                Malicious: {feed.stats.malicious} | Suspicious: {feed.stats.suspicious} | Harmless:{" "}
                {feed.stats.harmless}
              </p>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );

  const redirectContent =
    report.redirectTrace && report.redirectTrace.hops.length > 0 ? (
      <div className="space-y-2.5 rounded-xl border border-slate-800 bg-[#060b16] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-mono-data text-xs font-bold text-teal-300 uppercase">
            Jalur Redirect Server-Side ({report.redirectTrace.totalHops} hop)
          </p>
          <div className="flex flex-wrap gap-1.5 text-[10px]">
            {report.redirectTrace.hasProtocolDowngrade ? (
              <span className="font-mono-data rounded bg-rose-950 px-2 py-0.5 font-bold text-rose-300 uppercase">
                Downgrade HTTPS ke HTTP
              </span>
            ) : null}
            {report.redirectTrace.hasCrossDomainJump ? (
              <span className="font-mono-data rounded bg-amber-950 px-2 py-0.5 font-bold text-amber-300 uppercase">
                Lintas Domain
              </span>
            ) : null}
            {report.redirectTrace.blockedBySsrf ? (
              <span className="font-mono-data rounded bg-rose-950 px-2 py-0.5 font-bold text-rose-200 uppercase">
                SSRF Guard Terpicu
              </span>
            ) : null}
          </div>
        </div>

        <ol className="space-y-2">
          {report.redirectTrace.hops.map((hop) => (
            <li
              key={`${hop.hop}-${hop.url}`}
              className={`rounded-lg border p-3 text-xs ${
                hop.blockedBySsrf
                  ? "border-rose-500/50 bg-rose-950/45 text-rose-100"
                  : "border-slate-800 bg-[#0b1220]/85 text-slate-200"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono-data font-bold text-teal-300">
                  Hop #{hop.hop} {hop.statusCode ? `(HTTP ${hop.statusCode})` : ""}
                </span>
                <span className="font-mono-data tabular-nums text-[11px] text-slate-400">
                  {hop.durationMs} ms
                </span>
              </div>
              <p className="font-mono-data mt-1 break-all text-white">{hop.url}</p>
              {hop.location ? (
                <p className="font-mono-data mt-1 break-all text-[11px] text-amber-300">
                  Dialihkan ke: {hop.location}
                </p>
              ) : null}
              {hop.note ? <p className="mt-1 text-[11px] text-slate-400">{hop.note}</p> : null}
            </li>
          ))}
        </ol>
      </div>
    ) : (
      <div className="rounded-xl border border-slate-800 bg-[#060b16] p-4 text-xs text-slate-300">
        Tidak ada pengalihan HTTP (redirect) yang tercatat untuk indikator ini.
      </div>
    );

  const indicatorsContent = (
    <div className="grid gap-2.5 lg:grid-cols-2">
      {report.indicators.map((ind) => (
        <div
          key={ind.id}
          className="rounded-xl border border-slate-800 bg-[#060b16] p-3.5 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-bold text-white">{ind.title}</p>
            <span
              className={`font-mono-data rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${RISK_STYLES[ind.severity]}`}
            >
              {ind.severity}
            </span>
          </div>
          <p className="mt-1 leading-relaxed text-slate-400">{ind.detail}</p>
        </div>
      ))}
    </div>
  );

  const dnsRdapContent =
    report.dns || report.whoisRdap ? (
      <div className="grid gap-3 sm:grid-cols-2">
        {report.dns ? (
          <div className="rounded-xl border border-slate-800 bg-[#060b16] p-3.5 text-xs">
            <p className="font-mono-data font-bold text-teal-300 uppercase">
              Informasi DNS Dasar
            </p>
            <div className="font-mono-data mt-2 space-y-1.5 text-slate-300">
              <div className="flex flex-wrap items-center gap-1.5">
                <span>A:</span>
                {report.dns.a.length === 0 ? (
                  <span>-</span>
                ) : onPivotIndicator ? (
                  <>
                    {report.dns.a.slice(0, 4).map((ip) => (
                      <button
                        key={ip}
                        type="button"
                        onClick={() => onPivotIndicator(ip)}
                        title={`Periksa reputasi IP ${ip}`}
                        className="no-print inline-flex min-h-11 items-center rounded-lg border border-teal-500/40 bg-teal-950/50 px-2.5 text-xs font-semibold text-teal-200 transition hover:border-teal-400 hover:bg-teal-900/60"
                      >
                        {ip} &rarr;
                      </button>
                    ))}
                    <span className="hidden break-all print:inline">
                      {report.dns.a.join(", ")}
                    </span>
                  </>
                ) : (
                  <span className="break-all">{report.dns.a.join(", ")}</span>
                )}
              </div>
              <p className="break-all">AAAA: {report.dns.aaaa.join(", ") || "-"}</p>
              <p className="break-all">MX: {report.dns.mx.slice(0, 3).join(", ") || "-"}</p>
              <p className="break-all">
                TXT: {report.dns.txt.length > 0 ? `${report.dns.txt.length} catatan` : "-"}
              </p>
            </div>
          </div>
        ) : null}

        <div className="rounded-xl border border-slate-800 bg-[#060b16] p-3.5 text-xs">
          <p className="font-mono-data font-bold text-sky-300 uppercase">WHOIS / RDAP Domain</p>
          {report.whoisRdap ? (
            <div className="mt-2 space-y-1 text-slate-300">
              <p>Registrar: {report.whoisRdap.registrar ?? "-"}</p>
              <p>
                Terdaftar:{" "}
                {report.whoisRdap.registrationDate
                  ? new Date(report.whoisRdap.registrationDate).toLocaleDateString("id-ID")
                  : "-"}
                {report.whoisRdap.domainAgeDays !== null
                  ? ` (umur ${report.whoisRdap.domainAgeDays} hari)`
                  : ""}
              </p>
              <p>
                Kedaluwarsa:{" "}
                {report.whoisRdap.expirationDate
                  ? new Date(report.whoisRdap.expirationDate).toLocaleDateString("id-ID")
                  : "-"}
              </p>
            </div>
          ) : (
            <p className="mt-2 text-slate-400">
              Data RDAP publik tidak tersedia untuk indikator ini.
            </p>
          )}
        </div>
      </div>
    ) : (
      <div className="rounded-xl border border-slate-800 bg-[#060b16] p-4 text-xs text-slate-300">
        Data DNS dan WHOIS/RDAP tidak tersedia untuk jenis indikator ini (mis. hash berkas).
      </div>
    );

  const headerCard = (
    <div
      className={`rounded-2xl border bg-[#0b1220]/95 p-5 shadow-lg ${repStyle.border}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono-data text-[11px] font-bold tracking-[0.16em] text-sky-400 uppercase">
            Threat Intelligence Checker ({report.indicatorKind.toUpperCase()})
          </p>
          <h3 className="font-mono-data mt-1 break-all text-base font-bold text-white">
            {report.normalizedTarget}
          </h3>
          <p className="mt-1 text-xs text-slate-400">{repStyle.desc}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleCopyDefanged()}
            title={`Salin versi aman (defang): ${defangedTarget}`}
            className="no-print font-mono-data inline-flex min-h-11 items-center rounded-xl border border-slate-700 bg-[#060b16] px-3 text-xs font-semibold text-slate-200 transition hover:border-teal-400 hover:text-white"
          >
            {copiedDefang ? "Defang Tersalin!" : "Salin Defang IOC"}
          </button>
          <span
            className={`font-mono-data rounded-xl border px-3.5 py-2 text-sm font-black uppercase ${repStyle.badge}`}
          >
            {report.reputationStatus}
          </span>
          <div className="rounded-xl border border-slate-700 bg-[#060b16] px-3.5 py-2 text-right">
            <p className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
              Skor Risiko
            </p>
            <p className="font-mono-data tabular-nums text-lg font-black text-white">
              {report.riskScore}/100
            </p>
          </div>
        </div>
      </div>
    </div>
  );

  if (nested) {
    return (
      <div className="space-y-4">
        {headerCard}
        {feedsContent}
        {report.redirectTrace && report.redirectTrace.hops.length > 0 ? redirectContent : null}
        <div className="space-y-2">
          <p className="font-mono-data text-xs font-bold tracking-wider text-slate-300 uppercase">
            Rincian Indikator Ancaman ({report.indicators.length})
          </p>
          {indicatorsContent}
        </div>
        {report.dns || report.whoisRdap ? dnsRdapContent : null}
      </div>
    );
  }

  const threatSections: ScanResultSectionItem[] = [
    {
      id: "threat-feeds",
      tag: "REPUTASI",
      title: "Threat Feeds Global",
      subtitle: "Verifikasi reputasi pada basis data ancaman dan status feed aktif",
      badge:
        flaggedFeedsCount > 0
          ? `${flaggedFeedsCount} terdeteksi`
          : `${report.threatFeeds.length} feed`,
      tone:
        flaggedFeedsCount > 0
          ? "danger"
          : report.demoFallbackActive
            ? "warn"
            : "safe",
      content: feedsContent,
    },
    {
      id: "jalur-redirect",
      tag: "REDIRECT",
      title: "Jalur Redirect Server",
      subtitle: "Pelacakan hop HTTP, lompatan lintas domain, downgrade & proteksi SSRF",
      badge: `${redirectHopsCount} hop`,
      tone:
        report.redirectTrace?.hasProtocolDowngrade || report.redirectTrace?.blockedBySsrf
          ? "danger"
          : report.redirectTrace?.hasCrossDomainJump
            ? "warn"
            : redirectHopsCount > 0
              ? "info"
              : "neutral",
      content: redirectContent,
    },
    {
      id: "indikator-ancaman",
      tag: "SINYAL BAHAYA",
      title: "Indikator Ancaman",
      subtitle: "Rincian temuan heuristik dan tingkat keparahan risiko indikator",
      badge: `${report.indicators.length} sinyal`,
      tone:
        report.reputationStatus === "Berbahaya"
          ? "danger"
          : report.reputationStatus === "Mencurigakan"
            ? "warn"
            : "safe",
      content: indicatorsContent,
    },
    {
      id: "dns-whois-rdap",
      tag: "INFRASTRUKTUR",
      title: "DNS Dasar & WHOIS/RDAP",
      subtitle: "Record DNS dengan pivot IP 1-klik serta registrar dan umur domain",
      badge: report.dns || report.whoisRdap ? "Tersedia" : "Tidak Ada",
      tone: report.dns || report.whoisRdap ? "info" : "neutral",
      content: dnsRdapContent,
    },
  ];

  return (
    <section className="space-y-4">
      {headerCard}
      <ScanResultSectionSwitcher
        sections={threatSections}
        ariaLabel="Kategori hasil cek Threat Intelligence"
        resetKey={`${report.normalizedTarget}-${report.scannedAt}`}
        printAllSections
      />
    </section>
  );
}
