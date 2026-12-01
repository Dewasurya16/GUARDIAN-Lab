import { NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/db/connection-mode";
import { QUEUE_NAMES } from "@/workers/queues";

export const runtime = "nodejs";

export async function GET() {
  const aiRoutingMode =
    process.env.AI_ROUTING_MODE === "cloud_only" ? "cloud_only" : "hybrid";
  const cloudProvider =
    process.env.CLOUD_LLM_PROVIDER === "groq" ||
    process.env.CLOUD_LLM_PROVIDER === "openrouter"
      ? process.env.CLOUD_LLM_PROVIDER
      : "gemini";

  return NextResponse.json(
    {
      status: "ok",
      service: "guardians-super-app",
      timestamp: new Date().toISOString(),
      supabaseConfigured: isSupabaseConfigured(),
      hybridPolicy: {
        aiRoutingMode,
        internalSensitiveProvider:
          aiRoutingMode === "cloud_only" ? cloudProvider : "ollama",
        failClosedOnSensitive: aiRoutingMode === "hybrid",
        publicFallbackProvider:
          aiRoutingMode === "cloud_only" ? "cloud_secondary" : "ollama",
      },
      cloudProvidersReady: {
        gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
        groq: Boolean(process.env.GROQ_API_KEY?.trim()),
        openrouter: Boolean(process.env.OPENROUTER_API_KEY?.trim()),
      },
      queues: QUEUE_NAMES,
    },
    { status: 200 },
  );
}
