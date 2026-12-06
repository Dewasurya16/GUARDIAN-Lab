export async function register() {
  // The scheduler needs Node (fs, timers); the edge runtime also calls register() and must skip it.
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startBriefingScheduler } = await import("@/lib/email/briefing-scheduler");
  startBriefingScheduler();
}
