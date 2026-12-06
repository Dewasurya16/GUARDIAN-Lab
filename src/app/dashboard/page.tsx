import type { ReactNode } from "react";
import Link from "next/link";
import { CyberShieldCanvas } from "@/components/three/cyber-shield-canvas";
import {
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
  comingSoon?: boolean;
}

const QUICK_MODULES: readonly QuickModuleCard[] = [
  {
    code: "01",
    href: "/dashboard/modules/osint",
    title: "Threat OSINT",
    desc: "DNS, RDAP, URLhaus & VirusTotal",
  },
  {
    code: "02",
    href: "/dashboard/modules/phishing",
    title: "Phising & Email",
    desc: "Lookalike URL, SPF/DKIM/DMARC",
  },
  {
    code: "03",
    href: "/dashboard/modules/malware-scan",
    title: "Malware & File Scan",
    desc: "Upload berkas, Magic Bytes & 70+ AV",
  },
  {
    code: "04",
    href: "/dashboard/modules/web-security",
    title: "Web Security Scan",
    desc: "HTTP Headers Grade A-F, TLS & CAA",
  },
  {
    code: "05",
    href: "/dashboard/modules/os-hardening",
    title: "OS Hardening Audit",
    desc: "CIS Benchmark & CVE OSV.dev",
  },
  {
    code: "06",
    href: "/dashboard/modules/ss7",
    title: "SS7 Security Scan",
    desc: "SS7 Signaling, MAP/CAP & Telecom Defense",
    comingSoon: true,
  },
];

interface KpiCell {
  href: string;
  label: string;
  value: number;
  note: string;
  tone: "neutral" | "danger" | "warn";
}

const KPI_TONES: Record<KpiCell["tone"], { cell: string; text: string; value: string }> = {
  neutral: { cell: "", text: "text-stone", value: "text-ink" },
  danger: {
    cell: "bg-[var(--status-danger-bg)]",
    text: "text-[var(--status-danger-text)]",
    value: "text-[var(--status-danger-text)]",
  },
  warn: {
    cell: "bg-[var(--status-warn-bg)]",
    text: "text-[var(--status-warn-text)]",
    value: "text-[var(--status-warn-text)]",
  },
};

const PANEL = "flex min-w-0 flex-col overflow-hidden rounded-lg border border-hairline bg-surface";
const PANEL_FOOTER = "font-mono-data border-t border-hairline px-4 py-3 text-[11px] text-stone";

function PanelHeader({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-[4.75rem] flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3">
      <div className="min-w-0">
        <p className="font-mono-data text-[11px] font-semibold tracking-[0.16em] text-terracotta uppercase">
          {eyebrow}
        </p>
        <h2 className="mt-0.5 text-base font-bold text-ink">{title}</h2>
      </div>
      {children}
    </div>
  );
}

function PanelLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="font-mono-data inline-flex min-h-11 shrink-0 items-center rounded-md px-2 text-xs font-semibold whitespace-nowrap text-terracotta transition hover:bg-tag hover:underline"
    >
      {label} &rarr;
    </Link>
  );
}

