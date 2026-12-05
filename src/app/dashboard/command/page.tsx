import { redirect } from "next/navigation";

// The command center merged into the dashboard home; keep old links working.
export default function CommandPage() {
  redirect("/dashboard");
}
