"use client";

import { PrefillNotice, useAssistantPrefill } from "@/features/assistant/use-prefill";
import { useCallback, useEffect, useState, type ChangeEvent, type DragEvent, type FormEvent } from "react";
import {
  MalwareWorkspace,
  type IncidentOption,
} from "@/app/dashboard/modules/[module]/malware-workspace";
import { OsintWorkspace } from "@/app/dashboard/modules/[module]/osint-workspace";
import { PhishingWorkspace } from "@/app/dashboard/modules/[module]/phishing-workspace";
import {
  AiSummaryCard,
  ModuleScanResultCards,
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

export type ModuleSlug =
  | "osint"
  | "phishing"
  | "osint-phishing"
  | "malware-scan"
  | "web-security"
  | "os-hardening"
  | "network-anomaly";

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

interface DispatchApiResponse {
  jobId: string;
  queueName: string;
  module: string;
  classification: DataClassification;
  dispatchMode: "bullmq_live" | "direct_live" | "validated_simulation";
  scanResult?: Record<string, unknown> | null;
  aiSummary?: AiScanSummary | null;
}

interface ModuleWorkspaceClientProps {
  moduleSlug: ModuleSlug;
  queueName: string;
  defaultIncidentId: string;
  incidents?: IncidentOption[];
}

export function ModuleWorkspaceClient({
  moduleSlug,
  queueName,
  defaultIncidentId,
  incidents = [],
}: ModuleWorkspaceClientProps) {
  if (moduleSlug === "osint" || moduleSlug === "osint-phishing") {
    return <OsintWorkspace queueName={queueName} />;
  }

  if (moduleSlug === "phishing") {
    return <PhishingWorkspace queueName={queueName} />;
  }

  if (moduleSlug === "malware-scan") {
    return <MalwareWorkspace incidents={incidents} />;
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

          {result.externalIntel ? (
            <OsintExternalIntelStrip externalIntel={result.externalIntel} />
          ) : null}

          {result.aiSummary ? (
            <AiSummaryCard aiSummary={result.aiSummary} />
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

function QueueDispatchWorkspace({
  moduleSlug,
  queueName,
  defaultIncidentId,
}: ModuleWorkspaceClientProps) {
  const [incidentId, setIncidentId] = useState(defaultIncidentId);
  const [sha256, setSha256] = useState("a".repeat(64));
  const [fileName, setFileName] = useState("lampiran-mencurigakan.pdf");
  const [fileSizeBytes, setFileSizeBytes] = useState(2048);
  const [storageKey, setStorageKey] = useState("quarantine/2026/sample.bin");
  const [hashingFile, setHashingFile] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const [historyJobs, setHistoryJobs] = useState<
    Array<{
      id: string;
      bullmq_job_id: string | null;
      module: string;
      status: string;
      created_at: string;
    }>
  >([]);
  const [loadingHistory, setLoadingHistory] = useState(true);

  const [targetUrl, setTargetUrl] = useState("https://portal.example.org");
  const [webMode, setWebMode] = useState<"passive_headers_tls" | "authorized_active_scan">(
    "passive_headers_tls",
  );
  const [approvalId, setApprovalId] = useState("");

  const [siemProvider, setSiemProvider] = useState<"wazuh" | "opensearch">("wazuh");
  const [sourceIp, setSourceIp] = useState("10.20.4.15");

  const [osFamily, setOsFamily] = useState<"linux" | "windows">("linux");
  const [hostname, setHostname] = useState("srv-instansi-01");
  const [osVersion, setOsVersion] = useState("Ubuntu 22.04 LTS");
  const [configSnapshot, setConfigSnapshot] = useState(
    "PermitRootLogin yes\nPasswordAuthentication yes\nPermitEmptyPasswords no\nMaxAuthTries 6\nnet.ipv4.ip_forward = 1\nnet.ipv4.tcp_syncookies = 1\nkernel.randomize_va_space = 2\nufw status: inactive",
  );
  const [packagesCsv, setPackagesCsv] = useState("openssh-server@1:8.9p1-3ubuntu0.1");
  const prefilled = useAssistantPrefill(params => {
    if (moduleSlug === "web-security" && params.get("url")) setTargetUrl(params.get("url")!);
    if (moduleSlug === "os-hardening" && params.get("hostname")) setHostname(params.get("hostname")!);
  });

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dispatched, setDispatched] = useState<DispatchApiResponse | null>(null);

  const META: Record<
    Exclude<ModuleSlug, "osint" | "phishing" | "osint-phishing">,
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
    "os-hardening": {
      code: "Module 04 // CIS Benchmark & OSV CVE",
      title: "OS Hardening Audit (Linux & Windows Server)",
      subtitle:
        "Audit snapshot konfigurasi server terhadap standar CIS Benchmark secara deterministik (tanpa eksekusi shell) + cek CVE nyata via OSV.dev.",
      policy: "Read-Only Audit + Remediasi Wajib Persetujuan HITL",
    },
    "network-anomaly": {
      code: "Module 04 (Legacy) // SIEM Telemetry",
      title: "Network Anomaly (Konektor SIEM Internal)",
      subtitle:
        "Korelasi alert SIEM Wazuh atau OpenSearch. Gunakan modul OS Hardening untuk audit server terbaru.",
      policy: "Legacy SIEM Connector",
    },
  };

  const info =
    META[moduleSlug as Exclude<ModuleSlug, "osint" | "phishing" | "osint-phishing">];

  const moduleDbName =
    moduleSlug === "malware-scan"
      ? "malware_scan"
      : moduleSlug === "web-security"
        ? "web_security"
        : moduleSlug === "os-hardening"
          ? "os_hardening"
          : "network_anomaly";

  const fetchHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const res = await fetch(`/api/modules/jobs?module=${moduleDbName}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const body = (await res.json()) as {
        data?: Array<{
          id: string;
          bullmq_job_id: string | null;
          module: string;
          status: string;
          created_at: string;
        }>;
      };
      setHistoryJobs(body.data ?? []);
    } finally {
      setLoadingHistory(false);
    }
  }, [moduleDbName]);

  useEffect(() => {
    void fetchHistory();
  }, [fetchHistory]);

  async function hashDroppedFile(file: File) {
    const MAX_CLIENT_BYTES = 50 * 1024 * 1024;
    if (file.size > MAX_CLIENT_BYTES) {
      setError("Ukuran berkas melebihi batas 50 MB untuk perhitungan hash di browser.");
      return;
    }

    setError(null);
    setHashingFile(true);
    try {
      const buffer = await file.arrayBuffer();
      const digest = await crypto.subtle.digest("SHA-256", buffer);
      const hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
      setSha256(hex);
      setFileName(file.name);
      setFileSizeBytes(Math.max(1, file.size));
      setStorageKey(`quarantine/${new Date().toISOString().slice(0, 10)}/${hex.slice(0, 12)}.bin`);
    } catch {
      setError("Gagal menghitung SHA-256 dari berkas yang dipilih.");
    } finally {
      setHashingFile(false);
    }
  }

  function handleFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) {
      void hashDroppedFile(file);
    }
  }

  function handleFileDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void hashDroppedFile(file);
    }
  }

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
          fileSizeBytes,
          quarantineStorageKey: storageKey.trim(),
          classification: "public_ioc",
          enableClamAv: true,
          enableYara: true,
          allowExternalHashLookup: true,
        };
      } else if (moduleSlug === "web-security") {
        payload = {
          module: "web_security",
          incidentId: incidentId.trim(),
          targetUrl: targetUrl.trim(),
          mode: webMode,
          classification: "public_ioc",
          ...(approvalId.trim() ? { approvalId: approvalId.trim() } : {}),
        };
      } else if (moduleSlug === "os-hardening") {
        const packages = packagesCsv
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean)
          .map((entry) => {
            const [name, version] = entry.split("@");
            return {
              name: (name ?? entry).trim(),
              version: (version ?? "1.0.0").trim(),
              ecosystem: osFamily === "linux" ? "Ubuntu" : "Windows",
            };
          });

        payload = {
          module: "os_hardening",
          incidentId: incidentId.trim(),
          osFamily,
          hostname: hostname.trim(),
          osVersion: osVersion.trim(),
          configSnapshot,
          packages,
          classification: "internal_sensitive",
        };
      } else {
        const now = new Date();
        const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
        payload = {
          module: "network_anomaly",
          incidentId: incidentId.trim(),
          siemProvider,
          classification: "internal_sensitive",
          timeRangeStartIso: oneHourAgo.toISOString(),
          timeRangeEndIso: now.toISOString(),
          sourceIp: sourceIp.trim() || undefined,
          limit: 50,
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
      void fetchHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengirim job ke antrean.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PrefillNotice show={prefilled} />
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
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleFileDrop}
                className={`rounded-xl border border-dashed p-5 text-center transition ${
                  dragActive
                    ? "border-teal-400 bg-teal-950/50"
                    : "border-slate-700 bg-[#060b16]/90 hover:border-slate-500"
                }`}
              >
                <p className="text-sm font-semibold text-white">
                  {hashingFile
                    ? "Menghitung SHA-256 di browser..."
                    : "Tarik & Lepas Berkas di Sini untuk Hitung SHA-256 Otomatis"}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Aman: perhitungan hash berjalan 100% lokal di browser (maks 50 MB). Isi berkas
                  tidak pernah dieksekusi di server.
                </p>
                <label className="mt-3 inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-teal-500/50 bg-teal-950/60 px-4 py-2 text-xs font-bold text-teal-200 transition hover:bg-teal-900/70">
                  Pilih Berkas dari Komputer
                  <input
                    type="file"
                    onChange={handleFileInputChange}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>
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

        {moduleSlug === "os-hardening" ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="os-family" className="block text-sm font-semibold text-slate-200">
                Sistem Operasi Target
              </label>
              <select
                id="os-family"
                value={osFamily}
                onChange={(event) =>
                  setOsFamily(event.target.value as "linux" | "windows")
                }
                className="mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white"
              >
                <option value="linux">Linux Server (SSH, Sysctl, UFW)</option>
                <option value="windows">Windows Server (SMBv1, RDP NLA, Defender)</option>
              </select>
            </div>
            <div>
              <label htmlFor="os-hostname" className="block text-sm font-semibold text-slate-200">
                Hostname Server
              </label>
              <input
                id="os-hostname"
                type="text"
                required
                value={hostname}
                onChange={(event) => setHostname(event.target.value)}
                className="font-mono-data mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label htmlFor="os-version" className="block text-sm font-semibold text-slate-200">
                Versi OS
              </label>
              <input
                id="os-version"
                type="text"
                required
                value={osVersion}
                onChange={(event) => setOsVersion(event.target.value)}
                className="font-mono-data mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label htmlFor="os-packages" className="block text-sm font-semibold text-slate-200">
                Paket untuk Cek CVE OSV.dev (format: nama@versi)
              </label>
              <input
                id="os-packages"
                type="text"
                value={packagesCsv}
                onChange={(event) => setPackagesCsv(event.target.value)}
                placeholder="openssh-server@1:8.9p1-3ubuntu0.1, nginx@1.18.0"
                className="font-mono-data mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white placeholder:text-slate-500"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="os-snapshot" className="block text-sm font-semibold text-slate-200">
                Snapshot Konfigurasi OS (sshd_config / sysctl / ufw / Windows policy)
              </label>
              <textarea
                id="os-snapshot"
                rows={6}
                required
                value={configSnapshot}
                onChange={(event) => setConfigSnapshot(event.target.value)}
                className="font-mono-data mt-1 block w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-xs text-slate-100"
              />
            </div>
          </div>
        ) : null}

        {moduleSlug === "network-anomaly" ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="siem-provider"
                className="block text-sm font-semibold text-slate-200"
              >
                Konektor SIEM Internal
              </label>
              <select
                id="siem-provider"
                value={siemProvider}
                onChange={(event) =>
                  setSiemProvider(event.target.value as "wazuh" | "opensearch")
                }
                className="mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white"
              >
                <option value="wazuh">Wazuh SIEM</option>
                <option value="opensearch">OpenSearch Security</option>
              </select>
            </div>
            <div>
              <label htmlFor="siem-ip" className="block text-sm font-semibold text-slate-200">
                Filter IP Internal Sumber (Opsional)
              </label>
              <input
                id="siem-ip"
                type="text"
                value={sourceIp}
                onChange={(event) => setSourceIp(event.target.value)}
                className="font-mono-data mt-1 block min-h-11 w-full rounded-md border border-slate-700 bg-[#060b16] px-3 py-2 text-sm text-white"
              />
            </div>
          </div>
        ) : null}

        <button
          type="submit" data-assistant-action="run" data-assistant-label="Kirim pemindaian ke antrean"
          disabled={submitting}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-teal-500 px-5 py-2 text-sm font-bold text-slate-950 transition hover:bg-teal-400 hover:shadow-[0_0_20px_rgba(20,184,166,0.35)] disabled:opacity-60"
        >
          {submitting ? <ButtonSpinner /> : null}
          <span>
            {submitting
              ? "Memproses Scan & Analisis AI..."
              : "Jalankan Scan & Analisis Sekarang"}
          </span>
        </button>
      </form>

      {error ? (
        <ErrorStatePanel title="Validasi job antrean ditolak" message={error} />
      ) : null}

      {dispatched ? (
        <div role="status" className="space-y-4">
          <div className="rounded-xl border border-emerald-500/45 bg-emerald-950/60 p-4 text-sm text-emerald-100 backdrop-blur-md">
            <p className="font-bold text-emerald-300">
              Scan selesai dijalankan dan dicatat ke log audit.
            </p>
            <p className="font-mono-data mt-1 text-xs text-emerald-200/90">
              Job ID: {dispatched.jobId} | Queue: {dispatched.queueName} | Mode:{" "}
              {dispatched.dispatchMode}
            </p>
          </div>
          <ModuleScanResultCards
            scanResult={dispatched.scanResult}
            aiSummary={dispatched.aiSummary}
          />
        </div>
      ) : null}

      <section className="rounded-xl border border-slate-800 bg-[#0b1220]/90 p-5 backdrop-blur-md">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-white">
            Riwayat Eksekusi Modul ({historyJobs.length})
          </h2>
          <button
            type="button"
            onClick={() => void fetchHistory()}
            className="font-mono-data inline-flex min-h-11 items-center rounded-md border border-slate-700 px-3 text-xs font-semibold text-slate-300 hover:border-teal-400 hover:text-white"
          >
            Muat Ulang
          </button>
        </div>

        {loadingHistory ? (
          <div className="mt-3">
            <LoadingSkeletonRows rows={2} />
          </div>
        ) : historyJobs.length === 0 ? (
          <p className="mt-3 text-xs text-slate-400">
            Belum ada riwayat scan tersimpan di tabel scan_jobs untuk modul ini.
          </p>
        ) : (
          <div className="mt-3 divide-y divide-slate-800/80 text-xs">
            {historyJobs.slice(0, 8).map((job) => (
              <div
                key={job.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5"
              >
                <span className="font-mono-data font-semibold text-teal-300">
                  {job.bullmq_job_id ?? job.id.slice(0, 8)}
                </span>
                <span className="font-mono-data rounded bg-emerald-950 px-2 py-0.5 text-[10px] font-bold text-emerald-300 uppercase">
                  {job.status}
                </span>
                <span className="font-mono-data text-slate-400">
                  {new Date(job.created_at).toLocaleString("id-ID")}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
