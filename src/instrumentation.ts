export async function register() {
  // Next.js compiles instrumentation.ts for both Node and Edge runtimes. Wrapping the dynamic import
  // inside an explicit `=== "nodejs"` branch lets webpack prune it at parse time for the Edge build.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startBriefingScheduler } = await import("@/lib/email/briefing-scheduler");
    startBriefingScheduler();
  }
}
