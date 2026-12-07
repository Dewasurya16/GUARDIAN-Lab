/** Next.js runs `register` once when a server instance starts. */
export async function register() {
  // Node server only: not the Edge runtime (middleware) and not the production build step.
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  const { startRetentionSchedule } = await import("@/features/scan-history/retention");
  startRetentionSchedule();
}
