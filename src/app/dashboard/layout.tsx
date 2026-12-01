import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { SocShell } from "@/components/layout/soc-shell";
import { getCurrentAnalystSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  const sessionCheck = await getCurrentAnalystSession();

  if (sessionCheck.status === "inactive") {
    redirect("/login?reason=inactive");
  }

  if (sessionCheck.status === "unauthenticated") {
    redirect("/login");
  }

  return <SocShell session={sessionCheck.session}>{children}</SocShell>;
}
