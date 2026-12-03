"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import {
  AiSummaryCard,
  OsintExternalIntelStrip,
} from "@/app/dashboard/modules/[module]/scan-result-cards";
import { ClassificationBadge } from "@/components/ui/badges";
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
  const [target, setTarget] = useState("");
  const [includeRdap, setIncludeRdap] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OsintApiResponse | null>(null);

  useEffect(() => {
    const queryTarget = searchParams.get("target");
    if (queryTarget && queryTarget.trim().length > 0) {
      setTarget(queryTarget.trim());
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
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-sky-300/85 uppercase">
            Module 01 // Threat OSINT Intelligence
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-white">
              Threat OSINT &amp; Domain Intel
            </h1>
            <span className="font-mono-data rounded-md border border-sky-500/30 bg-sky-950/40 px-2.5 py-0.5 text-xs font-semibold text-sky-200">
              {queueName}
            </span>
          </div>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            Investigasi reputasi domain, IP publik, atau URL menggunakan DNS A/AAAA/MX/TXT,
            registrasi RDAP, URLhaus (abuse.ch), VirusTotal v3 (90+ vendor), dan ringkasan AI SOC.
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
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="mis. example.com, 8.8.8.8, atau https://situs-mencurigakan.xyz"
            className="font-mono-data mt-1.5 block min-h-11 w-full rounded-lg border border-slate-700 bg-[#060b16] px-3.5 py-2 text-sm text-white placeholder:text-slate-500"
          />
          <p className="mt-1 text-xs text-slate-400">
            Dilindungi SSRF Guard: IP privat/internal (10.x, 192.168.x, localhost) otomatis diblokir
            dari lookup keluar.
          </p>
        </div>

        <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-xs text-slate-300">
          <input
            type="checkbox"
            checked={includeRdap}
            onChange={(e) => setIncludeRdap(e.target.checked)}
            className="h-4 w-4 rounded border-slate-600 accent-teal-500"
          />
          <span>Sertakan pemeriksaan registrasi &amp; umur domain (RDAP)</span>
        </label>

        <button
          type="submit"
          disabled={loading}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-500 px-6 py-2.5 text-sm font-extrabold text-slate-950 transition hover:bg-teal-400 hover:shadow-[0_0_20px_rgba(20,184,166,0.35)] disabled:opacity-60"
        >
          {loading ? <ButtonSpinner /> : null}
          <span>{loading ? "Mengumpulkan Intelijen OSINT..." : "Mulai Lookup OSINT"}</span>
        </button>
      </form>

      {loading ? <LoadingSkeletonRows rows={4} label="Mengambil DNS, RDAP, URLhaus & VirusTotal..." /> : null}
      {error ? <ErrorStatePanel title="Analisis OSINT gagal" message={error} /> : null}

      {result ? (
        <section className="space-y-4">
          {result.aiSummary ? <AiSummaryCard aiSummary={result.aiSummary} /> : null}

          <div className="space-y-4 rounded-xl border border-slate-800 bg-[#0b1220]/95 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-mono-data text-xs text-slate-400 uppercase">
                  Hasil OSINT: {result.analysis.normalizedDomain ?? result.analysis.target}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <span className="font-mono-data text-lg font-extrabold text-white">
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

            {result.externalIntel ? (
              <OsintExternalIntelStrip externalIntel={result.externalIntel} />
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-800 bg-[#060b16] p-3.5 text-xs">
                <p className="font-mono-data font-bold text-sky-300 uppercase">DNS Records</p>
                <p className="font-mono-data mt-1.5 text-slate-300">
                  A: {result.analysis.dns.a.join(", ") || "-"}
                </p>
                <p className="font-mono-data mt-1 text-slate-300">
                  MX: {result.analysis.dns.mx.map((m) => m.exchange).join(", ") || "-"}
                </p>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#060b16] p-3.5 text-xs">
                <p className="font-mono-data font-bold text-sky-300 uppercase">RDAP Domain</p>
                <p className="mt-1.5 text-slate-300">
                  Registrar: {result.analysis.rdap?.registrar ?? "-"}
                </p>
                <p className="mt-1 text-slate-300">
                  Terdaftar: {result.analysis.rdap?.registrationDate ?? "-"}
                </p>
              </div>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
