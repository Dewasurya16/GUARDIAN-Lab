import { LusionGuardiansLanding } from "@/components/landing/lusion-guardians-landing";
import { QUEUE_NAMES } from "@/workers/queues";

export default function HomePage() {
  return <LusionGuardiansLanding queueNames={QUEUE_NAMES} />;
}
