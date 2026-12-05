"use client";

import { PrefillNotice, useAssistantPrefill } from "@/features/assistant/use-prefill";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { IdentityWorkspace } from "@/app/dashboard/modules/[module]/identity-workspace";
import {
  AiSummaryCard,
  OsintExternalIntelStrip,
} from "@/app/dashboard/modules/[module]/scan-result-cards";
import { AptHuntPanel } from "./apt-hunt-panel";
import { safeIndicatorLabel } from "@/features/apt-hunting/display";
import { huntSourcesField } from "@/features/apt-hunting/request";
import type { HuntReport, HuntSourceConfig, HuntSourceId } from "@/features/apt-hunting/types";
import { ClassificationBadge } from "@/components/ui/badges";
import {
  ScanResultSectionSwitcher,
  type ScanResultSectionItem,
} from "@/components/ui/scan-result-sections";
import {
  ButtonSpinner,
  ErrorStatePanel,
  LoadingSkeletonRows,
} from "@/components/ui/state-views";
import type { OsintPhishingResult } from "@/features/osint-phishing/types";
import type { AiScanSummary } from "@/lib/ai/scan-summarizer";
import type { DataClassification } from "@/lib/schemas/security";
import type { OsintExternalIntel } from "@/lib/tools/threat-intel-enrichment";

interface OsintApiResponse {
  analysis: OsintPhishingResult;
  externalIntel?: OsintExternalIntel | null;
  aiSummary?: AiScanSummary | null;
  hunt?: HuntReport;
  guard: {
    declaredClassification: DataClassification;
    effectiveClassification: DataClassification;
    escalatedFromPublic: boolean;
    routedProvider: string;
    routedModel: string;
    routeReason: string;
    redactedPrivateIpCount: number;
  };
}

