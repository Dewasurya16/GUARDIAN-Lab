"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import type { IncidentOption } from "@/app/dashboard/modules/[module]/malware-workspace";
import { OsHardeningPlaybookTab } from "@/app/dashboard/modules/[module]/os-hardening-playbook-tab";
import {
  OsHardeningReportPanel,
  type HostTelemetryPreview,
} from "@/app/dashboard/modules/[module]/os-hardening-report-panel";
import {
  OsHardeningShieldCanvas,
  type DomainNodeStatus,
  type OsShieldVisualState,
} from "@/components/three/os-hardening-shield-canvas";
import {
  ButtonSpinner,
  ErrorStatePanel,
  LoadingSkeletonRows,
} from "@/components/ui/state-views";
import type {
  AssetProfile,
  OsFamily,
  OsHardeningReport,
} from "@/features/os-hardening/types";
import type { AiScanSummary } from "@/lib/ai/scan-summarizer";

type InputMode = "external_agent" | "live_local" | "policy_playbook";

interface AuditResultState {
  jobId: string;
  scanSourceLabel: string;
  previousScore: number | null;
  hostTelemetry?: HostTelemetryPreview | null;
  rawSnapshot?: string | null;
  report: OsHardeningReport;
  aiSummary: AiScanSummary | null;
}

interface AgentBinaryMetadata {
  available: boolean;
  version?: string;
  sha256: string | null;
  sizeBytes: number;
}

interface ScanHistoryRow {
  id: string;
  bullmq_job_id: string | null;
  status: string;
  created_at: string;
  payload?: Record<string, unknown> | null;
  result?: Record<string, unknown> | null;
}

function compute6DomainStatuses(report: OsHardeningReport | null): DomainNodeStatus[] {
  if (!report) return ["idle", "idle", "idle", "idle", "idle", "idle"];

  const groups =
    report.osFamily === "windows"
      ? [
          ["CIS-WIN-18.9.47"],
          ["CIS-WIN-9.1.1", "CIS-WIN-18.3.1", "CIS-WIN-18.5.4"],
          ["CIS-WIN-18.9.47.2"],
          ["CIS-WIN-18.8.5", "CIS-WIN-2.3.17"],
          ["CIS-WIN-18.9.10", "CIS-WIN-1.1.4", "CIS-WIN-2.3.1.1", "CIS-WIN-18.9.65"],
          ["CIS-WIN-18.9.95"],
        ]
      : [
          ["CIS-LNX-5.2.10", "CIS-LNX-5.2.11", "CIS-LNX-5.2.14"],
          ["CIS-LNX-5.2.7", "CIS-LNX-5.2.6", "CIS-LNX-5.2.20"],
          ["CIS-LNX-3.5.1", "CIS-LNX-2.3.1"],
          ["CIS-LNX-3.1.1", "CIS-LNX-3.2.8", "CIS-LNX-3.2.2", "CIS-LNX-1.5.2"],
          ["CIS-LNX-5.4.1.1"],
          ["CIS-LNX-5.2.4", "CIS-LNX-1.5.5"],
        ];

  return groups.map((ids) => {
    const matched = report.controls.filter((c) => ids.includes(c.controlId));
    if (matched.some((c) => c.status === "fail")) return "fail";
    if (matched.some((c) => c.status === "warn")) return "warn";
    return "pass";
  });
}

