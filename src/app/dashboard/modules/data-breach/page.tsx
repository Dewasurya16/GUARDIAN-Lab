import type { Metadata } from "next";
import { parseAllowedDomains } from "@/features/data-breach/domain";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { DataBreachWorkspace } from "./data-breach-workspace";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Data Breach | GUARDIAN Lab" };

/** The dashboard layout already requires an active analyst session; the role only changes the form's hints. */
export default async function DataBreachPage() {
  const domains = parseAllowedDomains(process.env.BREACH_DOMAINS);
  const check = await getCurrentAnalystSession();
  const isAdmin = check.status === "authenticated" && check.session.role === "admin";
  return <DataBreachWorkspace domains={domains} keySet={!!process.env.OSINTCAT_API_KEY?.trim()} isAdmin={isAdmin} />;
}
