import Link from "next/link";
import { CommandClient } from "@/app/dashboard/command-client";
import type { LaunchModule } from "@/components/command-center/scan-launcher";
import { getServiceSocWorkspaceRepository } from "@/features/soc-workspace/repository";

export const dynamic = "force-dynamic";

const QUICK_MODULES: readonly LaunchModule[] = [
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
  // Team-wide counts (role-access spec, Q2): RLS limits analysts to their own rows, so count as the service.
  const metrics = await getServiceSocWorkspaceRepository().getOverviewMetrics();
  const aiMode = process.env.AI_ROUTING_MODE === "cloud_only" ? `Cloud ${(process.env.CLOUD_LLM_PROVIDER ?? "groq").toUpperCase()}` : "Hybrid Ollama";

  const systemStatus = (
    <p className="font-mono-data flex flex-wrap items-center gap-x-2 text-[11px] text-stone">
      <span>DB {metrics.isSimulationMode ? "Simulasi" : "Supabase"}</span>
      <span aria-hidden="true">·</span>
      <span>AI {aiMode}</span>
      <span aria-hidden="true">·</span>
      <Link href="/dashboard/audit-logs" className="inline-flex min-h-11 items-center font-semibold text-terracotta hover:underline">
        {metrics.totalAuditLogs.toLocaleString("id-ID")} jejak audit
      </Link>
    </p>
  );

  return <CommandClient modules={QUICK_MODULES} systemStatus={systemStatus} />;
}