export function OsHardeningWorkspace({
  incidents,
}: {
  incidents: IncidentOption[];
}) {
  const [inputMode, setInputMode] = useState<InputMode>("external_agent");
  const [draggingFile, setDraggingFile] = useState(false);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [agentMeta, setAgentMeta] = useState<AgentBinaryMetadata | null>(null);

  // Default "" so HITL auto-creates a dedicated OS Hardening incident.
  const [incidentId, setIncidentId] = useState<string>("");

  const [loading, setLoading] = useState(false);
  const [loadingStage, setLoadingStage] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AuditResultState | null>(null);
  const [fleetAudits, setFleetAudits] = useState<AuditResultState[]>([]);

  const [history, setHistory] = useState<ScanHistoryRow[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const resultSectionRef = useRef<HTMLDivElement | null>(null);

  const fetchHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const res = await fetch("/api/modules/jobs?module=os_hardening", {
        cache: "no-store",
      });
      if (!res.ok) return;
      const body = (await res.json()) as { data?: ScanHistoryRow[] };
      setHistory(body.data ?? []);
    } catch {
      // Supplementary history stays quiet on transient errors.
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    void fetchHistory();
    void (async () => {
      try {
        const res = await fetch(
          "/api/modules/os-hardening/download-agent?target=metadata",
          { cache: "no-store" },
        );
        if (!res.ok) return;
        const body = (await res.json()) as { data?: AgentBinaryMetadata };
        if (body.data) setAgentMeta(body.data);
      } catch {
        // Ignore metadata fetch errors.
      }
    })();
  }, [fetchHistory]);

  function scrollToResult() {
    window.setTimeout(() => {
      resultSectionRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 80);
  }

  function recordAuditIntoFleet(nextAudit: Omit<AuditResultState, "previousScore">) {
    const hostKey = nextAudit.report.hostname.toLowerCase();
    const priorForSameHost = fleetAudits.find(
      (item) => item.report.hostname.toLowerCase() === hostKey,
    );
    const previousScore = priorForSameHost
      ? priorForSameHost.report.complianceScore
      : null;

    const fullEntry: AuditResultState = {
      ...nextAudit,
      previousScore,
    };

    setResult(fullEntry);
    setFleetAudits((prev) => {
      const withoutHost = prev.filter(
        (item) => item.report.hostname.toLowerCase() !== hostKey,
      );
      return [fullEntry, ...withoutHost].slice(0, 12);
    });
  }

  async function handleRunLiveLocalScan() {
    setError(null);
    setLoading(true);
    setLoadingStage(
      "Menjalankan Guardians-OS-Scanner.exe v1.1 (read-only) untuk membaca Defender, Firewall, PUA, Memory Integrity, Port TCP & kebijakan OS...",
    );

    try {
      const res = await fetch("/api/modules/os-hardening/local-scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...(incidentId ? { incidentId } : {}),
          includeAiSummary: true,
        }),
      });

      const body = (await res.json()) as {
        data?: {
          jobId: string;
          hostTelemetry: HostTelemetryPreview;
          report: OsHardeningReport;
          aiSummary: AiScanSummary | null;
        };
        error?: { message?: string };
      };

      if (!res.ok || !body.data) {
        setError(body.error?.message ?? "Gagal memeriksa perangkat lokal.");
        return;
      }

      recordAuditIntoFleet({
        jobId: body.data.jobId,
        scanSourceLabel: "LIVE NATIVE SCANNER (HOST INI)",
        hostTelemetry: body.data.hostTelemetry,
        rawSnapshot: body.data.hostTelemetry.rawSnapshot,
        report: body.data.report,
        aiSummary: body.data.aiSummary,
      });
      void fetchHistory();
      scrollToResult();
    } catch {
      setError("Koneksi ke server GUARDIANS terputus saat memeriksa perangkat.");
    } finally {
      setLoading(false);
      setLoadingStage("");
    }
  }

  async function runSnapshotAudit(params: {
    osFamily: OsFamily;
    assetProfile: AssetProfile;
    hostname: string;
    osVersion: string;
    configSnapshot: string;
    sourceLabel: string;
  }) {
    setError(null);
    setLoading(true);
    setLoadingStage("Mengevaluasi hasil scanner terhadap CIS Benchmark, ISO 27001 & SPBE...");

    try {
      const res = await fetch("/api/modules/os-hardening", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          osFamily: params.osFamily,
          assetProfile: params.assetProfile,
          hostname: params.hostname.trim() || "perangkat-pegawai",
          osVersion:
            params.osVersion.trim() ||
            (params.osFamily === "windows" ? "Windows" : "Linux"),
          configSnapshot: params.configSnapshot,
          packages: [],
          ...(incidentId ? { incidentId } : {}),
          includeAiSummary: true,
        }),
      });

      const body = (await res.json()) as {
        data?: {
          jobId: string;
          report: OsHardeningReport;
          aiSummary: AiScanSummary | null;
        };
        error?: { message?: string };
      };

      if (!res.ok || !body.data) {
        setError(body.error?.message ?? "Gagal memproses laporan snapshot OS.");
        return;
      }

      recordAuditIntoFleet({
        jobId: body.data.jobId,
        scanSourceLabel: params.sourceLabel,
        hostTelemetry: null,
        rawSnapshot: params.configSnapshot,
        report: body.data.report,
        aiSummary: body.data.aiSummary,
      });
      void fetchHistory();
      scrollToResult();
    } catch {
      setError("Gagal menghubungi endpoint audit OS Hardening.");
    } finally {
      setLoading(false);
      setLoadingStage("");
    }
  }

  async function processRawSnapshotText(text: string, labelOrigin: string) {
    if (text.trim().length < 15) {
      setError("Isi snapshot kosong atau belum berasal dari GUARDIANS Scanner.");
      return;
    }

    const hostMatch = text.match(/^\s*Hostname\s*[:=]\s*([^\r\n]+)/im);
    const osMatch = text.match(/^\s*OSVersion\s*[:=]\s*([^\r\n]+)/im);
    const detectedHostname = hostMatch?.[1]?.trim() || "perangkat-pegawai";
    const detectedOsVersion = osMatch?.[1]?.trim() || "";

    let detectedFamily: OsFamily = "windows";
    if (
      /ubuntu|debian|linux|centos|rocky|rhel/i.test(detectedOsVersion) ||
      /permitrootlogin|tcp_syncookies|ufw status/i.test(text)
    ) {
      detectedFamily = "linux";
    }

    const detectedProfile: AssetProfile = /server/i.test(detectedOsVersion)
      ? "server"
      : "workstation";

    await runSnapshotAudit({
      osFamily: detectedFamily,
      assetProfile: detectedProfile,
      hostname: detectedHostname,
      osVersion:
        detectedOsVersion ||
        (detectedFamily === "windows" ? "Windows Workstation" : "Linux Workstation"),
      configSnapshot: text,
      sourceLabel: labelOrigin,
    });
  }

  async function processUploadedSnapshotFile(file: File) {
    if (file.size > 512 * 1024) {
      setError("Ukuran file snapshot maksimal 512 KB (berkas .txt/.conf).");
      return;
    }
    const text = await file.text();
    setUploadedFileName(file.name);
    await processRawSnapshotText(text, `SCANNER LUAR BROWSER: ${file.name}`);
  }

  async function handlePasteFromClipboard() {
    setError(null);
    if (!navigator.clipboard?.readText) {
      setError(
        "Browser membatasi akses Clipboard otomatis pada alamat ini. Silakan unggah file guardians-snapshot-*.txt dari Desktop.",
      );
      return;
    }

    try {
      const clipText = await navigator.clipboard.readText();
      if (!clipText || clipText.trim().length < 15) {
        setError(
          "Clipboard masih kosong. Jalankan Guardians-OS-Scanner.exe terlebih dahulu agar hasilnya otomatis tersalin ke Clipboard.",
        );
        return;
      }
      setUploadedFileName("Clipboard Windows");
      await processRawSnapshotText(clipText, "TEMPEL CLIPBOARD SCANNER");
    } catch {
      setError(
        "Izin baca Clipboard ditolak browser. Izinkan akses Clipboard atau unggah file dari Desktop.",
      );
    }
  }

  async function handleFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    await processUploadedSnapshotFile(file);
    event.target.value = "";
  }

  async function handleFileDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDraggingFile(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      await processUploadedSnapshotFile(file);
    }
  }

  function handleRestoreHistory(row: ScanHistoryRow) {
    const savedReport = row.result?.report as OsHardeningReport | undefined;
    if (!savedReport?.executiveBrief) return;
    const savedAi = (row.result?.aiSummary as AiScanSummary | null | undefined) ?? null;

    setResult({
      jobId: row.bullmq_job_id ?? row.id,
      scanSourceLabel: "RIWAYAT AUDIT TERSIMPAN",
      previousScore: null,
      hostTelemetry: null,
      rawSnapshot: null,
      report: savedReport,
      aiSummary: savedAi,
    });
    scrollToResult();
  }

  // Derive live 3D OS Fortress Shield state from scanning / real audit / playbook simulator
  let shieldState: OsShieldVisualState = "idle";
  let shieldScore: number | null = null;
  let shieldHost: string | null = null;

  if (loading) {
    shieldState = "scanning";
  } else if (result) {
    shieldScore = result.report.complianceScore;
    shieldHost = result.report.hostname;
    shieldState =
      result.report.executiveBrief.readinessStatus === "siap_operasi"
        ? "secure"
        : result.report.executiveBrief.readinessStatus === "perlu_perbaikan"
          ? "warning"
          : "critical";
  }

  const domainStatuses = compute6DomainStatuses(result?.report ?? null);

  const fleetAverageScore =
    fleetAudits.length > 0
      ? Math.round(
          fleetAudits.reduce((sum, item) => sum + item.report.complianceScore, 0) /
            fleetAudits.length,
        )
      : null;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* =====================================================================
       * SPLIT HERO WITH REACTIVE THREE.JS 3D OS FORTRESS SHIELD
       * ===================================================================== */}
      <section className="rounded-2xl border border-slate-800 bg-[#0b1220]/95 p-5 sm:p-6">
        <div className="grid items-center gap-6 lg:grid-cols-12">
          {/* Left: Executive Context, Live Posture Strip & Primary Actions */}
          <div className="space-y-5 lg:col-span-7">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono-data rounded border border-teal-500/40 bg-teal-950/60 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-teal-300 uppercase">
                  Modul 05 // OS Hardening Fortress
                </span>
                <span className="font-mono-data rounded border border-slate-700 bg-[#060b16] px-2.5 py-0.5 text-[10px] font-semibold text-slate-300 uppercase">
                  CIS Benchmark &bull; ISO 27001 &bull; SPBE
                </span>
                <span className="font-mono-data rounded-full border border-sky-400/40 bg-sky-950/60 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-sky-300 uppercase">
                  + Host Forensics (DFIR)
                </span>
              </div>

              <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                Perisai Keamanan &amp; Forensik Host Instansi
              </h1>
              <p className="text-sm leading-relaxed text-slate-300">
                Audit menyeluruh di luar browser menggunakan{" "}
                <strong className="text-white">Guardians-OS-Scanner.exe v1.2</strong> (100%
                read-only), pantau kesehatan 6 domain keamanan + forensik cepat DFIR
                (Persistence, Admin Lokal, Koneksi Aktif, Event Log), susun skrip AI per PC, dan
                kelola persetujuan Pimpinan (HITL).
              </p>
            </div>

            {/* 3 Clean Posture KPI Mini-Cards */}
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-lg border border-slate-800 bg-[#060b16] p-3">
                <p className="font-mono-data text-[10px] font-semibold text-slate-400 uppercase">
                  Skor Terakhir
                </p>
                <p className="font-mono-data mt-1 text-xl font-black text-white tabular-nums">
                  {result ? `${result.report.complianceScore}/100` : "--"}
                </p>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#060b16] p-3">
                <p className="font-mono-data text-[10px] font-semibold text-slate-400 uppercase">
                  Perangkat Diuji
                </p>
                <p className="font-mono-data mt-1 text-xl font-black text-teal-300 tabular-nums">
                  {fleetAudits.length}
                </p>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#060b16] p-3">
                <p className="font-mono-data text-[10px] font-semibold text-slate-400 uppercase">
                  Rata-Rata Unit
                </p>
                <p className="font-mono-data mt-1 text-xl font-black text-sky-300 tabular-nums">
                  {fleetAverageScore !== null ? `${fleetAverageScore}%` : "--"}
                </p>
              </div>
            </div>

            {/* Optional Incident Linker (No duplicate Download / Scan buttons here!) */}
            {incidents.length > 0 ? (
              <div className="max-w-xs">
                <label
                  htmlFor="hero-incident-link"
                  className="block text-[11px] font-semibold text-slate-400"
                >
                  Tautan Insiden untuk Persetujuan HITL
                </label>
                <select
                  id="hero-incident-link"
                  value={incidentId}
                  onChange={(e) => setIncidentId(e.target.value)}
                  className="mt-1 block min-h-11 w-full rounded-lg border border-slate-700 bg-[#060b16] px-3 text-xs text-slate-200"
                >
                  <option value="">HITL: Buat Insiden Baru Otomatis</option>
                  {incidents.map((inc) => (
                    <option key={inc.id} value={inc.id}>
                      {inc.code} | {inc.title}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>

          {/* Right: Interactive Three.js 3D OS Fortress Shield */}
          <div className="lg:col-span-5">
            <OsHardeningShieldCanvas
              state={shieldState}
              score={shieldScore}
              hostname={shieldHost}
              domainStatuses={domainStatuses}
            />
          </div>
        </div>
      </section>

      {/* Multi-Device Unit Recap Strip */}
      {fleetAudits.length > 1 ? (
        <section
          aria-label="Rekap Kepatuhan Unit Kerja"
          className="rounded-xl border border-teal-500/35 bg-[#071521] p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-mono-data text-[11px] font-bold text-teal-300 uppercase">
                Rekap Multi-Perangkat ({fleetAudits.length} Perangkat Diperiksa)
              </p>
              <p className="mt-0.5 text-xs text-slate-300">
                Rata-rata skor unit:{" "}
                <strong className="font-mono-data text-white">
                  {fleetAverageScore}/100
                </strong>{" "}
                &bull; Klik perangkat untuk berpindah laporan:
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {fleetAudits.map((entry) => {
                const active = result?.jobId === entry.jobId;
                return (
                  <button
                    key={entry.jobId}
                    type="button"
                    onClick={() => setResult(entry)}
                    className={`font-mono-data inline-flex min-h-9 items-center gap-2 rounded-md border px-3 text-xs font-bold transition ${
                      active
                        ? "border-teal-400 bg-teal-500 text-slate-950"
                        : "border-slate-700 bg-[#060b16] text-slate-200 hover:border-teal-400"
                    }`}
                  >
                    <span>{entry.report.hostname}</span>
                    <span>({entry.report.complianceScore})</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      ) : null}

      {/* =====================================================================
       * CLEAN 3-TAB ACTION WORKSPACE
       * ===================================================================== */}
      <section className="overflow-hidden rounded-2xl border border-slate-800 bg-[#0b1220]/95">
        <div
          role="tablist"
          aria-label="Pilih fitur OS Hardening"
          className="grid border-b border-slate-800 bg-[#060b16] sm:grid-cols-3"
        >
          {(
            [
              {
                id: "external_agent",
                title: "1. Scanner Luar Browser (.exe)",
                subtitle: "Unduh, jalankan di PC pegawai & tempel 1-klik",
              },
              {
                id: "live_local",
                title: "2. Scan Host Ini (Live)",
                subtitle: "Periksa langsung komputer tempat GUARDIANS berjalan",
              },
              {
                id: "policy_playbook",
                title: "3. AI Generator Skrip PC",
                subtitle: "Buat skrip hardening khusus sesuai kebutuhan PC dengan AI",
              },
            ] as const
          ).map((tab) => {
            const active = inputMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setInputMode(tab.id);
                  setError(null);
                }}
                className={`flex min-h-14 flex-col items-start justify-center border-b-2 px-5 py-3 text-left transition ${
                  active
                    ? "border-teal-400 bg-[#0b1220] text-white"
                    : "border-transparent text-slate-400 hover:bg-slate-900/50 hover:text-slate-200"
                }`}
              >
                <span className="text-xs font-bold">{tab.title}</span>
                <span className="mt-0.5 text-[11px] text-slate-400">{tab.subtitle}</span>
              </button>
            );
          })}
        </div>

        <div className="p-5 sm:p-6">
          {/* TAB 1: EXTERNAL .EXE SCANNER + 1-CLICK CLIPBOARD OR UPLOAD */}
          {inputMode === "external_agent" ? (
            <div className="grid gap-5 md:grid-cols-2">
              <div className="flex flex-col justify-between space-y-4 rounded-xl border border-slate-800 bg-[#060b16] p-5">
                <div className="space-y-3">
                  <span className="font-mono-data inline-block rounded border border-emerald-500/40 bg-emerald-950/60 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300 uppercase">
                    v1.1 &bull; Read-Only &bull; Auto-Copy Clipboard
                  </span>
                  <h2 className="text-base font-bold text-white">
                    Langkah 1: Jalankan Scanner di Komputer Pegawai
                  </h2>
                  <p className="text-xs leading-relaxed text-slate-300">
                    Klik kanan <strong className="text-white">Guardians-OS-Scanner.exe</strong>{" "}
                    &rarr; <em>Run as administrator</em> agar BitLocker &amp; kebijakan sandi
                    ikut terbaca penuh. Hasilnya otomatis tersalin ke <strong>Clipboard</strong>{" "}
                    dan tersimpan ke <strong>Desktop</strong>.
                  </p>

                  {agentMeta?.sha256 ? (
                    <div className="rounded border border-slate-800 bg-[#050a14] px-3 py-2">
                      <p className="font-mono-data text-[10px] font-semibold text-slate-400 uppercase">
                        Sidik Jari Integritas Binary (SHA-256)
                      </p>
                      <p className="font-mono-data mt-0.5 truncate text-[11px] text-teal-300">
                        {agentMeta.sha256}
                      </p>
                    </div>
                  ) : null}
                </div>

                <div className="space-y-2.5 pt-1">
                  <a
                    href="/api/modules/os-hardening/download-agent?target=windows-exe"
                    download="Guardians-OS-Scanner.exe"
                    className="inline-flex min-h-12 w-full items-center justify-center rounded-lg bg-teal-500 px-4 text-xs font-bold text-slate-950 transition hover:bg-teal-400"
                  >
                    Unduh Guardians-OS-Scanner.exe (Windows 10/11)
                  </a>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <a
                      href="/api/modules/os-hardening/download-agent?target=windows-ps1"
                      download="guardians-selfcheck-windows.ps1"
                      className="font-mono-data text-teal-300 hover:underline"
                    >
                      PowerShell (.ps1)
                    </a>
                    <a
                      href="/api/modules/os-hardening/download-agent?target=linux-sh"
                      download="guardians-selfcheck-linux.sh"
                      className="font-mono-data text-teal-300 hover:underline"
                    >
                      Linux Scanner (.sh)
                    </a>
                    <a
                      href="/api/modules/os-hardening/download-agent?target=windows-source"
                      download="GuardiansScanner.cs"
                      className="font-mono-data text-slate-400 hover:text-white hover:underline"
                    >
                      Kode Sumber (.cs)
                    </a>
                  </div>
                </div>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDraggingFile(true);
                }}
                onDragLeave={() => setDraggingFile(false)}
                onDrop={handleFileDrop}
                className={`flex flex-col justify-between space-y-4 rounded-xl border-2 border-dashed p-5 transition ${
                  draggingFile
                    ? "border-teal-400 bg-teal-950/30"
                    : "border-slate-700 bg-[#060b16]"
                }`}
              >
                <div className="space-y-2">
                  <span className="font-mono-data inline-block rounded border border-sky-500/40 bg-sky-950/60 px-2.5 py-0.5 text-[10px] font-bold text-sky-300 uppercase">
                    Tanpa Cari File &bull; 1-Klik
                  </span>
                  <h2 className="text-base font-bold text-white">
                    Langkah 2: Tempel dari Clipboard atau Unggah File
                  </h2>
                  <p className="text-xs leading-relaxed text-slate-300">
                    Setelah jendela scanner selesai berjalan, cukup klik{" "}
                    <strong className="text-white">Tempel Hasil dari Clipboard</strong> di bawah
                    (atau tarik file `guardians-snapshot-*.txt` dari Desktop).
                  </p>
                  {uploadedFileName ? (
                    <p className="font-mono-data rounded bg-emerald-950/50 px-3 py-1.5 text-xs text-emerald-300">
                      Sumber terakhir diproses: {uploadedFileName}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void handlePasteFromClipboard()}
                    className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-teal-500 px-4 text-xs font-bold text-slate-950 transition hover:bg-teal-400 disabled:opacity-60"
                  >
                    {loading ? <ButtonSpinner /> : null}
                    <span>Tempel Hasil dari Clipboard (1-Klik)</span>
                  </button>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".txt,.conf,.cfg,.log"
                    onChange={handleFileInputChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-slate-700 bg-[#0b1220] px-4 text-xs font-semibold text-slate-200 transition hover:border-teal-400 disabled:opacity-60"
                  >
                    Atau Pilih File Snapshot (.txt) dari Desktop
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {/* TAB 2: DIRECT LIVE LOCAL HOST SCAN */}
          {inputMode === "live_local" ? (
            <div className="flex flex-col items-start justify-between gap-5 sm:flex-row sm:items-center">
              <div className="max-w-xl space-y-2">
                <span className="font-mono-data inline-flex items-center gap-2 rounded border border-emerald-500/40 bg-emerald-950/60 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300 uppercase">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  Native Guardians-OS-Scanner.exe v1.1 (Read-Only)
                </span>
                <h2 className="text-lg font-bold text-white">
                  Periksa Langsung Komputer yang Menjalankan GUARDIANS Ini
                </h2>
                <p className="text-sm leading-relaxed text-slate-300">
                  Cocok untuk demo langsung di hadapan juri atau mengaudit server tempat
                  GUARDIANS berjalan. Membaca Defender, Firewall 3 profil, PUA Protection,
                  Memory Integrity (HVCI), SMBv1, UAC, RDP, dan Port TCP terbuka secara nyata.
                </p>
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={() => void handleRunLiveLocalScan()}
                className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2.5 rounded-lg bg-teal-500 px-6 text-sm font-bold text-slate-950 transition hover:bg-teal-400 disabled:opacity-60"
              >
                {loading ? <ButtonSpinner /> : null}
                <span>
                  {loading ? "Sedang Memeriksa..." : "Periksa Host Ini Sekarang"}
                </span>
              </button>
            </div>
          ) : null}

          {/* TAB 3: AI HARDENING SCRIPT GENERATOR TAILORED TO EACH PC */}
          {inputMode === "policy_playbook" ? (
            <OsHardeningPlaybookTab
              incidentId={incidentId || undefined}
              latestReport={result?.report ?? null}
            />
          ) : null}

          {error ? (
            <div className="mt-4">
              <ErrorStatePanel
                title="Pemeriksaan Tidak Dapat Diselesaikan"
                message={error}
                onRetry={
                  inputMode === "live_local"
                    ? () => void handleRunLiveLocalScan()
                    : undefined
                }
              />
            </div>
          ) : null}
        </div>
      </section>

      {/* Auto-Scrolled Result Area */}
      <div ref={resultSectionRef}>
        {loading ? (
          <div className="rounded-xl border border-slate-800 bg-[#0b1220]/95 p-6">
            <div className="mb-3 flex items-center gap-2.5 text-xs font-bold text-teal-300">
              <ButtonSpinner />
              <span>{loadingStage || "Memproses audit keamanan OS..."}</span>
            </div>
            <LoadingSkeletonRows rows={3} />
          </div>
        ) : result ? (
          <OsHardeningReportPanel
            key={result.jobId}
            report={result.report}
            aiSummary={result.aiSummary}
            hostTelemetry={result.hostTelemetry}
            rawSnapshot={result.rawSnapshot}
            scanSourceLabel={result.scanSourceLabel}
            previousScore={result.previousScore}
            incidentId={incidentId || undefined}
            jobId={result.jobId}
          />
        ) : null}
      </div>

      {/* Quiet Collapsible Saved Audit History */}
      {!loadingHistory && history.length > 0 ? (
        <details className="rounded-xl border border-slate-800 bg-[#0b1220]/90 p-4">
          <summary className="flex cursor-pointer items-center justify-between text-xs font-bold text-slate-300">
            <span>Riwayat Audit Tersimpan ({history.length})</span>
            <span className="font-mono-data text-[11px] font-normal text-teal-400">
              Klik untuk buka
            </span>
          </summary>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {history.slice(0, 6).map((item) => {
              const savedReport = item.result?.report as OsHardeningReport | undefined;
              const hostLabel =
                savedReport?.hostname ??
                (typeof item.payload?.hostname === "string"
                  ? item.payload.hostname
                  : item.bullmq_job_id ?? item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!savedReport?.executiveBrief}
                  onClick={() => handleRestoreHistory(item)}
                  className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#060b16] px-3 py-2 text-left text-xs hover:border-teal-400 disabled:opacity-60"
                >
                  <div className="min-w-0">
                    <p className="font-mono-data truncate font-bold text-white">
                      {hostLabel}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {new Date(item.created_at).toLocaleString("id-ID")}
                    </p>
                  </div>
                  {savedReport ? (
                    <span className="font-mono-data rounded bg-teal-950 px-2 py-0.5 font-bold text-teal-300">
                      {savedReport.complianceScore}/100
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </details>
      ) : null}
    </div>
  );
}
