import { getCurrentAnalystSession } from "@/lib/auth/session";
import { getJob } from "@/lib/mcp/jobs";

export const runtime = "nodejs";
const noStore = { "Cache-Control": "no-store" };

/**
 * Status of a background job started by the voice assistant (MCP long tool).
 * `?full=1` also returns the tool's data (e.g. the identity graph) for the module page to display.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const check = await getCurrentAnalystSession();
  if (check.status === "unauthenticated") return Response.json({ error: "Login diperlukan." }, { status: 401, headers: noStore });
  if (check.status === "inactive") return Response.json({ error: check.message }, { status: 403, headers: noStore });
  const { id } = await params;
  if (!/^job_[A-Za-z0-9_-]{6,40}$/.test(id)) return Response.json({ error: "Job tidak valid." }, { status: 422, headers: noStore });
  const job = getJob(check.session.userId, id);
  if (!job) return Response.json({ error: "Proses tidak ditemukan atau sudah kedaluwarsa." }, { status: 404, headers: noStore });
  const full = new URL(request.url).searchParams.get("full") === "1";
  // Identity results open in the OSINT workspace, which loads the stored report by job id.
  const href = job.status === "done" ? (job.tool === "osint_identity_lookup" ? `/dashboard/modules/osint?mode=identity&assistantJob=${job.id}` : job.result?.href) : undefined;
  return Response.json({
    id: job.id, tool: job.tool, status: job.status,
    spoken: job.status === "done" ? job.result?.spoken : job.status === "failed" ? job.error : "Proses masih berjalan.",
    ...(href ? { href } : {}), ...(full && job.status === "done" ? { data: job.result?.data ?? null } : {}),
  }, { headers: noStore });
}
