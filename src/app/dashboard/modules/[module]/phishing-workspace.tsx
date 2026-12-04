"use client";

import { PrefillNotice, useAssistantPrefill } from "@/features/assistant/use-prefill";
import { useState, type FormEvent } from "react";
import {
  AiSummaryCard,
  OsintExternalIntelStrip,
} from "@/app/dashboard/modules/[module]/scan-result-cards";
import {
  ButtonSpinner,
  ErrorStatePanel,
  LoadingSkeletonRows,
} from "@/components/ui/state-views";
import type { OsintPhishingResult } from "@/features/osint-phishing/types";
import type { AiScanSummary } from "@/lib/ai/scan-summarizer";
import type { OsintExternalIntel } from "@/lib/tools/threat-intel-enrichment";

interface PhishingApiResponse {
  analysis: OsintPhishingResult;
  externalIntel?: OsintExternalIntel | null;
  aiSummary?: AiScanSummary | null;
}

export function PhishingWorkspace({ queueName }: { queueName: string }) {
  const [suspiciousUrl, setSuspiciousUrl] = useState("");
  const [protectedBrands, setProtectedBrands] = useState("instansi.go.id, google.com, kemenkeu.go.id");
  const [fromAddress, setFromAddress] = useState("");
  const [replyToAddress, setReplyToAddress] = useState("");
  const [spfResult, setSpfResult] = useState<"pass" | "fail" | "softfail" | "unknown">("unknown");
  const [dkimResult, setDkimResult] = useState<"pass" | "fail" | "unknown">("unknown");
  const [dmarcResult, setDmarcResult] = useState<"pass" | "fail" | "unknown">("unknown");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PhishingApiResponse | null>(null);
  const prefilled = useAssistantPrefill(params => {
    if (params.get("url")) setSuspiciousUrl(params.get("url")!);
    if (params.get("from")) setFromAddress(params.get("from")!);
    if (params.get("replyTo")) setReplyToAddress(params.get("replyTo")!);
  });

  async function executePhishingCheck(payload: {
    target: string;
    brands: string[];
    from?: string;
    replyTo?: string;
    spf: "pass" | "fail" | "softfail" | "unknown";
    dkim: "pass" | "fail" | "unknown";
    dmarc: "pass" | "fail" | "unknown";
  }) {
    setError(null);
    setResult(null);
    setLoading(true);

    try {
      const response = await fetch("/api/modules/osint", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          target: payload.target.trim(),
          declaredClassification: "public_ioc",
          protectedBrands: payload.brands,
          includeRdap: true,
          ...(payload.from?.trim()
            ? {
                emailHeaders: {
                  fromAddress: payload.from.trim(),
                  replyToAddress: payload.replyTo?.trim() || undefined,
                  spfResult: payload.spf,
                  dkimResult: payload.dkim,
                  dmarcResult: payload.dmarc,
                  extractedUrls: [],
                  attachmentSha256Hashes: [],
                },
              }
            : {}),
        }),
      });

      const body = (await response.json()) as {
        data?: PhishingApiResponse;
        error?: { message?: string };
      };

      if (!response.ok || !body.data) {
        throw new Error(body.error?.message ?? "Gagal menjalankan deteksi phishing.");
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
    if (!suspiciousUrl.trim()) {
      setError("Masukkan tautan atau domain mencurigakan dari email phishing.");
      return;
    }

    const brands = protectedBrands
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    await executePhishingCheck({
      target: suspiciousUrl,
      brands,
      from: fromAddress,
      replyTo: replyToAddress,
      spf: spfResult,
      dkim: dkimResult,
      dmarc: dmarcResult,
    });
  }

  async function handleDemoPhishing() {
    const demoUrl = "https://g00gle-verify-login.xyz/signin";
    const demoFrom = "security@google.com";
    const demoReplyTo = "alert@g00gle-verify-login.xyz";
    setSuspiciousUrl(demoUrl);
    setFromAddress(demoFrom);
    setReplyToAddress(demoReplyTo);
    setSpfResult("fail");
    setDkimResult("fail");
    setDmarcResult("fail");

    await executePhishingCheck({
      target: demoUrl,
      brands: ["google.com", "instansi.go.id"],
      from: demoFrom,
      replyTo: demoReplyTo,
      spf: "fail",
      dkim: "fail",
      dmarc: "fail",
    });
  }

  return (
    <div className="space-y-6">
      <PrefillNotice show={prefilled} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-rose-400 uppercase">
            Module 02 // Phishing &amp; Email Spoofing Detector
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-white">
              Phishing &amp; Email Analyzer
            </h1>
            <span className="font-mono-data rounded-md border border-slate-700 bg-[#0b1220] px-2.5 py-0.5 text-xs font-semibold text-rose-300">
              {queueName}
            </span>
          </div>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            Deteksi tautan tiruan (*typosquatting / lookalike domain*), cek ketidakcocokan
            From vs Reply-To, evaluasi autentikasi SPF/DKIM/DMARC, plus reputasi URLhaus &amp;
            VirusTotal.
          </p>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void handleDemoPhishing()}
          className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-rose-500/40 bg-rose-950/40 px-4 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-950/70 disabled:opacity-50"
        >
          Uji Contoh Email Phishing
        </button>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-2xl border border-slate-800 bg-[#0b1220]/95 p-5 shadow-xl backdrop-blur-md sm:p-6"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="phish-url" className="block text-sm font-semibold text-slate-200">
              URL / Domain Mencurigakan dalam Email atau Pesan
            </label>
            <input
              id="phish-url"
              type="text"
              required
              value={suspiciousUrl}
              onChange={(e) => setSuspiciousUrl(e.target.value)}
              placeholder="mis. https://g00gle-verify-login.xyz/signin"
              className="font-mono-data mt-1.5 block min-h-11 w-full rounded-lg border border-slate-700 bg-[#060b16] px-3.5 py-2 text-sm text-white placeholder:text-slate-500"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="phish-brands" className="block text-sm font-semibold text-slate-200">
              Domain Resmi Instansi yang Dilindungi (pisah dengan koma)
            </label>
            <input
              id="phish-brands"
              type="text"
              value={protectedBrands}
              onChange={(e) => setProtectedBrands(e.target.value)}
              className="font-mono-data mt-1.5 block min-h-11 w-full rounded-lg border border-slate-700 bg-[#060b16] px-3.5 py-2 text-sm text-white"
            />
          </div>
        </div>

        <div className="space-y-3 border-t border-slate-800/80 pt-4">
          <p className="font-mono-data text-xs font-bold text-slate-400 uppercase">
            Verifikasi Header Email (Opsional)
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="phish-from" className="block text-xs font-semibold text-slate-300">
                Alamat Pengirim (From)
              </label>
              <input
                id="phish-from"
                type="email"
                value={fromAddress}
                onChange={(e) => setFromAddress(e.target.value)}
                placeholder="mis. security@instansi.go.id"
                className="font-mono-data mt-1 block min-h-11 w-full rounded-lg border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white placeholder:text-slate-500"
              />
            </div>
            <div>
              <label htmlFor="phish-reply" className="block text-xs font-semibold text-slate-300">
                Alamat Balasan (Reply-To)
              </label>
              <input
                id="phish-reply"
                type="email"
                value={replyToAddress}
                onChange={(e) => setReplyToAddress(e.target.value)}
                placeholder="mis. alert@domain-palsu.xyz"
                className="font-mono-data mt-1 block min-h-11 w-full rounded-lg border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white placeholder:text-slate-500"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="phish-spf" className="block text-xs font-semibold text-slate-300">
                Hasil SPF
              </label>
              <select
                id="phish-spf"
                value={spfResult}
                onChange={(e) =>
                  setSpfResult(e.target.value as "pass" | "fail" | "softfail" | "unknown")
                }
                className="mt-1 block min-h-11 w-full rounded-lg border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white"
              >
                <option value="unknown">Tidak Diketahui</option>
                <option value="pass">PASS</option>
                <option value="softfail">SOFTFAIL</option>
                <option value="fail">FAIL</option>
              </select>
            </div>
            <div>
              <label htmlFor="phish-dkim" className="block text-xs font-semibold text-slate-300">
                Hasil DKIM
              </label>
              <select
                id="phish-dkim"
                value={dkimResult}
                onChange={(e) =>
                  setDkimResult(e.target.value as "pass" | "fail" | "unknown")
                }
                className="mt-1 block min-h-11 w-full rounded-lg border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white"
              >
                <option value="unknown">Tidak Diketahui</option>
                <option value="pass">PASS</option>
                <option value="fail">FAIL</option>
              </select>
            </div>
            <div>
              <label htmlFor="phish-dmarc" className="block text-xs font-semibold text-slate-300">
                Hasil DMARC
              </label>
              <select
                id="phish-dmarc"
                value={dmarcResult}
                onChange={(e) =>
                  setDmarcResult(e.target.value as "pass" | "fail" | "unknown")
                }
                className="mt-1 block min-h-11 w-full rounded-lg border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white"
              >
                <option value="unknown">Tidak Diketahui</option>
                <option value="pass">PASS</option>
                <option value="fail">FAIL</option>
              </select>
            </div>
          </div>
        </div>

        <button
          type="submit" data-assistant-action="run" data-assistant-label="Jalankan analisis phishing"
          disabled={loading}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-500 px-6 py-2.5 text-sm font-extrabold text-slate-950 transition hover:bg-teal-400 hover:shadow-[0_0_20px_rgba(20,184,166,0.35)] disabled:opacity-60"
        >
          {loading ? <ButtonSpinner /> : null}
          <span>{loading ? "Menganalisis Indikator Phishing..." : "Analisis Phishing & Email"}</span>
        </button>
      </form>

      {loading ? (
        <LoadingSkeletonRows rows={4} label="Memeriksa typosquatting, header email & reputasi..." />
      ) : null}
      {error ? <ErrorStatePanel title="Analisis phishing gagal" message={error} /> : null}

      {result ? (
        <section className="space-y-4">
          {result.aiSummary ? <AiSummaryCard aiSummary={result.aiSummary} /> : null}

          <div className="space-y-4 rounded-xl border border-slate-800 bg-[#0b1220]/95 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-mono-data text-xs text-slate-400 uppercase">
                  Hasil Deteksi Phishing
                </p>
                <p className="font-mono-data mt-1 text-lg font-extrabold text-white">
                  Verdict: {result.analysis.verdict.toUpperCase()} ({result.analysis.riskScore}/100)
                </p>
              </div>
              <span className="font-mono-data text-xs text-slate-400">
                Target: {result.analysis.normalizedDomain ?? result.analysis.target}
              </span>
            </div>

            {result.analysis.typosquatting.isSuspected ? (
              <div className="rounded-lg border border-amber-500/45 bg-amber-950/50 p-3.5 text-sm text-amber-100">
                <strong>Indikasi Typosquatting:</strong> Domain mirip dengan{" "}
                <code className="font-mono-data">{result.analysis.typosquatting.matchedBrand}</code>{" "}
                (sinyal: {result.analysis.typosquatting.signals.join(", ")}).
              </div>
            ) : null}

            {result.analysis.warnings.length > 0 ? (
              <div className="rounded-lg border border-rose-500/35 bg-rose-950/40 p-3.5 text-xs text-rose-100">
                <p className="font-bold uppercase">Temuan Peringatan Phishing:</p>
                <ul className="mt-1.5 list-disc space-y-1 pl-4">
                  {result.analysis.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {result.externalIntel ? (
              <OsintExternalIntelStrip externalIntel={result.externalIntel} />
            ) : null}
          </div>
        </section>
      ) : null}
    </div>
  );
}
