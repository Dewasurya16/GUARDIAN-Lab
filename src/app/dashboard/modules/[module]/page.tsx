import { notFound } from "next/navigation";
import {
  ModuleWorkspaceClient,
  type ModuleSlug,
} from "@/app/dashboard/modules/[module]/module-workspace-client";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { QUEUE_NAMES } from "@/workers/queues";

export const dynamic = "force-dynamic";

const SLUG_TO_QUEUE: Record<ModuleSlug, string> = {
  osint: QUEUE_NAMES.osint_phishing,
  phishing: "guardians-phising",
  "osint-phishing": QUEUE_NAMES.osint_phishing,
  "malware-scan": QUEUE_NAMES.malware_scan,
  "web-security": QUEUE_NAMES.web_security,
  "os-hardening": QUEUE_NAMES.os_hardening,
  "network-anomaly": QUEUE_NAMES.network_anomaly,
  ss7: "guardians-ss7",
};

function isModuleSlug(value: string): value is ModuleSlug {
  return value in SLUG_TO_QUEUE;
}

export default async function ModuleWorkspacePage({
  params,
}: {
  params: Promise<{ module: string }>;
}) {
  const { module: moduleParam } = await params;

  if (!isModuleSlug(moduleParam)) {
    notFound();
  }

  const session = await getCurrentAnalystSession();
  const isAdmin = session.status === "authenticated" && session.session.role === "admin";

  return (
    <ModuleWorkspaceClient
      moduleSlug={moduleParam}
      queueName={SLUG_TO_QUEUE[moduleParam]}
      isAdmin={isAdmin}
    />
  );
}
