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
  comingSoon?: boolean;
}

const QUICK_MODULES: readonly QuickModuleCard[] = [
  {
    code: "01",
    href: "/dashboard/modules/osint",
    title: "OSINT Identitas",
    desc: "Akun media sosial, email, dan nomor telepon",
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
    href: "/dashboard/qr-phising",
    title: "QR Phishing Scanner",
    desc: "Scan kamera/gambar/PDF, QRIS & lookalike domain",
  },
  {
    code: "07",
    href: "/dashboard/modules/data-breach",
    title: "Data Breach",
    desc: "Cek kebocoran data email, domain & laporan insiden",
  },
  {
    code: "08",
    href: "/dashboard/modules/ss7",
    title: "SS7 Security Scan",
    desc: "SS7 Signaling, MAP/CAP & Telecom Defense",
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
      <div className="flex flex-col gap-3 border-b border-hairline pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono-data text-xs font-semibold tracking-[0.2em] text-terracotta uppercase">
            Command Center Overview
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Ringkasan Operasi SOC
          </h1>
          <p className="mt-1 text-sm text-stone">
            Pantau insiden aktif, antrean persetujuan HITL, dan akses cepat ke 7 modul scanner
            keamanan (6 aktif, 1 segera hadir).
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href="/dashboard/incidents"
            className="btn-editorial-primary inline-flex min-h-11 items-center rounded-md px-4 py-2 text-xs font-bold tracking-[0.12em] uppercase transition"
          >
            Kelola Insiden
          </Link>
          <Link
            href="/dashboard/modules/malware-scan"
            className="inline-flex min-h-11 items-center rounded-md border border-hairline bg-surface px-4 py-2 text-xs font-semibold tracking-[0.12em] text-ink uppercase transition hover:border-terracotta hover:bg-tag"
          >
            Scan Berkas Malware
          </Link>
        </div>
      </div>

      {/* 4 Architectural KPI Metric Cards */}
      <section
        aria-label="Metrik operasional SOC"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Link
          href="/dashboard/incidents"
          className="group rounded-lg border border-hairline bg-surface p-4 transition hover:border-terracotta"
        >
          <div className="flex items-center justify-between">
            <p className="font-mono-data text-[11px] font-semibold tracking-[0.14em] text-stone uppercase">
              Insiden Terbuka
            </p>
            <span className="font-mono-data text-xs text-stone transition group-hover:text-terracotta">
              &rarr;
            </span>
          </div>
          <p className="tabular-nums font-mono-data mt-2.5 text-3xl font-bold text-ink">
            {metrics.openIncidents}
          </p>
          <p className="mt-1 text-xs text-stone">Open, triage, investigasi, HITL</p>
        </Link>

        <Link
          href="/dashboard/incidents"
          className="group rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-4 transition hover:border-terracotta"
        >
          <div className="flex items-center justify-between">
            <p className="font-mono-data text-[11px] font-semibold tracking-[0.14em] text-[var(--status-danger-text)] uppercase">
              Insiden Kritis Aktif
            </p>
            <span className="font-mono-data text-xs text-[var(--status-danger-text)]">&rarr;</span>
          </div>
          <p className="tabular-nums font-mono-data mt-2.5 text-3xl font-bold text-[var(--status-danger-text)]">
            {metrics.criticalIncidents}
          </p>
          <p className="mt-1 text-xs text-stone">Prioritas eskalasi segera</p>
        </Link>

        <Link
          href="/dashboard/approvals"
          className="group rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] p-4 transition hover:border-terracotta"
        >
          <div className="flex items-center justify-between">
            <p className="font-mono-data text-[11px] font-semibold tracking-[0.14em] text-[var(--status-warn-text)] uppercase">
              Menunggu HITL
            </p>
            <span className="font-mono-data text-xs text-[var(--status-warn-text)]">&rarr;</span>
          </div>
          <p className="tabular-nums font-mono-data mt-2.5 text-3xl font-bold text-[var(--status-warn-text)]">
            {metrics.pendingApprovals}
          </p>
          <p className="mt-1 text-xs text-stone">Aksi berisiko menunggu keputusan</p>
        </Link>

        <Link
          href="/dashboard/audit-logs"
          className="group rounded-lg border border-hairline bg-surface p-4 transition hover:border-terracotta"
        >
          <div className="flex items-center justify-between">
            <p className="font-mono-data text-[11px] font-semibold tracking-[0.14em] text-terracotta uppercase">
              Total Jejak Audit
            </p>
            <span className="font-mono-data text-xs text-terracotta">&rarr;</span>
          </div>
          <p className="tabular-nums font-mono-data mt-2.5 text-3xl font-bold text-ink">
            {metrics.totalAuditLogs}
          </p>
          <p className="mt-1 text-xs text-stone">Append-only via service_role</p>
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

        <div className="flex flex-col justify-between gap-4 rounded-lg border border-hairline bg-surface p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
            <div>
              <p className="font-mono-data text-xs font-semibold tracking-[0.16em] text-terracotta uppercase">
                Akses Cepat Modul Keamanan
              </p>
              <h2 className="mt-0.5 text-lg font-bold text-ink">
                5 Engine Aktif &amp; 1 Modul Segera Hadir
              </h2>
            </div>
            <span className="font-mono-data rounded border border-hairline bg-tag px-2.5 py-1 text-[11px] font-semibold text-ink">
              {aiModeLabel}
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {QUICK_MODULES.map((mod) => (
              <Link
                key={mod.href}
                href={mod.href}
                className={`group flex flex-col justify-between rounded-md border bg-canvas p-3.5 transition ${
                  mod.comingSoon
                    ? "border-dashed border-hairline hover:border-[var(--status-warn-border)]"
                    : "border-hairline hover:border-terracotta"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`font-mono-data rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${
                      mod.comingSoon
                        ? "border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn-text)]"
                        : "border-hairline bg-tag text-ink"
                    }`}
                  >
                    MOD {mod.code}
                  </span>
                  {mod.comingSoon ? (
                    <span className="font-mono-data rounded border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-2 py-0.5 text-[10px] font-bold tracking-wider text-[var(--status-warn-text)] uppercase">
                      Coming Soon
                    </span>
                  ) : (
                    <span className="font-mono-data text-xs text-stone transition group-hover:translate-x-0.5 group-hover:text-terracotta">
                      Buka &rarr;
                    </span>
                  )}
                </div>
                <div className="mt-2.5">
                  <p className="text-sm font-bold text-ink">{mod.title}</p>
                  <p className="mt-0.5 text-xs text-stone">{mod.desc}</p>
                </div>
              </Link>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-hairline pt-3 text-[11px] text-stone">
            <span className="font-mono-data rounded border border-hairline bg-tag px-2 py-0.5 font-semibold text-ink">
              DB: {metrics.isSimulationMode ? "Dev Simulation" : "Supabase RLS Live"}
            </span>
            <span className="font-mono-data rounded border border-hairline bg-tag px-2 py-0.5 font-semibold text-ink">
              SSRF Guard: Aktif
            </span>
            <span className="font-mono-data rounded border border-hairline bg-tag px-2 py-0.5 font-semibold text-ink">
              Zero Shell Exec: Aktif
            </span>
          </div>
        </div>
      </section>

      {/* Two-Column Priority Panels */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-lg border border-hairline bg-surface p-5">
          <div className="flex items-center justify-between gap-2 border-b border-hairline pb-3">
            <h2 className="text-base font-bold text-ink">Antrean Persetujuan HITL</h2>
            <Link
              href="/dashboard/approvals"
              className="font-mono-data text-xs font-semibold text-terracotta hover:underline"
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
                  className="block rounded-md border border-hairline bg-canvas p-3.5 transition hover:border-terracotta"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono-data text-xs font-semibold text-terracotta">
                      {item.actionType}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <SeverityBadge severity={item.riskLevel} />
                      <ApprovalStatusBadge status={item.status} />
                    </div>
                  </div>
                  <p className="mt-1.5 text-sm font-medium text-ink">
                    {item.actionSummary}
                  </p>
                  <p className="font-mono-data mt-1 truncate text-xs text-stone">
                    Target: {item.targetResource}
                  </p>
                </Link>
              ))
            )}
          </div>
        </section>

        <section className="rounded-lg border border-hairline bg-surface p-5">
          <div className="flex items-center justify-between gap-2 border-b border-hairline pb-3">
            <h2 className="text-base font-bold text-ink">Insiden Terbaru</h2>
            <Link
              href="/dashboard/incidents"
              className="font-mono-data text-xs font-semibold text-terracotta hover:underline"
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
                  className="block rounded-md border border-hairline bg-canvas p-3.5 transition hover:border-terracotta"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono-data text-xs font-bold text-terracotta">
                      {inc.code}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <SeverityBadge severity={inc.severity} />
                      <IncidentStatusBadge status={inc.status} />
                    </div>
                  </div>
                  <p className="mt-1.5 text-sm font-semibold text-ink">{inc.title}</p>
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
