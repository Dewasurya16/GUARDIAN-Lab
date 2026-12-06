import { LusionGuardiansLanding } from "@/components/landing/lusion-guardians-landing";
import { AiAssistant } from "@/components/assistant/ai-assistant";
import { getCurrentAnalystSession } from "@/lib/auth/session";
import { QUEUE_NAMES } from "@/workers/queues";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  // The assistant is shown to everyone but only usable after login; /api/assistant enforces the session too.
  const session = await getCurrentAnalystSession().catch(() => ({ status: "unauthenticated" as const }));
  const signedInUserName = session.status === "authenticated" ? session.session.fullName : null;

  return (
    <>
      <LusionGuardiansLanding
        queueNames={QUEUE_NAMES}
        signedInUserName={signedInUserName}
      />
      <AiAssistant signedIn={session.status === "authenticated"} />
    </>
  );
}
