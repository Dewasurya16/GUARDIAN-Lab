import { AuditLogsClient } from "@/app/dashboard/audit-logs/audit-logs-client";
import { isAdmin } from "@/lib/auth/access";
import { getCurrentAnalystSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function AuditLogsPage({ searchParams }: { searchParams: Promise<{ user?: string | string[] }> }) {
  const check = await getCurrentAnalystSession();
  const admin = check.status === "authenticated" && isAdmin(check.session);
  const { user } = await searchParams;
  // The API pins analysts to themselves whatever this says; the value only seeds the admin picker.
  return <AuditLogsClient isAdmin={admin} initialUser={admin && typeof user === "string" ? user : ""} />;
}
