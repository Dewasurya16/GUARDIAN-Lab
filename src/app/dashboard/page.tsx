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

interface QuickModuleCard {
  code: string;
  href: string;
  title: string;
  desc: string;
  accent: string;
  comingSoon?: boolean;
}

const QUICK_MODULES: readonly QuickModuleCard[] = [
  {
    code: "01",
    href: "/dashboard/modules/osint",
    title: "Threat OSINT",
    desc: "DNS, RDAP, URLhaus & VirusTotal",
    accent: "text-sky-400 border-sky-500/35 bg-sky-950/35",
  },
  {
    code: "02",
    href: "/dashboard/modules/phishing",
    title: "Phishing & Email",
    desc: "Lookalike URL, SPF/DKIM/DMARC",
    accent: "text-rose-400 border-rose-500/35 bg-rose-950/35",
  },
  {
    code: "03",
    href: "/dashboard/modules/malware-scan",
    title: "Malware & File Scan",
    desc: "Upload berkas, Magic Bytes & 70+ AV",
    accent: "text-amber-400 border-amber-500/35 bg-amber-950/35",
  },
  {
    code: "04",
    href: "/dashboard/modules/web-security",
    title: "Web Security Scan",
    desc: "HTTP Headers Grade A–F & TLS",
    accent: "text-orange-400 border-orange-500/35 bg-orange-950/35",
  },
  {
    code: "05",
    href: "/dashboard/modules/os-hardening",
    title: "OS Hardening Audit",
    desc: "CIS Benchmark & CVE OSV.dev",
    accent: "text-teal-400 border-teal-500/35 bg-teal-950/35",
  },
  {
    code: "06",
    href: "/dashboard/modules/ss7",
    title: "SS7 Security Scan",
    desc: "SS7 Signaling, MAP/CAP & Telecom Defense",
    accent: "text-cyan-300 border-cyan-500/35 bg-cyan-950/35",
    comingSoon: true,
  },
];

