import Link from "next/link";
import { CyberShieldCanvas } from "@/components/three/cyber-shield-canvas";
import {
  ApprovalStatusBadge,
  ClassificationBadge,
  IncidentStatusBadge,
  SeverityBadge,
} from "@/components/ui/badges";
import { EmptyStatePanel } from "@/components/ui/state-views";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";

export const dynamic = "force-dynamic";

export default async function DashboardOverviewPage() {
  const repo = getSocWorkspaceRepository();
  const [metrics, recentIncidents, pendingApprovals] = await Promise.all([
    repo.getOverviewMetrics(),
    repo.listIncidents(),
    repo.listApprovals("pending"),
  ]);

  const topIncidents = recentIncidents.slice(0, 5);
  const topApprovals = pendingApprovals.slice(0, 4);

  return (
    <div className="space-y-6">
      {/* Header + Action Strip */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-teal-400 uppercase">
            Command Center Overview
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Ringkasan Operasi SOC
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Pantau insiden aktif, antrean keputusan HITL, serta kepatuhan kedaulatan model AI
            instansi.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href="/dashboard/incidents"
            className="inline-flex min-h-11 items-center rounded-lg bg-teal-500 px-4 py-2 text-sm font-bold text-slate-950 transition hover:bg-teal-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300"
          >
            Kelola Insiden
          </Link>
          <Link
            href="/dashboard/modules/osint-phishing"
            className="inline-flex min-h-11 items-center rounded-lg border border-slate-700 bg-slate-900/90 px-4 py-2 text-sm font-semibold text-slate-100 transition hover:border-teal-400 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400"
          >
            Buka Scanner OSINT
          </Link>
        </div>
      </div>

      {/* KPI Metrics Row */}
      <section
        aria-label="Metrik operasional SOC"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <div className="rounded-xl border border-slate-800 bg-[#0b1220]/90 p-4 backdrop-blur-md">
          <p className="font-mono-data text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
            Insiden Terbuka
          </p>
          <p className="tabular-nums font-mono-data mt-2 text-3xl font-bold text-white">
            {metrics.openIncidents}
          </p>
          <p className="mt-1 text-xs text-slate-400">Open, triage, investigasi, HITL</p>
        </div>

        <div className="rounded-xl border border-red-500/35 bg-[#160b12]/90 p-4 backdrop-blur-md">
          <p className="font-mono-data text-[11px] font-semibold tracking-wider text-red-300 uppercase">
            Insiden Kritis Aktif
          </p>
          <p className="tabular-nums font-mono-data mt-2 text-3xl font-bold text-red-400">
            {metrics.criticalIncidents}
          </p>
          <p className="mt-1 text-xs text-slate-400">Prioritas eskalasi segera</p>
        </div>

        <div className="rounded-xl border border-amber-500/35 bg-[#17120a]/90 p-4 backdrop-blur-md">
          <p className="font-mono-data text-[11px] font-semibold tracking-wider text-amber-300 uppercase">
            Menunggu HITL
          </p>
          <p className="tabular-nums font-mono-data mt-2 text-3xl font-bold text-amber-400">
            {metrics.pendingApprovals}
          </p>
          <p className="mt-1 text-xs text-slate-400">Aksi berisiko menunggu keputusan</p>
        </div>

        <div className="rounded-xl border border-teal-500/35 bg-[#08171a]/90 p-4 backdrop-blur-md">
          <p className="font-mono-data text-[11px] font-semibold tracking-wider text-teal-300 uppercase">
            Total Jejak Audit
          </p>
          <p className="tabular-nums font-mono-data mt-2 text-3xl font-bold text-teal-400">
            {metrics.totalAuditLogs}
          </p>
          <p className="mt-1 text-xs text-slate-400">Append-only via service_role</p>
        </div>
      </section>

      {/* Interactive 3D Sovereign Perimeter + Hybrid Policy Grid */}
      <section className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <CyberShieldCanvas
            compact
            heightClassName="h-[245px]"
            caption="Status 3D Reaktor Hybrid: Inti Ollama Lokal aktif, 4 modul sensor terhubung."
          />
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#0b1220]/90 p-5 backdrop-blur-md lg:col-span-7">
          <div>
            <p className="font-mono-data text-xs font-semibold tracking-wider text-teal-400 uppercase">
              Hybrid Model Router Policy
            </p>
            <h2 className="mt-1 text-lg font-bold text-white">
              Status Penegakan Kedaulatan Data Real-Time
            </h2>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-red-500/35 bg-red-950/35 p-3.5">
              <p className="font-mono-data text-xs font-bold text-red-300">
                INTERNAL_SENSITIVE
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                Terkunci ke Ollama lokal (fail-closed). IP RFC1918 &amp; domain internal otomatis
                dieskalasi ke lokal.
              </p>
            </div>
            <div className="rounded-lg border border-sky-500/35 bg-sky-950/35 p-3.5">
              <p className="font-mono-data text-xs font-bold text-sky-300">PUBLIC_IOC</p>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                Dual-ready Gemini atau Groq dengan fallback otomatis ke Ollama lokal saat terjadi
                gangguan.
              </p>
            </div>
            <div className="rounded-lg border border-teal-500/35 bg-teal-950/35 p-3.5">
              <p className="font-mono-data text-xs font-bold text-teal-300">
                ZERO SHELL EXEC
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                Semua tool AI divalidasi Zod tanpa shell exec. Scan berat melalui antrean BullMQ
                terisolasi.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Two-Column Priority Panels */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-800 bg-[#0b1220]/90 p-5 backdrop-blur-md">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-white">Antrean Persetujuan HITL</h2>
            <Link
              href="/dashboard/approvals"
              className="text-sm font-semibold text-teal-400 hover:text-teal-300 hover:underline"
            >
              Tinjau Semua &rarr;
            </Link>
          </div>

          <div className="mt-4 space-y-3">
            {topApprovals.length === 0 ? (
              <EmptyStatePanel
                title="Tidak ada persetujuan tertunda"
                description="Seluruh permintaan aksi berisiko tinggi sudah diputuskan oleh analis."
              />
            ) : (
              topApprovals.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-slate-800 bg-[#060b16]/90 p-3.5 transition hover:border-slate-700"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono-data text-xs font-semibold text-teal-300">
                      {item.actionType}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <SeverityBadge severity={item.riskLevel} />
                      <ApprovalStatusBadge status={item.status} />
                    </div>
                  </div>
                  <p className="mt-1.5 text-sm font-medium text-slate-100">
                    {item.actionSummary}
                  </p>
                  <p className="font-mono-data mt-1 truncate text-xs text-slate-400">
                    Target: {item.targetResource}
                  </p>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="rounded-xl border border-slate-800 bg-[#0b1220]/90 p-5 backdrop-blur-md">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-white">Insiden Terbaru</h2>
            <Link
              href="/dashboard/incidents"
              className="text-sm font-semibold text-teal-400 hover:text-teal-300 hover:underline"
            >
              Lihat Daftar &rarr;
            </Link>
          </div>

          <div className="mt-4 space-y-3">
            {topIncidents.length === 0 ? (
              <EmptyStatePanel
                title="Belum ada insiden tercatat"
                description="Buat laporan insiden pertama untuk memulai triage hybrid SOC."
              />
            ) : (
              topIncidents.map((inc) => (
                <div
                  key={inc.id}
                  className="rounded-lg border border-slate-800 bg-[#060b16]/90 p-3.5 transition hover:border-slate-700"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono-data text-xs font-bold text-slate-300">
                      {inc.code}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <SeverityBadge severity={inc.severity} />
                      <IncidentStatusBadge status={inc.status} />
                    </div>
                  </div>
                  <p className="mt-1.5 text-sm font-semibold text-white">{inc.title}</p>
                  <div className="mt-2">
                    <ClassificationBadge classification={inc.dataClassification} />
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
