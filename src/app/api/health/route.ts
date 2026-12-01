import { NextResponse } from "next/server";
import { QUEUE_NAMES } from "@/workers/queues";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json(
    {
      status: "ok",
      service: "guardians-super-app",
      timestamp: new Date().toISOString(),
      hybridPolicy: {
        internalSensitiveProvider: "ollama",
        failClosedOnSensitive: true,
        publicFallbackProvider: "ollama",
      },
      queues: QUEUE_NAMES,
    },
    { status: 200 },
  );
}
