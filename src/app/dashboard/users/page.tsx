import { notFound } from "next/navigation";
import { UsersClient } from "@/app/dashboard/users/users-client";
import { isAdmin } from "@/lib/auth/access";
import { getCurrentAnalystSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

/** Admin-only. Analysts get a plain 404 so the page does not reveal that it exists (spec R4). */
export default async function UsersPage() {
  const check = await getCurrentAnalystSession();
  if (check.status !== "authenticated" || !isAdmin(check.session)) notFound();
  return <UsersClient />;
}
