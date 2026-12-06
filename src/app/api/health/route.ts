import { NextResponse } from "next/server";

export const runtime = "nodejs";

// Public liveness probe for the Docker healthcheck and uptime monitors. It used to list AI providers,
// routing policy and queue names to anyone (security assessment 2026-12-06, finding 1); keep it bare.
export async function GET() {
  return NextResponse.json(
    { status: "ok", timestamp: new Date().toISOString() },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
