"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import type { GeneratedHardeningScript } from "@/app/api/modules/os-hardening/generate-script/route";
import { ButtonSpinner, ErrorStatePanel } from "@/components/ui/state-views";
import type { OsFamily, OsHardeningReport } from "@/features/os-hardening/types";

const DEVICE_ROLE_PRESETS = [
  { label: "Laptop Kerja Pegawai", os: "windows" as OsFamily },
  { label: "PC Keuangan / Data Sensitif", os: "windows" as OsFamily },
  { label: "PC Loket Pelayanan Publik", os: "windows" as OsFamily },
  { label: "Server Aplikasi Linux", os: "linux" as OsFamily },
] as const;

const QUICK_NEED_PROMPTS: Record<OsFamily, string[]> = {
  windows: [
    "Laptop Windows 11 untuk kerja WFH & Wi-Fi publik: aktifkan Defender, blokir PUA, aktifkan Memory Integrity, kunci Firewall 3 profil, dan matikan SMBv1 tanpa mengganggu Zoom/VPN.",
    "PC Keuangan dengan data sensitif: wajibkan enkripsi BitLocker C:, sandi minimal 12 karakter, matikan akun Guest, dan aktifkan PowerShell ScriptBlock Logging.",
    "PC Loket Pelayanan bersama: matikan RDP, aktifkan UAC ketat, nonaktifkan LLMNR di LAN kantor, dan blokir aplikasi tidak dikenal.",
  ],
  linux: [
    "Server web Ubuntu publik: matikan login root SSH, batasi MaxAuthTries 4, aktifkan UFW hanya untuk SSH dan HTTPS, serta aktifkan proteksi SYN Flood.",
    "Server internal instansi: hardening kernel sysctl (ASLR=2, tolak ICMP redirect, dmesg_restrict=1), hapus layanan legacy telnet/ftp, dan rotasi sandi 90 hari.",
  ],
};