export function OsintWorkspace({ queueName }: { queueName: string }) {
  const searchParams = useSearchParams();
  const [mode, setMode] = useState<"identity" | "domain">("domain");
  const [target, setTarget] = useState("");
  const [includeRdap, setIncludeRdap] = useState(true);
  const [includeInfrastructure, setIncludeInfrastructure] = useState(true);
  const [includeAi, setIncludeAi] = useState(false);
  const [includeDeepHunt, setIncludeDeepHunt] = useState(true);
  const [sourceConfigs, setSourceConfigs] = useState<HuntSourceConfig[] | null>(null);
  const [sources, setSources] = useState<HuntSourceId[]>([]);
  const [configError, setConfigError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OsintApiResponse | null>(null);
  const prefilled = useAssistantPrefill(params => {
    if (params.get("mode") === "identity") setMode("identity");
    else if (params.get("target")) { setTarget(params.get("target")!.trim()); setMode("domain"); }
  });
  const [scanSeq, setScanSeq] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/modules/osint", { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw new Error("Konfigurasi sumber belum dapat dimuat. Pastikan sesi login aktif.");
        const config = await response.json() as { sources: HuntSourceConfig[] };
        if (controller.signal.aborted) return;
        setSourceConfigs(config.sources);
        setSources(config.sources.filter(s => s.ready).map(s => s.id));
      }).catch(err => { if (!controller.signal.aborted) setConfigError(err instanceof Error ? err.message : "Konfigurasi sumber tidak tersedia."); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const queryTarget = searchParams.get("target");
    if (queryTarget && queryTarget.trim().length > 0) {
      setTarget(queryTarget.trim());
      setMode("domain");
    }
  }, [searchParams]);

  async function runOsintLookup(targetValue: string) {
    setError(null);
    setResult(null);
    setLoading(true);

    try {
      const response = await fetch("/api/modules/osint", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          target: targetValue.trim(),
          declaredClassification: "public_ioc",
          protectedBrands: [],
          includeRdap,
          includeInfrastructure,
          includeAi,
          includeDeepHunt,
          ...huntSourcesField(sourceConfigs, sources),
        }),
      });

      const body = (await response.json()) as {
        data?: OsintApiResponse;
        error?: { message?: string };
      };

      if (!response.ok || !body.data) {
        throw new Error(body.error?.message ?? "Gagal menjalankan analisis OSINT.");
      }

      setResult(body.data);
      setScanSeq((prev) => prev + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi gangguan jaringan.");
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!target.trim()) {
      setError("Masukkan domain, IP publik, atau URL yang ingin diinvestigasi.");
      return;
    }
    await runOsintLookup(target);
  }

  async function handleDemoLookup() {
    setTarget("https://example.com");
    await runOsintLookup("https://example.com");
  }

  return (
    <div className="space-y-6">
      <PrefillNotice show={prefilled} />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Pilihan pencarian OSINT">
        <button type="button" aria-pressed={mode === "domain"} onClick={() => setMode("domain")} className={`min-h-11 rounded-xl border px-4 text-sm font-semibold ${mode === "domain" ? "border-sky-400 bg-sky-400/10 text-sky-300" : "border-slate-700 text-slate-300"}`}>Domain / IP / URL</button>
        <button type="button" aria-pressed={mode === "identity"} onClick={() => setMode("identity")} className={`min-h-11 rounded-xl border px-4 text-sm font-semibold ${mode === "identity" ? "border-teal-400 bg-teal-400/10 text-teal-300" : "border-slate-700 text-slate-300"}`}>Akun Media Sosial, Email, Nomor Telepon</button>
        <Link
          href="/dashboard/modules/data-breach"
          className="inline-flex min-h-11 items-center rounded-xl border border-slate-700 px-4 text-sm font-semibold text-slate-300 transition hover:border-fuchsia-400/60 hover:text-fuchsia-200"
        >
          Data Breach
        </Link>
      </div>
      <div hidden={mode !== "identity"}><IdentityWorkspace /></div>
      <div hidden={mode !== "domain"} className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-sky-300/85 uppercase">
            Module 01 // Threat OSINT Intelligence
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-white">
              Threat Hunting &amp; APT Mapping
            </h1>
            <span className="font-mono-data rounded-md border border-sky-500/30 bg-sky-950/40 px-2.5 py-0.5 text-xs font-semibold text-sky-200">
              {queueName}
            </span>
          </div>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            Telusuri domain, IP publik, atau URL. Cocokkan dengan indikator APT Mapping,
            tinjau reputasi dari sumber intelijen, dan periksa bukti hubungan kelompok.
          </p>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void handleDemoLookup()}
          className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-slate-700 bg-[#0b1220] px-4 py-2 text-xs font-semibold text-slate-200 transition hover:border-teal-400/60 hover:text-white disabled:opacity-50"
        >
          Uji Domain Publik (example.com)
        </button>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-2xl border border-slate-800 bg-[#0b1220]/95 p-5 shadow-xl backdrop-blur-md sm:p-6"
      >
        <div>
          <label htmlFor="osint-target" className="block text-sm font-semibold text-slate-200">
            Target Domain, IP Publik, atau URL
          </label>
          <input
            id="osint-target"
            type="text"
            required
            disabled={loading}
            maxLength={2048}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="mis. example.com, 8.8.8.8, atau https://situs-mencurigakan.xyz"
            className="font-mono-data mt-1.5 block min-h-11 w-full rounded-lg border border-slate-700 bg-[#060b16] px-3.5 py-2 text-sm text-white placeholder:text-slate-500"
          />
          <p className="mt-1 text-xs text-slate-400">
            Indikator terdefang seperti [.] dan hxxps diterima. Pemeriksaan pasif tanpa
            mengunjungi target. Target internal serta URL berquery/fragmen hanya dicocokkan lokal.
          </p>
        </div>

        <fieldset disabled={loading} className="space-y-3 border-t border-slate-800 pt-4">
          <legend className="px-1 text-sm font-semibold text-slate-200">Sumber pemeriksaan</legend>
          <p className="text-xs text-teal-300">APT Mapping lokal selalu diperiksa. Kecocokan historis tidak menetapkan pelaku.</p>
          {configError ? <p role="status" className="text-xs text-amber-200">{configError} Pencocokan lokal tetap tersedia.</p> : null}
          <div className="grid gap-3 sm:grid-cols-2">{(sourceConfigs ?? []).map(source => <label key={source.id} className="flex min-h-11 items-start gap-3 text-sm text-slate-200">
            <input type="checkbox" disabled={!source.ready} checked={sources.includes(source.id)} onChange={e => setSources(current => e.target.checked ? [...current, source.id] : current.filter(id => id !== source.id))} className="mt-1 accent-teal-400"/>
            <span>{source.name} <span className={source.ready ? "text-xs text-teal-300" : "text-xs text-amber-200"}>{source.ready ? "Tersedia" : "Belum dikonfigurasi / diaktifkan"}</span>
              <span className="mt-1 block text-xs leading-relaxed text-slate-400">{source.note}</span></span>
          </label>)}</div>
          <label className="flex min-h-11 items-center gap-3 text-sm text-slate-300"><input type="checkbox" checked={includeInfrastructure} onChange={e => setIncludeInfrastructure(e.target.checked)} className="accent-teal-400"/>Periksa DNS publik dan konteks registrasi</label>
        <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-xs text-slate-300">
          <input
            type="checkbox"
            disabled={!includeInfrastructure}
            checked={includeRdap}
            onChange={(e) => setIncludeRdap(e.target.checked)}
            className="h-4 w-4 rounded border-slate-600 accent-teal-500"
          />
          <span>Sertakan pemeriksaan registrasi &amp; umur domain (RDAP)</span>
        </label>
          <label className="flex min-h-11 items-start gap-3 text-sm text-slate-300"><input type="checkbox" checked={includeAi} onChange={e => setIncludeAi(e.target.checked)} className="mt-1 accent-teal-400"/>
            <span>Tambahkan ringkasan &amp; analisis atribusi AI<span className="mt-1 block text-xs text-slate-400">Opsional. Bukti publik dikirim ke penyedia AI yang dikonfigurasi. AI hanya mengusulkan hipotesis yang wajib mengutip bukti; keyakinannya dibatasi oleh korelasi deterministik.</span></span></label>
          <label className="flex min-h-11 items-start gap-3 text-sm text-slate-300"><input type="checkbox" checked={includeDeepHunt} onChange={e => setIncludeDeepHunt(e.target.checked)} className="mt-1 accent-teal-400"/>
            <span>Threat hunting bertahap (perkiraan pelaku)<span className="mt-1 block text-xs text-slate-400">Pivot IP hasil DNS/host URL ke ThreatFox, URLhaus dan APT Mapping, korelasi bukti per kelompok, lalu perkiraan pelaku dengan keyakinan kategoris.</span></span></label>
        </fieldset>

        <button
          type="submit" data-assistant-action="run" data-assistant-label="Jalankan threat hunting domain, IP, URL"
          disabled={loading}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-teal-500 px-6 py-2.5 text-sm font-extrabold text-slate-950 transition hover:bg-teal-400 disabled:opacity-60"
        >
          {loading ? <ButtonSpinner /> : null}
          <span>{loading ? "Mengumpulkan bukti threat hunting..." : "Mulai threat hunting"}</span>
        </button>
      </form>

      {loading ? <div role="status" className="space-y-2"><p className="text-sm text-teal-200">Mencocokkan APT Mapping dan menunggu hasil sumber yang dipilih. Status akhir setiap sumber akan ditampilkan setelah selesai.</p><LoadingSkeletonRows rows={4} label="Mengumpulkan bukti pasif..." /></div> : null}
      {error ? <ErrorStatePanel title="Analisis OSINT gagal" message={error} /> : null}

      {result ? (
        <section data-assistant-result className="space-y-4">
          {result.hunt ? <AptHuntPanel key={result.hunt.checkedAt} report={result.hunt} /> : null}
          {/* Persistent Verdict Header */}
          <div className="space-y-3 rounded-xl border border-slate-800 bg-[#0b1220]/95 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-mono-data text-xs text-slate-400 uppercase">
                  Konteks infrastruktur: {safeIndicatorLabel(result.analysis.normalizedDomain ?? result.analysis.target)}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <span className="font-mono-data tabular-nums text-lg font-extrabold text-white">
                    Verdict: {result.analysis.verdict.toUpperCase()} ({result.analysis.riskScore}/100)
                  </span>
                  <ClassificationBadge classification={result.guard.effectiveClassification} />
                </div>
              </div>
              <span className="font-mono-data text-xs text-slate-400">
                eTLD+1: {result.analysis.etldPlusOne ?? "-"}
              </span>
            </div>

            {result.analysis.blockedBySsrfGuard ? (
              <div className="rounded-lg border border-rose-500/45 bg-rose-950/50 p-3.5 text-xs text-rose-200">
                <strong>SSRF Guard Aktif:</strong> {result.analysis.blockReason}
              </div>
            ) : null}
          </div>

          {(() => {
            const dnsTotal =
              result.analysis.dns.a.length +
              result.analysis.dns.aaaa.length +
              result.analysis.dns.mx.length +
              result.analysis.dns.txt.length;

            const intelFlagged = Boolean(
              result.externalIntel &&
                (result.externalIntel.urlhaus.found ||
                  result.externalIntel.virusTotal.malicious > 0),
            );
            const intelQueried = Boolean(
              result.externalIntel &&
                (result.externalIntel.urlhaus.queried ||
                  result.externalIntel.virusTotal.queried),
            );

            const osintSections: ScanResultSectionItem[] = [
              {
                id: "ringkasan-ai",
                tag: "AI SOC",
                title: "Ringkasan AI & Verdict",
                subtitle: "Analisis AI SOC, rekomendasi aksi, dan kebijakan routing guard",
                badge: `${result.analysis.verdict.toUpperCase()} (${result.analysis.riskScore}/100)`,
                tone:
                  result.analysis.riskScore >= 60
                    ? "danger"
                    : result.analysis.riskScore >= 25
                      ? "warn"
                      : "safe",
                content: (
                  <div className="space-y-4">
                    {result.aiSummary ? (
                      <AiSummaryCard aiSummary={result.aiSummary} />
                    ) : (
                      <div className="rounded-lg border border-slate-800 bg-[#060b16] p-4 text-xs text-slate-300">
                        Ringkasan AI SOC tidak tersedia untuk pemeriksaan ini. Tinjau indikator
                        reputasi dan data DNS/RDAP pada kotak hasil lainnya.
                      </div>
                    )}

                    {result.analysis.typosquatting.isSuspected ? (
                      <div className="rounded-lg border border-amber-500/45 bg-amber-950/50 p-3.5 text-xs text-amber-100">
                        <strong>Indikasi Typosquatting:</strong> Domain mirip dengan{" "}
                        <code className="font-mono-data">
                          {result.analysis.typosquatting.matchedBrand}
                        </code>{" "}
                        (sinyal: {result.analysis.typosquatting.signals.join(", ")}).
                      </div>
                    ) : null}

                    {result.analysis.warnings.length > 0 ? (
                      <div className="rounded-lg border border-rose-500/35 bg-rose-950/40 p-4 text-xs text-rose-100">
                        <p className="font-bold tracking-wider uppercase">
                          Catatan &amp; Peringatan ({result.analysis.warnings.length})
                        </p>
                        <ul className="mt-2 list-disc space-y-1 pl-4 leading-relaxed">
                          {result.analysis.warnings.map((warning) => (
                            <li key={warning}>{warning}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="rounded-lg border border-slate-800 bg-[#060b16] p-3 text-xs">
                        <p className="font-mono-data text-[10px] font-bold text-slate-400 uppercase">
                          Klasifikasi Efektif
                        </p>
                        <p className="font-mono-data mt-1 font-semibold text-white">
                          {result.guard.effectiveClassification}
                        </p>
                      </div>
                      <div className="rounded-lg border border-slate-800 bg-[#060b16] p-3 text-xs">
                        <p className="font-mono-data text-[10px] font-bold text-slate-400 uppercase">
                          AI Provider Routing
                        </p>
                        <p className="font-mono-data mt-1 truncate font-semibold text-white">
                          {result.guard.routedProvider} / {result.guard.routedModel}
                        </p>
                      </div>
                      <div className="rounded-lg border border-slate-800 bg-[#060b16] p-3 text-xs">
                        <p className="font-mono-data text-[10px] font-bold text-slate-400 uppercase">
                          Redaksi IP Privat
                        </p>
                        <p className="font-mono-data tabular-nums mt-1 font-semibold text-white">
                          {result.guard.redactedPrivateIpCount} alamat
                        </p>
                      </div>
                    </div>
                  </div>
                ),
              },
              {
                id: "reputasi-global",
                tag: "THREAT INTEL",
                title: "URLhaus & VirusTotal",
                subtitle: "Reputasi distribusi malware aktif dan deteksi 90+ vendor antivirus",
                badge: intelFlagged
                  ? "Terdeteksi"
                  : intelQueried
                    ? "Diperiksa"
                    : "Belum Aktif",
                tone: intelFlagged ? "danger" : intelQueried ? "safe" : "neutral",
                content: result.externalIntel ? (
                  <OsintExternalIntelStrip externalIntel={result.externalIntel} />
                ) : (
                  <div className="rounded-lg border border-slate-800 bg-[#060b16] p-4 text-xs text-slate-300">
                    Data intelijen eksternal (URLhaus dan VirusTotal) tidak tersedia untuk target
                    ini.
                  </div>
                ),
              },
              {
                id: "dns-rdap",
                tag: "INFRASTRUKTUR",
                title: "DNS Records & RDAP",
                subtitle: "Record A, AAAA, MX, TXT serta registrar dan status registrasi domain",
                badge: `${dnsTotal} record`,
                tone: dnsTotal > 0 ? "info" : "neutral",
                content: (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5 rounded-lg border border-slate-800 bg-[#060b16] p-4 text-xs">
                      <p className="font-mono-data font-bold text-sky-300 uppercase">
                        DNS Records
                      </p>
                      <p className="font-mono-data break-all text-slate-300">
                        <span className="text-slate-400">A:</span>{" "}
                        {result.analysis.dns.a.join(", ") || "-"}
                      </p>
                      <p className="font-mono-data break-all text-slate-300">
                        <span className="text-slate-400">AAAA:</span>{" "}
                        {result.analysis.dns.aaaa.join(", ") || "-"}
                      </p>
                      <p className="font-mono-data break-all text-slate-300">
                        <span className="text-slate-400">MX:</span>{" "}
                        {result.analysis.dns.mx
                          .map((m) => `${m.exchange} (prio ${m.priority})`)
                          .join(", ") || "-"}
                      </p>
                      <p className="font-mono-data break-all text-slate-300">
                        <span className="text-slate-400">TXT:</span>{" "}
                        {result.analysis.dns.txt.length > 0
                          ? result.analysis.dns.txt.slice(0, 4).join(" | ")
                          : "-"}
                      </p>
                    </div>

                    <div className="space-y-1.5 rounded-lg border border-slate-800 bg-[#060b16] p-4 text-xs">
                      <p className="font-mono-data font-bold text-sky-300 uppercase">
                        RDAP Domain
                      </p>
                      <p className="text-slate-300">
                        <span className="text-slate-400">Registrar:</span>{" "}
                        {result.analysis.rdap?.registrar ?? "-"}
                      </p>
                      <p className="text-slate-300">
                        <span className="text-slate-400">Handle:</span>{" "}
                        {result.analysis.rdap?.handle ?? "-"}
                      </p>
                      <p className="text-slate-300">
                        <span className="text-slate-400">Terdaftar:</span>{" "}
                        {result.analysis.rdap?.registrationDate ?? "-"}
                      </p>
                      <p className="text-slate-300">
                        <span className="text-slate-400">Kedaluwarsa:</span>{" "}
                        {result.analysis.rdap?.expirationDate ?? "-"}
                      </p>
                      {result.analysis.rdap?.statuses?.length ? (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {result.analysis.rdap.statuses.slice(0, 4).map((status) => (
                            <span
                              key={status}
                              className="font-mono-data rounded border border-slate-700 bg-[#0b1220] px-2 py-0.5 text-[10px] text-slate-300"
                            >
                              {status}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>
                ),
              },
            ];

            return (
              <ScanResultSectionSwitcher
                sections={osintSections}
                ariaLabel="Kategori hasil scan Threat OSINT"
                resetKey={scanSeq}
              />
            );
          })()}
        </section>
      ) : null}
      </div>
    </div>
  );
}
