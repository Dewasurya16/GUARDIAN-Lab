import { KasusDetailClient } from "@/app/dashboard/kasus/[id]/kasus-detail-client";

export const dynamic = "force-dynamic";

export default async function KasusDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <KasusDetailClient caseId={id} />;
}
