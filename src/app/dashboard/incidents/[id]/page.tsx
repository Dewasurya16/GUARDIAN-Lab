import { notFound } from "next/navigation";
import { IncidentDetailClient } from "@/app/dashboard/incidents/[id]/incident-detail-client";
import { getSocWorkspaceRepository } from "@/features/soc-workspace/repository";

export const dynamic = "force-dynamic";

export default async function IncidentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const repo = getSocWorkspaceRepository();

  const [incidents, allApprovals, allAuditLogs] = await Promise.all([
    repo.listIncidents(),
    repo.listApprovals(),
    repo.listAuditLogs(),
  ]);

  const incident = incidents.find((item) => item.id === id);
  if (!incident) {
    notFound();
  }

  const relatedApprovals = allApprovals.filter((a) => a.incidentId === id);
  const relatedAuditLogs = allAuditLogs.filter((l) => l.incidentId === id);

  return (
    <IncidentDetailClient
      incident={incident}
      approvals={relatedApprovals}
      auditLogs={relatedAuditLogs}
    />
  );
}
