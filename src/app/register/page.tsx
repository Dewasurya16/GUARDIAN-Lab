import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function RegisterRedirectPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const query = new URLSearchParams({ mode: "register" });
  if (params.next && params.next.startsWith("/dashboard")) {
    query.set("next", params.next);
  }
  redirect(`/login?${query.toString()}`);
}
