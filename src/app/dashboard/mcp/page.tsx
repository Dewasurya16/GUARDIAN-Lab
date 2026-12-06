import { notFound } from "next/navigation";
import { McpAccessClient } from "@/app/dashboard/mcp/mcp-access-client";
import { isAdmin } from "@/lib/auth/access";
import { getCurrentAnalystSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

/** Hidden from the menu (role-access spec R8). Only admins reach it, by typing the URL. */
export default async function McpAccessPage() {
  const check = await getCurrentAnalystSession();
  if (check.status !== "authenticated" || !isAdmin(check.session)) notFound();
  return <McpAccessClient />;
}
