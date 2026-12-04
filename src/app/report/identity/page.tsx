import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { IdentityReportClient } from "./report-client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Profil OSINT | GUARDIAN Lab", robots: { index: false, follow: false } };

/**
 * Printable OSINT profile (A4). Lives outside /dashboard so the SOC shell is not printed;
 * the same session check as the dashboard applies. The report itself never reaches the server
 * again: the workspace hands it over through sessionStorage.
 */
export default async function IdentityReportPage() {
  const check = await getCurrentAnalystSession();
  if (check.status === "inactive") redirect("/login?reason=inactive");
  if (check.status === "unauthenticated") redirect("/login");
  return <IdentityReportClient analyst={check.session.fullName || check.session.email} />;
}
