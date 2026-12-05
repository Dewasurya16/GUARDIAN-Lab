import { KasusClient } from "@/app/dashboard/kasus/kasus-client";
import { CASE_STATUSES, type CaseStatus } from "@/features/cases/types";

export const dynamic = "force-dynamic";

export default async function KasusPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  const initialStatus = CASE_STATUSES.includes(status as CaseStatus) ? (status as CaseStatus) : "";
  return <KasusClient initialStatus={initialStatus} />;
}