export default async function DashboardOverviewPage() {
  const repo = getSocWorkspaceRepository();
  const [metrics, recentIncidents, pendingApprovals] = await Promise.all([
    repo.getOverviewMetrics(),
    repo.listIncidents(),
    repo.listApprovals("pending"),
  ]);

  const topIncidents = recentIncidents.slice(0, 5);
  const topApprovals = pendingApprovals.slice(0, 4);

  const aiModeLabel =
    process.env.AI_ROUTING_MODE === "cloud_only"
      ? `Cloud AI (${(process.env.CLOUD_LLM_PROVIDER ?? "groq").toUpperCase()} + Failover)`
      : "Hybrid Fail-Closed (Ollama Lokal)";

  return (
    <div className="space-y-6">
      {/* Header + Primary Actions */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-teal-400 uppercase">
            Command Center Overview
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Ringkasan Operasi SOC
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Pantau insiden aktif, antrean persetujuan HITL, dan akses cepat ke 6 modul scanner
            keamanan (5 aktif, 1 segera hadir).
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
            href="/dashboard/modules/malware-scan"
            className="inline-flex min-h-11 items-center rounded-lg border border-slate-700 bg-slate-900/90 px-4 py-2 text-sm font-semibold text-slate-100 transition hover:border-teal-400 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400"
          >
            Scan Berkas Malware
          </Link>
        </div>
      </div>

      {/* 4 Interactive KPI Metric Cards */}
      <section
        aria-label="Metrik operasional SOC"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Link
          href="/dashboard/incidents"
          className="group rounded-xl border border-slate-800 bg-[#0b1220]/90 p-4 backdrop-blur-md transition hover:border-teal-400/60"
        >
          <div className="flex items-center justify-between">
            <p className="font-mono-data text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Insiden Terbuka
            </p>
            <span className="font-mono-data text-xs text-slate-500 transition group-hover:text-teal-400">
              &rarr;
            </span>
          </div>
          <p className="tabular-nums font-mono-data mt-2 text-3xl font-bold text-white">
            {metrics.openIncidents}
          </p>
          <p className="mt-1 text-xs text-slate-400">Open, triage, investigasi, HITL</p>
        </Link>

        <Link
          href="/dashboard/incidents"
          className="group rounded-xl border border-red-500/35 bg-[#160b12]/90 p-4 backdrop-blur-md transition hover:border-red-400/70"
        >
          <div className="flex items-center justify-between">
            <p className="font-mono-data text-[11px] font-semibold tracking-wider text-red-300 uppercase">
              Insiden Kritis Aktif
            </p>
            <span className="font-mono-data text-xs text-red-400">&rarr;</span>
          </div>
          <p className="tabular-nums font-mono-data mt-2 text-3xl font-bold text-red-400">
            {metrics.criticalIncidents}
          </p>
          <p className="mt-1 text-xs text-slate-400">Prioritas eskalasi segera</p>
        </Link>

        <Link
          href="/dashboard/approvals"
          className="group rounded-xl border border-amber-500/35 bg-[#17120a]/90 p-4 backdrop-blur-md transition hover:border-amber-400/70"
        >
          <div className="flex items-center justify-between">
            <p className="font-mono-data text-[11px] font-semibold tracking-wider text-amber-300 uppercase">
              Menunggu HITL
            </p>
            <span className="font-mono-data text-xs text-amber-400">&rarr;</span>
          </div>
          <p className="tabular-nums font-mono-data mt-2 text-3xl font-bold text-amber-400">
            {metrics.pendingApprovals}
          </p>
          <p className="mt-1 text-xs text-slate-400">Aksi berisiko menunggu keputusan</p>
        </Link>

        <Link
          href="/dashboard/audit-logs"
          className="group rounded-xl border border-teal-500/35 bg-[#08171a]/90 p-4 backdrop-blur-md transition hover:border-teal-400/70"
        >
          <div className="flex items-center justify-between">
            <p className="font-mono-data text-[11px] font-semibold tracking-wider text-teal-300 uppercase">
              Total Jejak Audit
            </p>
            <span className="font-mono-data text-xs text-teal-400">&rarr;</span>
          </div>
          <p className="tabular-nums font-mono-data mt-2 text-3xl font-bold text-teal-400">
            {metrics.totalAuditLogs}
          </p>
          <p className="mt-1 text-xs text-slate-400">Append-only via service_role</p>
        </Link>
      </section>

      {/* Balanced Middle Row: 3D Perimeter Monitor + 6 Quick-Launch Modules */}
      <section className="grid items-stretch gap-5 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <CyberShieldCanvas
            compact
            heightClassName="h-[225px]"
            caption="Status 3D Perimeter GUARDIANS: 5 modul scanner aktif dan 1 modul SS7 dalam pengembangan."
          />
        </div>

        <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-800 bg-[#0b1220]/90 p-5 backdrop-blur-md lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-mono-data text-xs font-semibold tracking-wider text-teal-400 uppercase">
                Akses Cepat Modul Keamanan
              </p>
              <h2 className="mt-0.5 text-lg font-bold text-white">
                5 Engine Aktif &amp; 1 Modul Segera Hadir
              </h2>
            </div>
            <span className="font-mono-data rounded-md border border-teal-500/35 bg-teal-950/50 px-2.5 py-1 text-[11px] font-semibold text-teal-300">
              {aiModeLabel}
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {QUICK_MODULES.map((mod) => (
              <Link
                key={mod.href}
                href={mod.href}
                className={`group flex flex-col justify-between rounded-xl border bg-[#060b16]/90 p-3.5 transition hover:-translate-y-0.5 ${
                  mod.comingSoon
                    ? "border-dashed border-slate-700/90 hover:border-amber-400/60"
                    : "border-slate-800 hover:border-teal-400/60"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`font-mono-data rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${mod.accent}`}
                  >
                    MOD {mod.code}
                  </span>
                  {mod.comingSoon ? (
                    <span className="font-mono-data rounded border border-amber-500/40 bg-amber-950/60 px-2 py-0.5 text-[10px] font-bold tracking-wider text-amber-300 uppercase">
                      Coming Soon
                    </span>
                  ) : (
                    <span className="font-mono-data text-xs text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-teal-400">
                      Buka &rarr;
                    </span>
                  )}
                </div>
                <div className="mt-2.5">
                  <p className="text-sm font-bold text-white">{mod.title}</p>
                  <p className="mt-0.5 text-xs text-slate-400">{mod.desc}</p>
                </div>
              </Link>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-slate-800/80 pt-3 text-[11px] text-slate-400">
            <span className="font-mono-data rounded bg-slate-900 px-2 py-0.5 font-semibold text-slate-300">
              DB: {metrics.isSimulationMode ? "Dev Simulation" : "Supabase RLS Live"}
            </span>
            <span className="font-mono-data rounded bg-slate-900 px-2 py-0.5 font-semibold text-slate-300">
              SSRF Guard: Aktif
            </span>
            <span className="font-mono-data rounded bg-slate-900 px-2 py-0.5 font-semibold text-slate-300">
              Zero Shell Exec: Aktif
            </span>
          </div>
        </div>
      </section>

      {/* Two-Column Priority Panels */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-800 bg-[#0b1220]/90 p-5 backdrop-blur-md">
          <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
            <h2 className="text-base font-bold text-white">Antrean Persetujuan HITL</h2>
            <Link
              href="/dashboard/approvals"
              className="text-xs font-semibold text-teal-400 hover:text-teal-300 hover:underline"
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
                <Link
                  key={item.id}
                  href="/dashboard/approvals"
                  className="block rounded-lg border border-slate-800 bg-[#060b16]/90 p-3.5 transition hover:border-teal-400/50"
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
                </Link>
              ))
            )}
          </div>
        </section>

        <section className="rounded-xl border border-slate-800 bg-[#0b1220]/90 p-5 backdrop-blur-md">
          <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
            <h2 className="text-base font-bold text-white">Insiden Terbaru</h2>
            <Link
              href="/dashboard/incidents"
              className="text-xs font-semibold text-teal-400 hover:text-teal-300 hover:underline"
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
                <Link
                  key={inc.id}
                  href={`/dashboard/incidents/${inc.id}`}
                  className="block rounded-lg border border-slate-800 bg-[#060b16]/90 p-3.5 transition hover:border-teal-400/50"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono-data text-xs font-bold text-teal-300">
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
                </Link>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
