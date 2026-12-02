"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ApprovalStatusBadge,
  ClassificationBadge,
  IncidentStatusBadge,
  SeverityBadge,
} from "@/components/ui/badges";
import {
  ButtonSpinner,
  EmptyStatePanel,
  ErrorStatePanel,
  LoadingSkeletonRows,
} from "@/components/ui/state-views";
import type {
  ApprovalRecord,
  AuditLogRecord,
  IncidentRecord,
} from "@/features/soc-workspace/types";

interface TriageApiResult {
  incidentId?: string;
  classification: string;
  routedProvider: string;
  routedModel: string;
  fallbackUsed: boolean;
  riskScore: number;
  recommendedSeverity: string;
  summary: string;
  recommendedActions: Array<{
    actionType: string;
    targetResource: string;
    rationale: string;
    requiresHumanApproval: boolean;
  }>;
  requiresApproval: boolean;
}

interface IncidentDetailClientProps {
  incident: IncidentRecord;
  approvals: ApprovalRecord[];
  auditLogs: AuditLogRecord[];
}

export function IncidentDetailClient({
  incident,
  approvals,
  auditLogs,
}: IncidentDetailClientProps) {
  const [iocInput, setIocInput] = useState("");
  const [triaging, setTriaging] = useState(false);
  const [triageError, setTriageError] = useState<string | null>(null);
  const [triageResult, setTriageResult] = useState<TriageApiResult | null>(null);

  function handleExportJson() {
    const payload = {
      exportedAt: new Date().toISOString(),
      service: "GUARDIANS Super App",
      incident,
      latestTriage: triageResult,
      approvals,
      auditLogs,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${incident.code.toLowerCase()}-report.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function handlePrintPdf() {
    window.print();
  }

  async function handleRunTriage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTriageError(null);
    setTriaging(true);

    try {
      const iocs = iocInput
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean)
        .map((value) => ({
          iocType: /^\d{1,3}(\.\d{1,3}){3}$/.test(value)
            ? "ip"
            : /^[a-fA-F0-9]{64}$/.test(value)
              ? "sha256"
              : value.startsWith("http://") || value.startsWith("https://")
                ? "url"
                : value.includes("@")
                  ? "email"
                  : "domain",
          value,
        }));

      const response = await fetch("/api/triage", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          incidentId: incident.id,
          title: incident.title,
          description: incident.description,
          sourceModule: incident.sourceModule,
          classification: incident.dataClassification,
          iocs,
        }),
      });

      const body = (await response.json()) as {
        data?: TriageApiResult;
        error?: { message?: string };
      };

      if (!response.ok || !body.data) {
        throw new Error(body.error?.message ?? "Gagal menjalankan AI Triage.");
      }

      setTriageResult(body.data);
    } catch (err) {
      setTriageError(
        err instanceof Error ? err.message : "Terjadi gangguan saat memanggil /api/triage.",
      );
    } finally {
      setTriaging(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/dashboard/incidents"
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-700 bg-[#0b1220] px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:border-teal-400/60 hover:text-white"
        >
          &larr; Kembali ke Daftar Insiden
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex min-h-11 items-center rounded-lg border border-slate-700 bg-[#0b1220] px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:border-teal-400/60 hover:text-white"
          >
            Unduh Laporan JSON
          </button>
          <button
            type="button"
            onClick={handlePrintPdf}
            className="inline-flex min-h-11 items-center rounded-lg border border-teal-500/45 bg-teal-950/60 px-3.5 py-2 text-xs font-bold text-teal-200 transition hover:bg-teal-900/70"
          >
            Cetak / Simpan PDF
          </button>
          <span className="font-mono-data pl-2 text-xs font-bold text-teal-300">
            {incident.code}
          </span>
        </div>
      </div>

      {/* Incident Header Card */}
      <section className="rounded-xl border border-slate-800 bg-[#0b1220]/95 p-6 backdrop-blur-md">
        <div className="flex flex-wrap items-center gap-2">
          <SeverityBadge severity={incident.severity} />
          <IncidentStatusBadge status={incident.status} />
          <ClassificationBadge classification={incident.dataClassification} />
          <span className="font-mono-data rounded-md border border-slate-700 bg-[#060b16] px-2.5 py-0.5 text-xs text-slate-300">
            Modul: {incident.sourceModule}
          </span>
        </div>
        <h1 className="mt-3 text-2xl font-bold tracking-tight text-white">
          {incident.title}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-300">
          {incident.description}
        </p>
        <p className="font-mono-data mt-4 text-xs text-slate-500">
          ID: {incident.id} | Dibuat: {new Date(incident.createdAt).toLocaleString("id-ID")}
        </p>
      </section>

      {/* Live AI Triage Runner */}
      <section className="rounded-xl border border-teal-500/35 bg-[#071521]/90 p-6 backdrop-blur-md">
        <p className="font-mono-data text-xs font-bold tracking-[0.18em] text-teal-300 uppercase">
          LangGraph.js // Live AI Triage
        </p>
        <h2 className="mt-1 text-lg font-bold text-white">
          Analisis Triage Otomatis (Groq / OpenRouter)
        </h2>
        <p className="mt-1 text-sm text-slate-400">
          Jalankan alur triage AI untuk menghitung skor risiko, mengekstrak rekomendasi
          tindakan, dan menentukan kebutuhan persetujuan HITL.
        </p>

        <form onSubmit={handleRunTriage} className="mt-4 flex flex-col gap-3 sm:flex-row">
          <input
            type="text"
            value={iocInput}
            onChange={(e) => setIocInput(e.target.value)}
            placeholder="Opsional: masukkan IOC dipisah koma (mis. 203.0.113.5, login-palsu.xyz)"
            aria-label="Daftar IOC opsional"
            className="font-mono-data min-h-11 flex-1 rounded-lg border border-slate-700 bg-[#060b16] px-3.5 py-2 text-sm text-white placeholder:text-slate-500"
          />
          <button
            type="submit"
            disabled={triaging}
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-teal-500 px-5 py-2 text-sm font-bold text-slate-950 transition hover:bg-teal-400 hover:shadow-[0_0_20px_rgba(20,184,166,0.35)] disabled:opacity-60"
          >
            {triaging ? <ButtonSpinner /> : null}
            <span>{triaging ? "Memproses AI Triage..." : "Jalankan AI Triage"}</span>
          </button>
        </form>

        {triaging ? (
          <div className="mt-4">
            <LoadingSkeletonRows rows={3} />
          </div>
        ) : null}

        {triageError ? (
          <div className="mt-4">
            <ErrorStatePanel title="Eksekusi AI Triage gagal" message={triageError} />
          </div>
        ) : null}

        {triageResult ? (
          <div className="mt-5 space-y-4 rounded-xl border border-teal-500/40 bg-[#060b16] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono-data rounded bg-teal-950 px-2.5 py-1 text-xs font-bold text-teal-300">
                  Skor Risiko: {triageResult.riskScore}/100
                </span>
                <span className="font-mono-data rounded bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-200 uppercase">
                  Severity: {triageResult.recommendedSeverity}
                </span>
                {triageResult.requiresApproval ? (
                  <span className="font-mono-data rounded bg-amber-950 px-2.5 py-1 text-xs font-bold text-amber-300">
                    WAJIB PERSETUJUAN HITL
                  </span>
                ) : null}
              </div>
              <span className="font-mono-data text-xs text-slate-400">
                Model: {triageResult.routedProvider} / {triageResult.routedModel}
              </span>
            </div>

            <p className="text-sm leading-relaxed text-slate-100">{triageResult.summary}</p>

            {triageResult.recommendedActions.length > 0 ? (
              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-400 uppercase">
                  Rekomendasi Tindakan
                </p>
                {triageResult.recommendedActions.map((act, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-slate-800 bg-[#0b1220] p-3 text-xs"
                  >
                    <p className="font-mono-data font-bold text-teal-300">
                      {act.actionType} &rarr; {act.targetResource}
                    </p>
                    <p className="mt-1 text-slate-300">{act.rationale}</p>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* Related Approvals & Audit Logs */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-800 bg-[#0b1220]/90 p-5">
          <h2 className="text-base font-bold text-white">
            Permintaan Persetujuan HITL ({approvals.length})
          </h2>
          {approvals.length === 0 ? (
            <div className="mt-3">
              <EmptyStatePanel
                title="Belum ada permintaan HITL"
                description="Aksi berisiko tinggi (blokir IP, isolasi host, remediasi OS) akan muncul di sini untuk disetujui analis."
              />
            </div>
          ) : (
            <div className="mt-3 space-y-2.5">
              {approvals.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-slate-800 bg-[#060b16] p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">{item.actionSummary}</span>
                    <ApprovalStatusBadge status={item.status} />
                  </div>
                  <p className="font-mono-data mt-1 text-slate-400">
                    Target: {item.targetResource}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-800 bg-[#0b1220]/90 p-5">
          <h2 className="text-base font-bold text-white">
            Jejak Audit Insiden ({auditLogs.length})
          </h2>
          {auditLogs.length === 0 ? (
            <div className="mt-3">
              <EmptyStatePanel
                title="Belum ada jejak audit spesifik"
                description="Setiap eksekusi scanner atau keputusan HITL pada insiden ini akan tercatat otomatis."
              />
            </div>
          ) : (
            <div className="mt-3 space-y-2.5">
              {auditLogs.slice(0, 10).map((log) => (
                <div
                  key={log.id}
                  className="rounded-lg border border-slate-800 bg-[#060b16] p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-data font-bold text-teal-300">
                      {log.action}
                    </span>
                    <span className="font-mono-data text-[11px] text-slate-500">
                      {new Date(log.createdAt).toLocaleString("id-ID")}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-400">
                    Resource: {log.resourceType} ({log.resourceId ?? "-"})
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
