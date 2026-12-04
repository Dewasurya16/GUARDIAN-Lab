import { LusionGuardiansLanding } from "@/components/landing/lusion-guardians-landing";
import { AiAssistant } from "@/components/assistant/ai-assistant";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { QUEUE_NAMES } from "@/workers/queues";

export default async function HomePage() {
  // The assistant is shown to everyone but only usable after login; /api/assistant enforces the session too.
  const session = await getCurrentAnalystSession().catch(() => ({ status: "unauthenticated" as const }));
  return <>
    <LusionGuardiansLanding queueNames={QUEUE_NAMES} />
    <AiAssistant signedIn={session.status === "authenticated"} />
  </>;
}