export default async function DashboardOverviewPage() {
  const repo = getSocWorkspaceRepository();
  const [metrics, recentIncidents, pendingApprovals] = await Promise.all([
    repo.getOverviewMetrics(),
    repo.listIncidents(),
    repo.listApprovals("pending"),
  ]);

  const topIncidents = recentIncidents.slice(0, 4);
  const topApprovals = pendingApprovals.slice(0, 3);

  const aiModeLabel =
    process.env.AI_ROUTING_MODE === "cloud_only"
      ? `Cloud AI (${(process.env.CLOUD_LLM_PROVIDER ?? "groq").toUpperCase()} + Failover)`
      : "Hybrid Fail-Closed (Ollama Lokal)";

  const kpis: readonly KpiCell[] = [
    {
      href: "/dashboard/incidents",
      label: "Insiden Terbuka",
      value: metrics.openIncidents,
      note: "Open, triage, investigasi, HITL",
      tone: "neutral",
    },
    {
      href: "/dashboard/incidents",
      label: "Insiden Kritis",
      value: metrics.criticalIncidents,
      note: "Prioritas eskalasi segera",
      tone: "danger",
    },
    {
      href: "/dashboard/approvals",
      label: "Menunggu HITL",
      value: metrics.pendingApprovals,
      note: "Aksi berisiko menunggu keputusan",
      tone: "warn",
    },
    {
      href: "/dashboard/audit-logs",
      label: "Jejak Audit",
      value: metrics.totalAuditLogs,
      note: "Append-only via service_role",
      tone: "neutral",
    },
  ];

  const systemStatus = [
    `DB: ${metrics.isSimulationMode ? "Dev Simulation" : "Supabase RLS Live"}`,
    "SSRF Guard: Aktif",
    "Zero Shell Exec: Aktif",
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-terracotta uppercase">
            Command Center Overview
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Ringkasan Operasi SOC
          </h1>
          <p className="mt-1 text-sm text-stone">
            Insiden aktif, persetujuan HITL, dan akses cepat modul keamanan.
          </p>
        </div>

        <div className="grid shrink-0 gap-2 sm:flex">
          <Link
            href="/dashboard/incidents"
            className="btn-editorial-primary inline-flex min-h-11 items-center justify-center rounded-md px-4 py-2 text-xs font-bold tracking-[0.12em] whitespace-nowrap uppercase transition"
          >
            Kelola Insiden
          </Link>
          <Link
            href="/dashboard/modules/malware-scan"
            className="inline-flex min-h-11 items-center justify-center rounded-md border border-hairline bg-surface px-4 py-2 text-xs font-semibold tracking-[0.12em] whitespace-nowrap text-ink uppercase transition hover:border-terracotta hover:bg-tag"
          >
            Scan Berkas Malware
          </Link>
        </div>
      </div>

      <section
        aria-label="Metrik operasional SOC"
        className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-hairline bg-[var(--border-hairline)] xl:grid-cols-4"
      >
        {kpis.map((kpi) => (
          <div key={kpi.label} className="bg-surface">
            <Link
              href={kpi.href}
              className={`group flex h-full flex-col p-4 transition hover:bg-tag focus-visible:-outline-offset-2 ${KPI_TONES[kpi.tone].cell}`}
            >
              <span
                className={`font-mono-data flex items-start justify-between gap-2 text-[11px] font-semibold tracking-[0.14em] uppercase ${KPI_TONES[kpi.tone].text}`}
              >
                <span>{kpi.label}</span>
                <span aria-hidden="true">&rarr;</span>
              </span>
              <span
                className={`font-mono-data mt-2 text-3xl font-bold tabular-nums ${KPI_TONES[kpi.tone].value}`}
              >
                {kpi.value}
              </span>
              <span className="mt-1 text-xs text-stone">{kpi.note}</span>
            </Link>
          </div>
        ))}
      </section>

      <div className="grid gap-5 xl:grid-cols-12">
        <section className={`${PANEL} xl:col-span-8`}>
          <PanelHeader eyebrow="Akses Cepat" title="Modul Keamanan">
            <span className="font-mono-data rounded border border-hairline bg-tag px-2.5 py-1 text-[11px] font-semibold text-ink">
              {aiModeLabel}
            </span>
          </PanelHeader>

          <div className="grid flex-1 auto-rows-fr gap-3 p-4 sm:grid-cols-2 md:grid-cols-3">
            {QUICK_MODULES.map((mod) => (
              <Link
                key={mod.href}
                href={mod.href}
                className={`group flex flex-col rounded-md border bg-canvas p-4 transition ${
                  mod.comingSoon
                    ? "border-dashed border-hairline hover:border-[var(--status-warn-border)]"
                    : "border-hairline hover:border-terracotta"
                }`}
              >
                <span className="font-mono-data flex items-center justify-between gap-2 text-[11px] font-semibold text-stone">
                  <span>MOD {mod.code}</span>
                  {mod.comingSoon ? (
                    <span className="rounded border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-1.5 py-0.5 text-[10px] whitespace-nowrap text-[var(--status-warn-text)] uppercase">
                      Segera
                    </span>
                  ) : (
                    <span aria-hidden="true" className="transition group-hover:text-terracotta">
                      &rarr;
                    </span>
                  )}
                </span>
                <span className="mt-3 text-sm font-bold text-ink">{mod.title}</span>
                <span className="mt-1 text-xs leading-relaxed text-stone">{mod.desc}</span>
              </Link>
            ))}
          </div>

          <ul className="font-mono-data flex flex-wrap gap-x-5 gap-y-1 border-t border-hairline px-4 py-3 text-[11px] text-stone">
            {systemStatus.map((status) => (
              <li key={status} className="flex items-center gap-2">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-terracotta" />
                {status}
              </li>
            ))}
          </ul>
        </section>

        <div className="flex xl:col-span-4">
          <CyberShieldCanvas
            compact
            className="h-full w-full"
            heightClassName="min-h-[280px] flex-1"
            caption="5 modul scanner aktif, 1 modul SS7 dalam pengembangan."
          />
        </div>

        <section className={`${PANEL} xl:col-span-8`}>
          <PanelHeader eyebrow="Incident Feed" title="Insiden Terbaru">
            <PanelLink href="/dashboard/incidents" label="Lihat Daftar" />
          </PanelHeader>

          <div className="flex-1">
            {topIncidents.length === 0 ? (
              <div className="p-4">
                <EmptyStatePanel
                  title="Belum ada insiden tercatat"
                  description="Buat laporan insiden pertama untuk memulai triage hybrid SOC."
                />
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border-hairline)]">
                {topIncidents.map((inc) => (
                  <li key={inc.id}>
                    <Link
                      href={`/dashboard/incidents/${inc.id}`}
                      className="flex flex-col gap-2 px-4 py-3.5 transition hover:bg-tag focus-visible:-outline-offset-2 md:flex-row md:items-center md:justify-between md:gap-4"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-data text-xs font-bold text-terracotta">
                            {inc.code}
                          </span>
                          <ClassificationBadge classification={inc.dataClassification} />
                        </div>
                        <p className="mt-1.5 line-clamp-2 text-sm font-semibold text-ink">{inc.title}</p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <SeverityBadge severity={inc.severity} />
                        <IncidentStatusBadge status={inc.status} />
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <p className={PANEL_FOOTER}>
            Menampilkan {topIncidents.length} dari {recentIncidents.length} insiden tercatat
          </p>
        </section>

        <section className={`${PANEL} xl:col-span-4`}>
          <PanelHeader eyebrow="Human-in-the-Loop" title="Antrean HITL">
            <PanelLink href="/dashboard/approvals" label="Tinjau Semua" />
          </PanelHeader>

          <div className="flex-1">
            {topApprovals.length === 0 ? (
              <div className="p-4">
                <EmptyStatePanel
                  title="Tidak ada persetujuan tertunda"
                  description="Seluruh permintaan aksi berisiko tinggi sudah diputuskan oleh analis."
                />
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border-hairline)]">
                {topApprovals.map((item) => (
                  <li key={item.id}>
                    <Link
                      href="/dashboard/approvals"
                      className="block px-4 py-3.5 transition hover:bg-tag focus-visible:-outline-offset-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono-data min-w-0 truncate text-xs font-bold text-terracotta">
                          {item.actionType}
                        </span>
                        <SeverityBadge severity={item.riskLevel} />
                      </div>
                      <p className="mt-1 line-clamp-2 text-sm font-semibold text-ink">
                        {item.actionSummary}
                      </p>
                      <p className="font-mono-data mt-1 truncate text-xs text-stone">
                        {item.targetResource}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <p className={PANEL_FOOTER}>
            Menampilkan {topApprovals.length} dari {pendingApprovals.length} permintaan tertunda
          </p>
        </section>
      </div>
    </div>
  );
}
