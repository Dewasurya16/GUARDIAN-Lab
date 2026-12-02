"use client";

import { useState, type FormEvent } from "react";
import { ClassificationBadge, SeverityBadge } from "@/components/ui/badges";
import {
  EmptyStatePanel,
  ErrorStatePanel,
  LoadingSkeletonRows,
} from "@/components/ui/state-views";
import {
  HARDENING_BASELINE_CONTROLS,
  HARDENING_BENCHMARK_LABELS,
  HARDENING_DOMAIN_LABELS,
  type HardeningBenchmarkProfile,
  type HardeningControlDomain,
  type HardeningExecutionMode,
  type HardeningProfileLevel,
} from "@/features/hardening/types";
import type { OsintPhishingResult } from "@/features/osint-phishing/types";
import type { DataClassification } from "@/lib/schemas/security";

export type ModuleSlug =
  | "osint-phishing"
  | "malware-scan"
  | "web-security"
  | "hardening";

interface OsintApiResponse {
  analysis: OsintPhishingResult;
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

interface DispatchApiResponse {
  jobId: string;
  queueName: string;
  module: string;
  classification: DataClassification;
  dispatchMode: "bullmq_live" | "validated_simulation";
}

interface ModuleWorkspaceClientProps {
  moduleSlug: ModuleSlug;
  queueName: string;
  defaultIncidentId: string;
}

export function ModuleWorkspaceClient({
  moduleSlug,
  queueName,
  defaultIncidentId,
}: ModuleWorkspaceClientProps) {
  if (moduleSlug === "osint-phishing") {
    return <OsintPhishingWorkspace queueName={queueName} />;
  }

  if (moduleSlug === "hardening") {
    return (
      <HardeningWorkspace
        queueName={queueName}
        defaultIncidentId={defaultIncidentId}
      />
    );
  }

  return (
    <QueueDispatchWorkspace
      moduleSlug={moduleSlug}
      queueName={queueName}
      defaultIncidentId={defaultIncidentId}
    />
  );
}

function OsintPhishingWorkspace({ queueName }: { queueName: string }) {
  const [target, setTarget] = useState("https://g00gle-verify-login.xyz/signin");
  const [brandsCsv, setBrandsCsv] = useState("google.com, instansi.go.id");
  const [classification, setClassification] =
    useState<DataClassification>("public_ioc");
  const [includeEmailHeaders, setIncludeEmailHeaders] = useState(false);
  const [fromAddress, setFromAddress] = useState("security@google.com");
  const [replyToAddress, setReplyToAddress] = useState("alert@g00gle-verify-login.xyz");
  const [spfResult, setSpfResult] = useState<"pass" | "fail" | "softfail" | "unknown">("fail");
  const [dkimResult, setDkimResult] = useState<"pass" | "fail" | "unknown">("fail");
  const [dmarcResult, setDmarcResult] = useState<"pass" | "fail" | "unknown">("fail");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OsintApiResponse | null>(null);

  async function handleAnalyze(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const protectedBrands = brandsCsv
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);

      const response = await fetch("/api/modules/osint", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          target: target.trim(),
          declaredClassification: classification,
          protectedBrands,
          includeRdap: true,
          ...(includeEmailHeaders
            ? {
                emailHeaders: {
                  fromAddress: fromAddress.trim(),
                  replyToAddress: replyToAddress.trim() || undefined,
                  spfResult,
                  dkimResult,
                  dmarcResult,
                  extractedUrls: [],
                  attachmentSha256Hashes: [],
                },
              }
            : {}),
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

  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-sky-400 uppercase">
          Module 01 // Live Sensor
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-2.5">
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Threat OSINT &amp; Phishing Analyzer
          </h1>
          <span className="font-mono-data rounded-md border border-slate-700 bg-[#0b1220] px-2.5 py-0.5 text-xs font-semibold text-sky-300">
            {queueName}
          </span>
        </div>
        <p className="mt-1 text-sm text-slate-400">
          Ekstraksi eTLD+1 (tldts), deteksi typosquatting, DNS/RDAP, validasi SPF/DKIM/DMARC,
          serta SSRF &amp; RFC1918 Classification Guard di sisi server.
        </p>
      </div>

      <form
        onSubmit={handleAnalyze}
        className="space-y-4 rounded-xl border border-slate-800 bg-[#0b1220]/90 p-5 backdrop-blur-md"
      >
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label htmlFor="osint-target" className="block text-sm font-semibold text-slate-200">
              Target Domain, URL, atau IP
            </label>
            <input
              id="osint-target"
              type="text"
              required
              value={target}
              onChange={(event) => setTarget(event.target.value)}
              placeholder="Contoh: https://login-verify.xyz atau 192.168.1.10"
              className="font-mono-data mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-2 focus:outline-teal-400"
            />
          </div>

          <div>
            <label
              htmlFor="osint-classification"
              className="block text-sm font-semibold text-slate-200"
            >
              Klasifikasi Awal
            </label>
            <select
              id="osint-classification"
              value={classification}
              onChange={(event) =>
                setClassification(event.target.value as DataClassification)
              }
              className="mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white"
            >
              <option value="public_ioc">Publik IOC</option>
              <option value="internal_sensitive">Internal Sensitif (Ollama)</option>
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="osint-brands" className="block text-sm font-semibold text-slate-200">
            Daftar Domain Resmi Pembanding (pisah koma)
          </label>
          <input
            id="osint-brands"
            type="text"
            value={brandsCsv}
            onChange={(event) => setBrandsCsv(event.target.value)}
            placeholder="instansi.go.id, google.com"
            className="font-mono-data mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white"
          />
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#060b16] p-3.5">
          <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-semibold text-slate-200">
            <input
              type="checkbox"
              checked={includeEmailHeaders}
              onChange={(event) => setIncludeEmailHeaders(event.target.checked)}
              className="h-4 w-4 accent-teal-500"
            />
            Sertakan Evaluasi Header Email Phishing (SPF / DKIM / DMARC / Reply-To)
          </label>

          {includeEmailHeaders ? (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="email-from" className="block text-xs font-semibold text-slate-300">
                  Alamat From
                </label>
                <input
                  id="email-from"
                  type="email"
                  value={fromAddress}
                  onChange={(event) => setFromAddress(event.target.value)}
                  className="font-mono-data mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#0b1220] px-3 py-2 text-sm text-white"
                />
              </div>

              <div>
                <label
                  htmlFor="email-replyto"
                  className="block text-xs font-semibold text-slate-300"
                >
                  Alamat Reply-To
                </label>
                <input
                  id="email-replyto"
                  type="email"
                  value={replyToAddress}
                  onChange={(event) => setReplyToAddress(event.target.value)}
                  className="font-mono-data mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#0b1220] px-3 py-2 text-sm text-white"
                />
              </div>

              <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                <div>
                  <label htmlFor="email-spf" className="block text-xs font-semibold text-slate-300">
                    SPF
                  </label>
                  <select
                    id="email-spf"
                    value={spfResult}
                    onChange={(event) =>
                      setSpfResult(event.target.value as "pass" | "fail" | "softfail" | "unknown")
                    }
                    className="mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#0b1220] px-2 text-sm text-white"
                  >
                    <option value="pass">pass</option>
                    <option value="softfail">softfail</option>
                    <option value="fail">fail</option>
                    <option value="unknown">unknown</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="email-dkim" className="block text-xs font-semibold text-slate-300">
                    DKIM
                  </label>
                  <select
                    id="email-dkim"
                    value={dkimResult}
                    onChange={(event) =>
                      setDkimResult(event.target.value as "pass" | "fail" | "unknown")
                    }
                    className="mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#0b1220] px-2 text-sm text-white"
                  >
                    <option value="pass">pass</option>
                    <option value="fail">fail</option>
                    <option value="unknown">unknown</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="email-dmarc"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    DMARC
                  </label>
                  <select
                    id="email-dmarc"
                    value={dmarcResult}
                    onChange={(event) =>
                      setDmarcResult(event.target.value as "pass" | "fail" | "unknown")
                    }
                    className="mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#0b1220] px-2 text-sm text-white"
                  >
                    <option value="pass">pass</option>
                    <option value="fail">fail</option>
                    <option value="unknown">unknown</option>
                  </select>
                </div>
              </div>
            </div>
          ) : null}
        </div>

        <button
          type="submit"
          disabled={loading}
          className="inline-flex min-h-11 items-center rounded-lg bg-teal-500 px-5 py-2 text-sm font-bold text-slate-950 transition hover:bg-teal-400 disabled:opacity-60"
        >
          {loading ? "Menjalankan Analisis OSINT..." : "Jalankan Analisis OSINT"}
        </button>
      </form>

      {loading ? (
        <LoadingSkeletonRows rows={3} label="Memeriksa klasifikasi, SSRF Guard, dan DNS/RDAP..." />
      ) : null}

      {error ? (
        <ErrorStatePanel title="Analisis OSINT gagal dijalankan" message={error} />
      ) : null}

      {result && !loading ? (
        <section className="space-y-4 rounded-xl border border-slate-800 bg-[#0b1220]/90 p-5 backdrop-blur-md">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div>
              <h2 className="text-base font-bold text-white">Hasil Analisis OSINT</h2>
              <p className="mt-0.5 text-xs text-slate-400">{result.guard.routeReason}</p>
            </div>
            <ClassificationBadge classification={result.guard.effectiveClassification} />
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-800 bg-[#060b16] p-3">
              <p className="text-xs font-semibold text-slate-400">Skor Risiko</p>
              <p className="tabular-nums font-mono-data mt-1 text-2xl font-bold text-white">
                {result.analysis.riskScore}/100
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#060b16] p-3">
              <p className="text-xs font-semibold text-slate-400">Verdict</p>
              <p className="font-mono-data mt-1 text-base font-bold text-amber-300 uppercase">
                {result.analysis.verdict}
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#060b16] p-3">
              <p className="text-xs font-semibold text-slate-400">eTLD+1 (tldts)</p>
              <p className="font-mono-data mt-1 truncate text-sm font-bold text-white">
                {result.analysis.etldPlusOne ?? "N/A"}
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#060b16] p-3">
              <p className="text-xs font-semibold text-slate-400">Router Target</p>
              <p className="font-mono-data mt-1 text-sm font-bold text-teal-400">
                {result.guard.routedProvider}
              </p>
            </div>
          </div>

          {result.analysis.blockedBySsrfGuard ? (
            <div className="rounded-lg border border-red-500/50 bg-red-950/60 p-3.5 text-sm text-red-200">
              <strong>SSRF Guard Aktif:</strong> {result.analysis.blockReason}
            </div>
          ) : null}

          {result.analysis.typosquatting.isSuspected ? (
            <div className="rounded-lg border border-amber-500/45 bg-amber-950/50 p-3.5 text-sm text-amber-100">
              <strong className="text-amber-300">Indikasi Typosquatting:</strong> Mirip dengan
              domain resmi{" "}
              <code className="font-mono-data text-amber-200">
                {result.analysis.typosquatting.matchedBrand}
              </code>{" "}
              (sinyal: {result.analysis.typosquatting.signals.join(", ")}).
            </div>
          ) : null}

          {result.analysis.warnings.length > 0 ? (
            <div>
              <h3 className="text-xs font-bold text-slate-400 uppercase">Catatan Peringatan</h3>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-slate-300">
                {result.analysis.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <p className="text-xs text-slate-400">
            Eksekusi ini telah dicatat otomatis ke tabel{" "}
            <code className="font-mono-data text-teal-300">audit_logs</code>.
          </p>
        </section>
      ) : null}
    </div>
  );
}

function HardeningWorkspace({
  queueName,
  defaultIncidentId,
}: {
  queueName: string;
  defaultIncidentId: string;
}) {
  const [incidentId, setIncidentId] = useState(defaultIncidentId);
  const [targetHost, setTargetHost] = useState("10.20.4.15");
  const [benchmarkProfile, setBenchmarkProfile] =
    useState<HardeningBenchmarkProfile>("cis_linux");
  const [mode, setMode] = useState<HardeningExecutionMode>("audit_only");
  const [profileLevel, setProfileLevel] = useState<HardeningProfileLevel>("level_1");
  const [selectedDomains, setSelectedDomains] = useState<HardeningControlDomain[]>(
    HARDENING_BENCHMARK_LABELS.cis_linux.defaultDomains,
  );

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dispatched, setDispatched] = useState<DispatchApiResponse | null>(null);

  const allDomains = Object.keys(HARDENING_DOMAIN_LABELS) as HardeningControlDomain[];
  const activeProfileMeta = HARDENING_BENCHMARK_LABELS[benchmarkProfile];
  const previewControls = selectedDomains.flatMap(
    (domain) => HARDENING_BASELINE_CONTROLS[domain],
  );

  function handleProfileChange(nextProfile: HardeningBenchmarkProfile) {
    setBenchmarkProfile(nextProfile);
    setSelectedDomains(HARDENING_BENCHMARK_LABELS[nextProfile].defaultDomains);
    setError(null);
  }

  function handleToggleDomain(domain: HardeningControlDomain) {
    setSelectedDomains((prev) =>
      prev.includes(domain) ? prev.filter((item) => item !== domain) : [...prev, domain],
    );
  }

  async function handleDispatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setDispatched(null);

    if (selectedDomains.length === 0) {
      setError("Pilih minimal satu domain kontrol hardening sebelum mengirim job.");
      return;
    }

    setSubmitting(true);

    try {
      const response = await fetch("/api/modules/dispatch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          module: "hardening",
          incidentId: incidentId.trim(),
          targetHost: targetHost.trim(),
          benchmarkProfile,
          mode,
          profileLevel,
          controlDomains: selectedDomains,
          classification: "internal_sensitive",
        }),
      });

      const body = (await response.json()) as {
        data?: DispatchApiResponse;
        error?: { message?: string };
      };

      if (!response.ok || !body.data) {
        throw new Error(body.error?.message ?? "Validasi payload hardening ditolak.");
      }

      setDispatched(body.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengirim job hardening.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-teal-400 uppercase">
          Module 04 // OS &amp; Server Hardening
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-2.5">
          <h1 className="text-2xl font-bold tracking-tight text-white">Hardening</h1>
          <span className="font-mono-data rounded-md border border-slate-700 bg-[#0b1220] px-2.5 py-0.5 text-xs font-semibold text-teal-300">
            {queueName}
          </span>
        </div>
        <p className="mt-1 text-sm text-slate-400">
          Audit konfigurasi keamanan OS &amp; server (CIS Linux, SSH &amp; Firewall, Web Server
          Nginx/Apache) serta pembuatan rekomendasi skrip hardening dry-run. Seluruh job dikunci
          permanen sebagai internal_sensitive (Ollama lokal).
        </p>
        <p className="mt-2 inline-flex rounded-md border border-teal-500/40 bg-teal-950/60 px-2.5 py-1 text-xs font-semibold text-teal-200">
          Kebijakan Modul: Permanen internal_sensitive (Ollama Local Only) + Zero Shell Exec
        </p>
      </div>

      <form
        onSubmit={handleDispatch}
        className="space-y-4 rounded-xl border border-slate-800 bg-[#0b1220]/90 p-5 backdrop-blur-md"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="hardening-incident-id"
              className="block text-sm font-semibold text-slate-200"
            >
              Incident ID (UUID)
            </label>
            <input
              id="hardening-incident-id"
              type="text"
              required
              value={incidentId}
              onChange={(event) => setIncidentId(event.target.value)}
              className="font-mono-data mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-2 focus:outline-teal-400"
            />
          </div>

          <div>
            <label
              htmlFor="hardening-target-host"
              className="block text-sm font-semibold text-slate-200"
            >
              Target Host / IP Server Internal
            </label>
            <input
              id="hardening-target-host"
              type="text"
              required
              value={targetHost}
              onChange={(event) => setTargetHost(event.target.value)}
              placeholder="Contoh: 10.20.4.15 atau srv-web-01.internal"
              className="font-mono-data mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-2 focus:outline-teal-400"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label
              htmlFor="hardening-benchmark"
              className="block text-sm font-semibold text-slate-200"
            >
              Profil Benchmark
            </label>
            <select
              id="hardening-benchmark"
              value={benchmarkProfile}
              onChange={(event) =>
                handleProfileChange(event.target.value as HardeningBenchmarkProfile)
              }
              className="mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-2 focus:outline-teal-400"
            >
              <option value="cis_linux">CIS Linux Benchmark</option>
              <option value="ssh_firewall">SSH &amp; Firewall Policy</option>
              <option value="web_server">Web Server (Nginx / Apache)</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="hardening-mode"
              className="block text-sm font-semibold text-slate-200"
            >
              Mode Eksekusi
            </label>
            <select
              id="hardening-mode"
              value={mode}
              onChange={(event) =>
                setMode(event.target.value as HardeningExecutionMode)
              }
              className="mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-2 focus:outline-teal-400"
            >
              <option value="audit_only">Audit Pasif (Compliance Check)</option>
              <option value="generate_remediation">
                Audit + Rekomendasi Skrip Hardening (Dry-Run)
              </option>
            </select>
          </div>

          <div>
            <label
              htmlFor="hardening-level"
              className="block text-sm font-semibold text-slate-200"
            >
              Level Profil CIS
            </label>
            <select
              id="hardening-level"
              value={profileLevel}
              onChange={(event) =>
                setProfileLevel(event.target.value as HardeningProfileLevel)
              }
              className="mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white focus:border-teal-400 focus:outline-2 focus:outline-teal-400"
            >
              <option value="level_1">Level 1 (Server Standar)</option>
              <option value="level_2">Level 2 (Ketat / High Security)</option>
            </select>
          </div>
        </div>

        <p className="rounded-lg border border-slate-800 bg-[#060b16] px-3.5 py-2.5 text-xs leading-relaxed text-slate-300">
          <strong className="text-teal-300">{activeProfileMeta.label}:</strong>{" "}
          {activeProfileMeta.summary}
        </p>

        <fieldset className="rounded-lg border border-slate-800 bg-[#060b16] p-3.5">
          <legend className="px-1 text-xs font-bold tracking-wider text-slate-300 uppercase">
            Cakupan Domain Kontrol Hardening ({selectedDomains.length} dipilih)
          </legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {allDomains.map((domain) => {
              const checked = selectedDomains.includes(domain);
              const meta = HARDENING_DOMAIN_LABELS[domain];
              return (
                <label
                  key={domain}
                  className={`flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                    checked
                      ? "border-teal-500/50 bg-teal-950/50 text-teal-200"
                      : "border-slate-800 bg-[#0b1220] text-slate-300 hover:border-slate-700"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleToggleDomain(domain)}
                      className="h-4 w-4 accent-teal-500"
                    />
                    <span>{meta.label}</span>
                  </span>
                  <span className="font-mono-data rounded bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-400">
                    {meta.shortTag}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex min-h-11 items-center rounded-lg bg-teal-500 px-5 py-2 text-sm font-bold text-slate-950 transition hover:bg-teal-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300 disabled:opacity-60"
        >
          {submitting
            ? "Memvalidasi & Mengirim Job Hardening..."
            : mode === "audit_only"
              ? "Jalankan Audit Hardening"
              : "Kirim Audit & Susun Rekomendasi Hardening"}
        </button>
      </form>

      {submitting ? (
        <LoadingSkeletonRows
          rows={2}
          label="Memvalidasi payload hardening dan mengirim ke antrean worker lokal..."
        />
      ) : null}

      {error ? (
        <ErrorStatePanel title="Validasi job hardening ditolak" message={error} />
      ) : null}

      {dispatched && !submitting ? (
        <div
          role="status"
          className="space-y-2 rounded-xl border border-emerald-500/45 bg-emerald-950/60 p-4 text-sm text-emerald-100 backdrop-blur-md"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-bold text-emerald-300">
              Job Hardening berhasil divalidasi dan dicatat ke log audit.
            </p>
            <ClassificationBadge classification={dispatched.classification} />
          </div>
          <p className="font-mono-data text-xs text-emerald-200/90">
            Job ID: {dispatched.jobId} | Queue: {dispatched.queueName} | Target: {targetHost} |
            Mode: {dispatched.dispatchMode}
          </p>
          <p className="text-xs text-emerald-200/80">
            Rekomendasi konfigurasi hanya bersifat dry-run untuk verifikasi analis, tanpa
            eksekusi shell otomatis pada server target.
          </p>
        </div>
      ) : null}

      <section className="space-y-4 rounded-xl border border-slate-800 bg-[#0b1220]/90 p-5 backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div>
            <h2 className="text-base font-bold text-white">
              Pratinjau Baseline Kontrol ({previewControls.length} Cek)
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Daftar kontrol keamanan yang akan dievaluasi untuk profil{" "}
              <span className="font-semibold text-slate-200">{activeProfileMeta.label}</span> (
              {profileLevel === "level_1" ? "Level 1" : "Level 2"}).
            </p>
          </div>
          <span className="font-mono-data rounded-md border border-slate-700 bg-[#060b16] px-2.5 py-1 text-[11px] font-semibold text-teal-300 uppercase">
            {mode === "audit_only" ? "Read-Only Audit" : "Audit + Dry-Run Remediation"}
          </span>
        </div>

        {previewControls.length === 0 ? (
          <EmptyStatePanel
            title="Belum ada domain kontrol dipilih"
            description="Centang minimal satu domain kontrol hardening di atas untuk melihat daftar pemeriksaan baseline."
          />
        ) : (
          <div className="space-y-3">
            {previewControls.map((control) => (
              <div
                key={control.controlId}
                className="rounded-lg border border-slate-800 bg-[#060b16] p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-data rounded bg-slate-900 px-2 py-0.5 text-xs font-bold text-teal-300">
                      {control.controlId}
                    </span>
                    <span className="font-mono-data text-[11px] text-slate-400 uppercase">
                      {HARDENING_DOMAIN_LABELS[control.domain].shortTag}
                    </span>
                  </div>
                  <SeverityBadge severity={control.severity} />
                </div>
                <p className="mt-2 text-sm font-semibold text-white">{control.title}</p>
                <p className="font-mono-data mt-1.5 text-xs text-slate-300">
                  Baseline: {control.baselineExpectation}
                </p>
                {mode === "generate_remediation" ? (
                  <p className="mt-2 rounded border border-teal-500/30 bg-teal-950/35 px-2.5 py-1.5 text-xs text-teal-200">
                    <strong className="text-teal-300">Panduan Dry-Run:</strong>{" "}
                    {control.dryRunGuidance}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function QueueDispatchWorkspace({
  moduleSlug,
  queueName,
  defaultIncidentId,
}: ModuleWorkspaceClientProps) {
  const [incidentId, setIncidentId] = useState(defaultIncidentId);
  const [sha256, setSha256] = useState("a".repeat(64));
  const [fileName, setFileName] = useState("lampiran-mencurigakan.pdf");
  const [storageKey, setStorageKey] = useState("quarantine/2026/sample.bin");

  const [targetUrl, setTargetUrl] = useState("https://portal.example.org");
  const [webMode, setWebMode] = useState<"passive_headers_tls" | "authorized_active_scan">(
    "passive_headers_tls",
  );
  const [approvalId, setApprovalId] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dispatched, setDispatched] = useState<DispatchApiResponse | null>(null);

  const META: Record<
    Exclude<ModuleSlug, "osint-phishing" | "hardening">,
    { code: string; title: string; subtitle: string; policy: string }
  > = {
    "malware-scan": {
      code: "Module 02 // Isolated Sandbox",
      title: "Malware & File Scan (Worker Terisolasi)",
      subtitle:
        "Kirim metadata file karantina dan hash SHA-256 ke antrean worker ClamAV/YARA tanpa mengeksekusi berkas di server web.",
      policy: "Isolasi Quarantine Bucket + Validasi SHA-256 64-Hex",
    },
    "web-security": {
      code: "Module 03 // Web Perimeter",
      title: "Web Security Scan (Headers, TLS & AuthZ Scanner)",
      subtitle:
        "Jalankan pemeriksaan pasif atau kirim permintaan active scanner berizin (wajib melampirkan approvalId dari persetujuan HITL).",
      policy: "Active Scan Wajib approvalId HITL Terverifikasi",
    },
  };

  const info = META[moduleSlug as Exclude<ModuleSlug, "osint-phishing" | "hardening">];

  async function handleDispatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setDispatched(null);
    setSubmitting(true);

    try {
      let payload: Record<string, unknown>;

      if (moduleSlug === "malware-scan") {
        payload = {
          module: "malware_scan",
          incidentId: incidentId.trim(),
          sha256: sha256.trim(),
          fileName: fileName.trim(),
          fileSizeBytes: 2048,
          quarantineStorageKey: storageKey.trim(),
          classification: "internal_sensitive",
          enableClamAv: true,
          enableYara: true,
          allowExternalHashLookup: false,
        };
      } else {
        payload = {
          module: "web_security",
          incidentId: incidentId.trim(),
          targetUrl: targetUrl.trim(),
          mode: webMode,
          classification: "public_ioc",
          ...(approvalId.trim() ? { approvalId: approvalId.trim() } : {}),
        };
      }

      const response = await fetch("/api/modules/dispatch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });

      const body = (await response.json()) as {
        data?: DispatchApiResponse;
        error?: { message?: string };
      };

      if (!response.ok || !body.data) {
        throw new Error(body.error?.message ?? "Validasi payload antrean ditolak.");
      }

      setDispatched(body.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengirim job ke antrean.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-teal-400 uppercase">
          {info.code}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-2.5">
          <h1 className="text-2xl font-bold tracking-tight text-white">{info.title}</h1>
          <span className="font-mono-data rounded-md border border-slate-700 bg-[#0b1220] px-2.5 py-0.5 text-xs font-semibold text-teal-300">
            {queueName}
          </span>
        </div>
        <p className="mt-1 text-sm text-slate-400">{info.subtitle}</p>
        <p className="mt-2 inline-flex rounded-md border border-teal-500/40 bg-teal-950/60 px-2.5 py-1 text-xs font-semibold text-teal-200">
          Kebijakan Modul: {info.policy}
        </p>
      </div>

      <form
        onSubmit={handleDispatch}
        className="space-y-4 rounded-xl border border-slate-800 bg-[#0b1220]/90 p-5 backdrop-blur-md"
      >
        <div>
          <label
            htmlFor="job-incident-id"
            className="block text-sm font-semibold text-slate-200"
          >
            Incident ID (UUID)
          </label>
          <input
            id="job-incident-id"
            type="text"
            required
            value={incidentId}
            onChange={(event) => setIncidentId(event.target.value)}
            className="font-mono-data mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white"
          />
        </div>

        {moduleSlug === "malware-scan" ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="malware-sha" className="block text-sm font-semibold text-slate-200">
                Hash SHA-256 (64 karakter heksadesimal)
              </label>
              <input
                id="malware-sha"
                type="text"
                required
                value={sha256}
                onChange={(event) => setSha256(event.target.value)}
                className="font-mono-data mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label htmlFor="malware-file" className="block text-sm font-semibold text-slate-200">
                Nama Berkas
              </label>
              <input
                id="malware-file"
                type="text"
                required
                value={fileName}
                onChange={(event) => setFileName(event.target.value)}
                className="mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label htmlFor="malware-key" className="block text-sm font-semibold text-slate-200">
                Quarantine Storage Key
              </label>
              <input
                id="malware-key"
                type="text"
                required
                value={storageKey}
                onChange={(event) => setStorageKey(event.target.value)}
                className="font-mono-data mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white"
              />
            </div>
          </div>
        ) : null}

        {moduleSlug === "web-security" ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="web-url" className="block text-sm font-semibold text-slate-200">
                URL Target Aplikasi Web
              </label>
              <input
                id="web-url"
                type="url"
                required
                value={targetUrl}
                onChange={(event) => setTargetUrl(event.target.value)}
                className="font-mono-data mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label htmlFor="web-mode" className="block text-sm font-semibold text-slate-200">
                Mode Pemindaian
              </label>
              <select
                id="web-mode"
                value={webMode}
                onChange={(event) =>
                  setWebMode(
                    event.target.value as "passive_headers_tls" | "authorized_active_scan",
                  )
                }
                className="mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white"
              >
                <option value="passive_headers_tls">Pasif (HTTP Headers &amp; TLS)</option>
                <option value="authorized_active_scan">
                  Active Scanner Berizin (Wajib approvalId)
                </option>
              </select>
            </div>
            <div>
              <label htmlFor="web-approval" className="block text-sm font-semibold text-slate-200">
                Approval ID HITL (UUID, wajib untuk Active Scan)
              </label>
              <input
                id="web-approval"
                type="text"
                value={approvalId}
                onChange={(event) => setApprovalId(event.target.value)}
                placeholder="Kosongkan untuk pasif; isi UUID untuk active scan"
                className="font-mono-data mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white placeholder:text-slate-500"
              />
            </div>
          </div>
        ) : null}

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex min-h-11 items-center rounded-lg bg-teal-500 px-5 py-2 text-sm font-bold text-slate-950 transition hover:bg-teal-400 disabled:opacity-60"
        >
          {submitting
            ? "Memvalidasi & Mengirim Job..."
            : "Validasi & Kirim ke Antrean Worker"}
        </button>
      </form>

      {error ? (
        <ErrorStatePanel title="Validasi job antrean ditolak" message={error} />
      ) : null}

      {dispatched ? (
        <div
          role="status"
          className="rounded-xl border border-emerald-500/45 bg-emerald-950/60 p-4 text-sm text-emerald-100 backdrop-blur-md"
        >
          <p className="font-bold text-emerald-300">
            Job berhasil divalidasi dan dicatat ke log audit.
          </p>
          <p className="font-mono-data mt-1 text-xs text-emerald-200/90">
            Job ID: {dispatched.jobId} | Queue: {dispatched.queueName} | Mode:{" "}
            {dispatched.dispatchMode}
          </p>
        </div>
      ) : null}
    </div>
  );
}
