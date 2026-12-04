import { NextResponse } from "next/server";

export type JsonBodyResult =
  | { ok: true; value: unknown }
  | { ok: false; response: NextResponse };

/**
 * Malformed JSON is a client error: without this, `request.json()` throws into the
 * route's generic catch and leaks a raw SyntaxError message as HTTP 500.
 */
export async function readJsonBody(
  request: Request,
  requestId: string,
): Promise<JsonBodyResult> {
  try {
    return { ok: true, value: await request.json() };
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Body permintaan harus berupa JSON yang valid.",
            requestId,
          },
        },
        { status: 400 },
      ),
    };
  }
}