function downloadScriptFile(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function OsHardeningPlaybookTab({
  incidentId,
  latestReport,
}: {
  incidentId?: string;
  latestReport?: OsHardeningReport | null;
}) {
  const [targetOs, setTargetOs] = useState<OsFamily>(
    latestReport?.osFamily ?? "windows",
  );
  const [deviceRole, setDeviceRole] = useState<string>("Laptop Kerja Pegawai");
  const [useLatestScan, setUseLatestScan] = useState<boolean>(Boolean(latestReport));
  const [customNeed, setCustomNeed] = useState<string>("");

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generated, setGenerated] = useState<GeneratedHardeningScript | null>(null);

  const [copied, setCopied] = useState(false);
  const [submittingHitl, setSubmittingHitl] = useState(false);
  const [hitlSuccessId, setHitlSuccessId] = useState<string | null>(null);
  const [hitlError, setHitlError] = useState<string | null>(null);

  const failedFromScan =
    useLatestScan && latestReport
      ? latestReport.controls
          .filter((c) => c.status !== "pass")
          .map((c) => ({
            controlId: c.controlId,
            title: c.title,
            remediationCommand: c.remediationCommand,
          }))
      : [];

  async function handleGenerate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setHitlSuccessId(null);
    setHitlError(null);

    const promptText =
      customNeed.trim() ||
      (failedFromScan.length > 0 && latestReport
        ? `Buatkan skrip perbaikan aman untuk menutup ${failedFromScan.length} temuan gagal/peringatan pada perangkat ${latestReport.hostname} (${latestReport.osVersion}).`
        : "");

    if (promptText.length < 5) {
      setError(
        "Tuliskan kebutuhan pengamanan PC Anda atau pilih salah satu contoh kebutuhan di bawah.",
      );
      return;
    }

    setGenerating(true);
    try {
      const res = await fetch("/api/modules/os-hardening/generate-script", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          osFamily: targetOs,
          deviceRole,
          hostname: useLatestScan && latestReport ? latestReport.hostname : undefined,
          customNeed: promptText,
          failedControls: failedFromScan,
        }),
      });

      const body = (await res.json()) as {
        data?: GeneratedHardeningScript;
        error?: { message?: string };
      };

      if (!res.ok || !body.data) {
        setError(body.error?.message ?? "Gagal membuat skrip hardening dengan AI.");
        return;
      }

      setGenerated(body.data);
    } catch {
      setError("Koneksi ke layanan AI Generator Skrip terputus.");
    } finally {
      setGenerating(false);
    }
  }

  async function handleCopyScript() {
    if (!generated) return;
    try {
      await navigator.clipboard.writeText(generated.scriptContent);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be unavailable on non-HTTPS origins.
    }
  }

  async function handleRequestHitl() {
    if (!generated) return;
    setHitlError(null);
    setSubmittingHitl(true);
    try {
      const targetName =
        useLatestScan && latestReport
          ? latestReport.hostname
          : `${deviceRole} (${targetOs.toUpperCase()})`;

      const res = await fetch("/api/approvals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...(incidentId ? { incidentId } : {}),
          actionType: "os_hardening_ai_script",
          targetResource: targetName,
          riskLevel: "medium",
          actionSummary: `Persetujuan penerapan skrip hardening AI (${generated.scriptFileName}) untuk ${targetName}: ${generated.summary}`,
          payload: {
            osFamily: targetOs,
            deviceRole,
            scriptFileName: generated.scriptFileName,
            provider: generated.provider,
          },
        }),
      });

      const body = (await res.json()) as {
        data?: { id: string };
        error?: { message?: string };
      };
      if (!res.ok || !body.data) {
        setHitlError(body.error?.message ?? "Gagal mengajukan persetujuan HITL.");
        return;
      }
      setHitlSuccessId(body.data.id);
    } catch {
      setHitlError("Koneksi ke server persetujuan HITL terputus.");
    } finally {
      setSubmittingHitl(false);
    }
  }

  return (
    <div className="space-y-5">
      <form onSubmit={handleGenerate} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-white">
              AI Generator Skrip Hardening Khusus PC Anda
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Ceritakan kebutuhan komputer pegawai atau server Anda, dan AI akan menyusun
              skrip perbaikan yang aman, ringkas, serta panduan klik manualnya.
            </p>
          </div>

          <div className="inline-flex rounded-lg border border-slate-700 bg-[#060b16] p-1">
            {(
              [
                { id: "windows", label: "Windows (.ps1)" },
                { id: "linux", label: "Linux (.sh)" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTargetOs(opt.id)}
                className={`min-h-9 rounded-md px-3 text-xs font-bold transition ${
                  targetOs === opt.id
                    ? "bg-teal-500 text-slate-950"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Device Role Quick Chips */}
        <div className="flex flex-wrap gap-2">
          {DEVICE_ROLE_PRESETS.map((preset) => {
            const active = deviceRole === preset.label;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setDeviceRole(preset.label);
                  setTargetOs(preset.os);
                }}
                className={`min-h-9 rounded-md border px-3 text-xs font-semibold transition ${
                  active
                    ? "border-teal-400 bg-teal-500/20 text-teal-200"
                    : "border-slate-800 bg-[#060b16] text-slate-400 hover:text-white"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Auto-Link Latest Scan Context if Available */}
        {latestReport ? (
          <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-teal-500/40 bg-teal-950/25 px-3.5 py-2.5 text-xs text-slate-200">
            <input
              type="checkbox"
              checked={useLatestScan}
              onChange={(e) => setUseLatestScan(e.target.checked)}
              className="h-4 w-4 accent-teal-500"
            />
            <span>
              Sesuaikan otomatis dengan hasil scan terakhir pada{" "}
              <strong className="font-mono-data text-teal-300">
                {latestReport.hostname}
              </strong>{" "}
              ({latestReport.failedCount} gagal, {latestReport.warnCount} perlu cek).
            </span>
          </label>
        ) : null}

        {/* Free-Text Custom Need Input */}
        <div>
          <label htmlFor="ai-hardening-need" className="block text-xs font-semibold text-slate-200">
            Kebutuhan Pengamanan Spesifik PC Anda
          </label>
          <textarea
            id="ai-hardening-need"
            rows={3}
            value={customNeed}
            onChange={(e) => setCustomNeed(e.target.value)}
            placeholder="Contoh: Laptop Windows 11 untuk kerja WFH, ingin aktifkan PUA Protection, Memory Integrity, dan kunci Firewall tanpa mengganggu aplikasi Zoom/VPN..."
            className="mt-1.5 block w-full rounded-lg border border-slate-700 bg-[#060b16] p-3 text-xs leading-relaxed text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-none"
          />

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-400">Contoh cepat:</span>
            {QUICK_NEED_PROMPTS[targetOs].map((example, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setCustomNeed(example)}
                className="rounded border border-slate-800 bg-[#060b16] px-2.5 py-1 text-[11px] text-teal-300 transition hover:border-teal-400"
              >
                Skenario {idx + 1}
              </button>
            ))}
          </div>
        </div>

        {error ? (
          <ErrorStatePanel title="Gagal Membuat Skrip AI" message={error} />
        ) : null}

        <button
          type="submit"
          disabled={generating}
          className="inline-flex min-h-12 items-center gap-2 rounded-lg bg-teal-500 px-6 text-xs font-bold text-slate-950 transition hover:bg-teal-400 disabled:opacity-60"
        >
          {generating ? <ButtonSpinner /> : null}
          <span>
            {generating
              ? "AI Sedang Menyusun Skrip Hardening Aman..."
              : "Generate Skrip Sesuai Kebutuhan (AI)"}
          </span>
        </button>
      </form>

      {/* AI Generated Script Output */}
      {generated ? (
        <div className="space-y-4 rounded-xl border border-teal-500/40 bg-[#060b16] p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono-data rounded border border-teal-500/40 bg-teal-950/70 px-2 py-0.5 text-[10px] font-bold text-teal-300 uppercase">
                  AI Generated &bull; {generated.provider} / {generated.modelName}
                </span>
              </div>
              <h3 className="mt-2 text-base font-bold text-white">{generated.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-300">
                {generated.summary}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleCopyScript}
                className="inline-flex min-h-11 items-center rounded-md border border-slate-700 bg-[#0b1220] px-3.5 text-xs font-semibold text-slate-200 hover:border-teal-400"
              >
                {copied ? "Tersalin!" : "Salin Skrip"}
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadScriptFile(generated.scriptFileName, generated.scriptContent)
                }
                className="inline-flex min-h-11 items-center rounded-md bg-teal-500 px-4 text-xs font-bold text-slate-950 hover:bg-teal-400"
              >
                Unduh {generated.scriptFileName}
              </button>
              <button
                type="button"
                disabled={submittingHitl || Boolean(hitlSuccessId)}
                onClick={() => void handleRequestHitl()}
                className="inline-flex min-h-11 items-center gap-2 rounded-md border border-teal-400/60 bg-teal-950/60 px-3.5 text-xs font-bold text-teal-200 hover:bg-teal-900/80 disabled:opacity-60"
              >
                {submittingHitl ? <ButtonSpinner /> : null}
                <span>
                  {hitlSuccessId ? "Diajukan ke HITL" : "Ajukan Persetujuan HITL"}
                </span>
              </button>
            </div>
          </div>

          {hitlError ? (
            <p
              role="alert"
              className="rounded-md border border-rose-500/45 bg-rose-950/50 px-3.5 py-2 text-xs text-rose-200"
            >
              {hitlError}
            </p>
          ) : null}

          {hitlSuccessId ? (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/45 bg-emerald-950/50 p-3.5 text-xs"
            >
              <p className="font-semibold text-emerald-200">
                Skrip AI berhasil diajukan ke Antrean Pimpinan (ID:{" "}
                <code className="font-mono-data">{hitlSuccessId}</code>).
              </p>
              <Link
                href="/dashboard/approvals"
                className="inline-flex min-h-10 items-center rounded-md bg-emerald-500 px-3.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                Buka Antrean HITL &rarr;
              </Link>
            </div>
          ) : null}

          {/* Warnings + Non-IT Manual Steps */}
          <div className="grid gap-3 md:grid-cols-2">
            {generated.warnings.length > 0 ? (
              <div className="rounded-lg border border-amber-500/35 bg-amber-950/35 p-3.5 text-xs">
                <p className="font-bold text-amber-300 uppercase">
                  Perhatian Sebelum Menjalankan
                </p>
                <ul className="mt-1.5 space-y-1 text-amber-200">
                  {generated.warnings.map((w, i) => (
                    <li key={i}>&bull; {w}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {generated.manualSteps.length > 0 ? (
              <div className="rounded-lg border border-slate-800 bg-[#0b1220] p-3.5 text-xs">
                <p className="font-bold text-teal-300 uppercase">
                  Alternatif Langkah Manual (Untuk Pegawai Non-IT)
                </p>
                <ol className="mt-1.5 space-y-1 text-slate-300">
                  {generated.manualSteps.map((step, i) => (
                    <li key={i}>
                      {i + 1}. {step}
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
          </div>

          <pre className="font-mono-data max-h-80 overflow-auto rounded-lg border border-slate-800 bg-[#050a14] p-4 text-xs leading-relaxed text-teal-200">
            {generated.scriptContent}
          </pre>
        </div>
      ) : null}
    </div>
  );
}
