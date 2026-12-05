import Link from "next/link";
import { CyberShieldCanvas } from "@/components/three/cyber-shield-canvas";
import { DashboardRecent } from "@/app/dashboard/dashboard-recent";
import { getCasesRepository } from "@/features/cases/repository";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";
import { createChildLogger } from "@/lib/logger";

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
  const metrics = await repo.getOverviewMetrics();
  const caseCounts = await getCasesRepository()
    .countActive()
    .catch((error: unknown) => {
      createChildLogger({ route: "/dashboard" }).warn(
        { errorMessage: error instanceof Error ? error.message : String(error) },
        "Case counts unavailable",
      );
      return null;
    });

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
            Pantau kasus aktif, hasil scan terbaru, jejak audit, dan akses cepat ke 8 modul
            scanner keamanan (7 aktif, 1 segera hadir).
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href="/dashboard/modules/malware-scan"
            className="btn-editorial-primary inline-flex min-h-11 items-center rounded-md px-4 py-2 text-xs font-bold tracking-[0.12em] uppercase transition"
          >
            Scan Berkas Malware
          </Link>
        </div>
      </div>

      <section
        aria-label="Metrik operasional SOC"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <div className="rounded-lg border border-hairline bg-surface p-4">
          <p className="font-mono-data text-[11px] font-semibold tracking-[0.14em] text-stone uppercase">
            Scan 7 Hari Terakhir
          </p>
          <p className="tabular-nums font-mono-data mt-2.5 text-3xl font-bold text-ink">
            {metrics.scansLast7Days}
          </p>
          <p className="mt-1 text-xs text-stone">Hasil scan yang tersimpan dari semua modul</p>
        </div>

        <Link
          href="/dashboard/kasus"
          className="group rounded-lg border border-hairline bg-surface p-4 transition hover:border-terracotta"
        >
          <div className="flex items-center justify-between">
            <p className="font-mono-data text-[11px] font-semibold tracking-[0.14em] text-terracotta uppercase">
              Kasus Aktif
            </p>
            <span className="font-mono-data text-xs text-terracotta">&rarr;</span>
          </div>
          <p className="tabular-nums font-mono-data mt-2.5 text-3xl font-bold text-ink">
            {caseCounts ? caseCounts.active : "-"}
          </p>
          <p className="mt-1 text-xs text-stone">
            {caseCounts ? "Berstatus terbuka atau investigasi" : "Jumlah kasus belum bisa dimuat"}
          </p>
        </Link>

        <Link
          href="/dashboard/kasus"
          className="group rounded-lg border border-hairline bg-surface p-4 transition hover:border-terracotta"
        >
          <div className="flex items-center justify-between">
            <p className="font-mono-data text-[11px] font-semibold tracking-[0.14em] text-terracotta uppercase">
              Kasus Kritis Aktif
            </p>
            <span className="font-mono-data text-xs text-terracotta">&rarr;</span>
          </div>
          <p className="tabular-nums font-mono-data mt-2.5 text-3xl font-bold text-ink">
            {caseCounts ? caseCounts.critical : "-"}
          </p>
          <p className="mt-1 text-xs text-stone">
            {caseCounts ? "Severity kritis yang belum ditutup" : "Jumlah kasus belum bisa dimuat"}
          </p>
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

      <DashboardRecent />
    </div>
  );
}
