import { NextResponse } from "next/server";
import { DEFAULT_API_BODY_LIMIT_BYTES, readLimitedBody } from "@/lib/http/body-limits";

export type JsonBodyResult =
  | { ok: true; value: unknown }
  | { ok: false; response: NextResponse };

function invalidJson(requestId: string): JsonBodyResult {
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

/**
 * Malformed JSON is a client error: without this, `request.json()` throws into the
 * route's generic catch and leaks a raw SyntaxError message as HTTP 500.
 * The body is read up to `maxBytes` (1 MiB by default), even when it arrives without a Content-Length.
 */
export async function readJsonBody(
  request: Request,
  requestId: string,
  maxBytes: number = DEFAULT_API_BODY_LIMIT_BYTES,
): Promise<JsonBodyResult> {
  const body = await readLimitedBody(request, maxBytes);
  if (!body.ok) {
    if (body.reason === "unreadable") return invalidJson(requestId);
    return {
      ok: false,
      response: NextResponse.json(
        { error: { code: "PAYLOAD_TOO_LARGE", message: "Ukuran data melebihi batas permintaan.", requestId } },
        { status: 413 },
      ),
    };
  }
  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(body.bytes)) };
  } catch {
    return invalidJson(requestId);
  }
}
